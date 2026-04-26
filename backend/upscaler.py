"""
SmartUpscaler — Upscale intelligent post-détourage AlphaForgeIA
================================================================

Deux modes :
  "fast" : LANCZOS + Unsharp Mask adaptatif + Edge-preserve bilateral
           Zéro dépendance supplémentaire, résultat quasi-instantané.

  "hd"   : Real-ESRGAN ONNX via onnxruntime (même moteur que BiRefNet)
           GPU CUDA si disponible, sinon CPU avec tile processing.
           → Modèles à placer dans le dossier models/ (voir setup_upscaler.py)

Format ONNX attendu (standard Real-ESRGAN export) :
  Input  : (1, 3, H, W) float32  range [0, 1]
  Output : (1, 3, H*scale, W*scale) float32  range [0, 1]

Fichiers modèles :
  models/realesrgan_x2.onnx   — x2 upscale (~67 Mo)
  models/realesrgan_x4.onnx   — x4 upscale (~67 Mo)
  → Téléchargement automatique via : python setup_upscaler.py
"""

import io
import os
import glob
import site
import numpy as np
from PIL import Image
import cv2

# ── Ajoute les DLLs nvidia-* au PATH Windows AVANT d'importer ORT ──────────
# os.add_dll_directory() ne suffit pas : le code C++ d'ORT charge les DLLs
# via LoadLibrary() sans le flag LOAD_LIBRARY_SEARCH_USER_DIRS.
# Modifier PATH affecte tous les chargements DLL sans exception.
_nvidia_dirs = [
    d for sp in site.getsitepackages()
    for d in glob.glob(os.path.join(sp, "nvidia", "*", "bin"))
    if os.path.isdir(d)
]
if _nvidia_dirs:
    os.environ["PATH"] = os.pathsep.join(_nvidia_dirs) + os.pathsep + os.environ.get("PATH", "")

import onnxruntime as ort

# ─────────────────────────────────────────────────────────────────
# Chemins modèles
# ─────────────────────────────────────────────────────────────────
_MODELS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "models")

MODEL_FILES = {
    2: os.path.join(_MODELS_DIR, "realesrgan_x2.onnx"),
    4: os.path.join(_MODELS_DIR, "realesrgan_x4.onnx"),
}

# Taille de tuile pour l'inférence tuilée
TILE_SIZE_CPU  = 256   # CPU safe — ~300 Mo RAM
TILE_SIZE_GPU  = 256   # GPU — safe même avec VRAM partagée (limite arena BFC)
TILE_OVERLAP   = 16    # pixels de recouvrement pour éviter les coutures


# ─────────────────────────────────────────────────────────────────
# SmartUpscaler
# ─────────────────────────────────────────────────────────────────

class SmartUpscaler:
    """
    Upscale intelligent RGBA avec préservation du canal alpha.

    Usage :
        upscaler = SmartUpscaler()
        result   = upscaler.upscale(pil_rgba, scale=4, mode="fast")

    Propriétés :
        .gpu_available  → bool
        .gpu_name       → str ou None
        .hd_available   → dict {2: bool, 4: bool}
    """

    def __init__(self):
        self._sessions: dict   = {}    # cache sessions ONNX
        self._model_meta: dict = {}    # {scale: {"input_name": str, "input_uint8": bool}}
        self._detect_hardware()

    # ─────────────────────────────────────────────
    # Détection matérielle
    # ─────────────────────────────────────────────

    def _detect_hardware(self):
        providers = ort.get_available_providers()

        self.gpu_available  = False
        self.gpu_provider   = None   # "cuda" | "directml" | None
        self.gpu_name       = None
        self._ort_pkg       = None

        # ── Priorité : CUDA (NVIDIA) → DirectML (AMD/Intel/NVIDIA) ──────
        if "CUDAExecutionProvider" in providers:
            self.gpu_available = True
            self.gpu_provider  = "cuda"
            # Nom GPU
            try:
                import torch
                if torch.cuda.is_available():
                    self.gpu_name = torch.cuda.get_device_name(0)
            except Exception:
                pass
            if not self.gpu_name:
                try:
                    import pynvml
                    pynvml.nvmlInit()
                    h = pynvml.nvmlDeviceGetHandleByIndex(0)
                    self.gpu_name = pynvml.nvmlDeviceGetName(h).decode()
                except Exception:
                    self.gpu_name = "GPU CUDA (NVIDIA)"

        elif "DmlExecutionProvider" in providers:
            self.gpu_available  = True
            self.gpu_provider   = "directml"
            self._dml_device_id, self.gpu_name = self._find_best_dml_device()

        else:
            # Aucun GPU — diagnostic package
            try:
                import importlib.metadata
                # onnxruntime-directml ou onnxruntime-gpu non installé
                try:
                    ver = importlib.metadata.version("onnxruntime-gpu")
                    self._ort_pkg = f"onnxruntime-gpu {ver} installé mais CUDA DLL manquante → installe CUDA Toolkit 12"
                except Exception:
                    try:
                        importlib.metadata.version("onnxruntime-directml")
                    except Exception:
                        ver = importlib.metadata.version("onnxruntime")
                        self._ort_pkg = (
                            f"onnxruntime {ver} (CPU only)\n"
                            "      NVIDIA : pip install onnxruntime-gpu\n"
                            "      AMD/Intel : pip install onnxruntime-directml"
                        )
            except Exception:
                pass

    def _find_best_dml_device(self) -> tuple[int, str]:
        """
        Retourne (device_id, gpu_name) pour le meilleur GPU DirectML.
        Préfère NVIDIA/AMD sur Intel intégré.
        WMIC liste les GPUs dans le même ordre que DXGI (=DirectML device_id).
        """
        try:
            import subprocess
            out = subprocess.check_output(
                ["wmic", "path", "win32_VideoController", "get", "name"],
                text=True, timeout=5
            )
            gpus = [l.strip() for l in out.strip().splitlines()
                    if l.strip() and l.strip() != "Name"]

            # Priorité : NVIDIA > AMD/Radeon > Intel dédié > Intel intégré
            priority = ["GEFORCE", "NVIDIA", "QUADRO", "TESLA",
                        "RADEON", "AMD", "RX ", "RX6", "RX7"]
            for i, name in enumerate(gpus):
                if any(k in name.upper() for k in priority):
                    return i, name

            return 0, gpus[0] if gpus else "GPU DirectML"
        except Exception:
            return 0, "GPU DirectML"

    @property
    def hd_available(self) -> dict:
        """Retourne {2: bool, 4: bool} selon les fichiers modèles présents."""
        return {scale: os.path.isfile(path) for scale, path in MODEL_FILES.items()}

    def status(self) -> dict:
        """Dictionnaire d'état complet pour l'endpoint /gpu-status."""
        d = {
            "gpu_available": self.gpu_available,
            "gpu_provider":  self.gpu_provider,   # "cuda" | "directml" | None
            "gpu_name":      self.gpu_name,
            "hd_x2":         self.hd_available.get(2, False),
            "hd_x4":         self.hd_available.get(4, False),
        }
        if self._ort_pkg:
            d["warning"] = self._ort_pkg
        return d

    def warmup(self, scales: list = None):
        """
        Pré-charge les sessions ONNX au démarrage pour éviter le délai au
        premier appel. Appelle depuis app.py après get_upscaler().
        """
        if scales is None:
            scales = [s for s, ok in self.hd_available.items() if ok]
        for scale in scales:
            try:
                self._get_session(scale)
                device = "GPU" if self.gpu_available else "CPU"
                print(f"  ✅ Real-ESRGAN x{scale} chargé ({device})")
            except Exception as e:
                print(f"  ⚠️  Warmup x{scale} échoué : {e}")

    # ─────────────────────────────────────────────
    # Entrée principale
    # ─────────────────────────────────────────────

    def upscale(
        self,
        img_rgba: Image.Image,
        scale: int = 4,
        mode: str = "fast",
    ) -> tuple[Image.Image, str]:
        """
        Upscale une image RGBA.

        Paramètres :
            img_rgba : Image PIL en mode RGBA
            scale    : 2 ou 4
            mode     : "fast" | "hd"

        Retourne : (Image RGBA upscalée, message info str)
        """
        if scale not in (2, 4):
            scale = 4

        if mode == "hd":
            if not self.hd_available.get(scale, False):
                # Fallback fast + message d'avertissement
                img_out = self._fast_upscale(img_rgba, scale)
                return img_out, f"⚠️ Modèle HD x{scale} absent → mode Rapide utilisé (lance setup_upscaler.py)"
            try:
                img_out = self._hd_upscale(img_rgba, scale)
                device = {"cuda": "GPU CUDA", "directml": "GPU DirectML"}.get(self.gpu_provider, "CPU")
                return img_out, f"✅ Real-ESRGAN x{scale} ({device})"
            except Exception as e:
                img_out = self._fast_upscale(img_rgba, scale)
                return img_out, f"⚠️ Erreur HD ({e}) → Rapide utilisé"

        # mode "fast"
        img_out = self._fast_upscale(img_rgba, scale)
        return img_out, f"✅ Upscale Rapide x{scale} (LANCZOS + sharpening)"

    # ─────────────────────────────────────────────
    # Mode FAST : LANCZOS + Unsharp Mask + Bilateral
    # ─────────────────────────────────────────────

    def _fast_upscale(self, img_rgba: Image.Image, scale: int) -> Image.Image:
        """
        Pipeline rapide sans modèle IA :
          1. LANCZOS upscale (PIL — meilleure qualité resize disponible)
          2. Bilateral filter RGB (edge-preserve, σ=75 couleur, σ=75 spatial)
          3. Unsharp Mask adaptatif (force inversement proportionnelle à scale)
          4. Alpha LANCZOS simple (déjà propre du pipeline détourage)
        """
        data = np.array(img_rgba, dtype=np.uint8)
        rgb  = data[:, :, :3]
        alpha = data[:, :, 3]

        h, w = rgb.shape[:2]
        nw, nh = w * scale, h * scale

        # 1. Resize RGB LANCZOS via PIL (meilleure que cv2 INTER_LANCZOS4 sur les détails)
        rgb_pil = Image.fromarray(rgb, "RGB")
        rgb_up  = np.array(rgb_pil.resize((nw, nh), Image.LANCZOS), dtype=np.uint8)

        # 2. Edge-preserve bilateral (retire le bruit du resize sans flouter les bords)
        #    d=9 : voisinage 9px | σColor=75 : tolère 75/255 de différence de couleur
        rgb_bi = cv2.bilateralFilter(rgb_up, d=9, sigmaColor=75, sigmaSpace=75)

        # 3. Unsharp Mask adaptatif
        #    x2 : sharpen fort (detail recovery)
        #    x4 : sharpen modéré (évite les artefacts sur grande image)
        strength = 0.55 if scale == 2 else 0.40
        sigma    = 1.2  if scale == 2 else 1.8
        blurred  = cv2.GaussianBlur(rgb_bi, (0, 0), sigma)
        sharp    = cv2.addWeighted(rgb_bi, 1.0 + strength, blurred, -strength, 0)
        sharp    = np.clip(sharp, 0, 255).astype(np.uint8)

        # 4. Alpha : LANCZOS simple
        alpha_pil = Image.fromarray(alpha, "L")
        alpha_up  = np.array(alpha_pil.resize((nw, nh), Image.LANCZOS), dtype=np.uint8)

        # Recomposition RGBA
        out      = np.zeros((nh, nw, 4), dtype=np.uint8)
        out[:, :, :3] = sharp
        out[:, :, 3]  = alpha_up
        return Image.fromarray(out, "RGBA")

    # ─────────────────────────────────────────────
    # Mode HD : Real-ESRGAN ONNX
    # ─────────────────────────────────────────────

    def _hd_upscale(self, img_rgba: Image.Image, scale: int) -> Image.Image:
        """
        Real-ESRGAN via onnxruntime avec tile processing.

        Pipeline :
          1. Sépare RGB / Alpha
          2. RGB → Real-ESRGAN ONNX (tuilé pour économiser la RAM)
          3. Alpha → LANCZOS (déjà propre, pas besoin d'IA)
          4. Recompose RGBA
        """
        session = self._get_session(scale)

        data  = np.array(img_rgba, dtype=np.uint8)
        rgb   = data[:, :, :3]
        alpha = data[:, :, 3]

        h, w = rgb.shape[:2]
        nw, nh = w * scale, h * scale

        # Prépare les données selon le format attendu par ce modèle ONNX
        meta = self._model_meta[scale]

        if meta["input_uint8"]:
            # uint8 [0, 255] — rare
            rgb_inp = rgb.astype(np.uint8)
            rgb_out = self._tiled_inference(session, meta, rgb_inp, scale)
            rgb_up  = np.clip(rgb_out, 0, 255).astype(np.uint8)
        elif meta["input_fp16"]:
            # float16 [0, 1] — modèles fp16 (ex: tamnvcc/RealESRGAN-onnx)
            rgb_inp = (rgb.astype(np.float32) / 255.0).astype(np.float16)
            rgb_out = self._tiled_inference(session, meta, rgb_inp, scale)
            rgb_up  = np.clip(rgb_out.astype(np.float32) * 255.0, 0, 255).astype(np.uint8)
        else:
            # Standard float32 [0, 1]
            rgb_inp = rgb.astype(np.float32) / 255.0
            rgb_out = self._tiled_inference(session, meta, rgb_inp, scale)
            rgb_up  = np.clip(rgb_out * 255.0, 0, 255).astype(np.uint8)

        # Alpha LANCZOS
        alpha_pil = Image.fromarray(alpha, "L")
        alpha_up  = np.array(alpha_pil.resize((nw, nh), Image.LANCZOS), dtype=np.uint8)

        # Recomposition
        out = np.zeros((nh, nw, 4), dtype=np.uint8)
        out[:, :, :3] = rgb_up
        out[:, :, 3]  = alpha_up
        return Image.fromarray(out, "RGBA")

    # ─────────────────────────────────────────────
    # Tile processing (anti-couture)
    # ─────────────────────────────────────────────

    def _tiled_inference(
        self,
        session: ort.InferenceSession,
        meta: dict,
        rgb_data: np.ndarray,
        scale: int,
    ) -> np.ndarray:
        """
        Découpe l'image en tuiles avec overlap, traite chaque tuile,
        puis ne conserve que la partie centrale (évite les coutures).

        rgb_data : HxWx3, dtype selon meta["input_uint8"] (float32 [0,1] ou uint8 [0,255])
        retourne : H*scale x W*scale x 3, même dtype que l'entrée
        """
        h, w    = rgb_data.shape[:2]
        oh, ow  = h * scale, w * scale
        out_dtype = rgb_data.dtype
        output  = np.zeros((oh, ow, 3), dtype=np.float32)

        input_name = meta["input_name"]
        pad        = TILE_OVERLAP
        step       = TILE_SIZE_GPU if self.gpu_available else TILE_SIZE_CPU

        for y in range(0, h, step):
            for x in range(0, w, step):
                # Coords source avec padding (clampées aux bords)
                y1s = max(0, y - pad)
                x1s = max(0, x - pad)
                y2s = min(h, y + step + pad)
                x2s = min(w, x + step + pad)

                tile = rgb_data[y1s:y2s, x1s:x2s]   # H_t x W_t x 3

                # Padding effectivement ajouté (peut être réduit aux bords image)
                pad_top  = y - y1s
                pad_left = x - x1s

                # Prépare batch (1, 3, H_t, W_t) — transposition HWC → CHW
                inp = tile.transpose(2, 0, 1)[np.newaxis].astype(out_dtype)

                # Inférence ONNX
                out = session.run(None, {input_name: inp})[0]   # (1,3,H_t*s,W_t*s)
                out = out[0].transpose(1, 2, 0)                  # H_t*s x W_t*s x 3

                # Région valide (sans padding) dans la tuile de sortie
                valid_h = min(h, y + step) - y
                valid_w = min(w, x + step) - x

                crop = out[
                    pad_top  * scale : (pad_top  + valid_h) * scale,
                    pad_left * scale : (pad_left + valid_w) * scale,
                ]

                # Place dans l'output
                oy1 = y * scale
                ox1 = x * scale
                oy2 = oy1 + crop.shape[0]
                ox2 = ox1 + crop.shape[1]
                output[oy1:oy2, ox1:ox2] = crop

        return output  # caller fait le clip

    # ─────────────────────────────────────────────
    # Gestion sessions ONNX (lazy load + cache)
    # ─────────────────────────────────────────────

    def _get_session(self, scale: int) -> ort.InferenceSession:
        if scale not in self._sessions:
            model_path = MODEL_FILES[scale]
            if not os.path.isfile(model_path):
                raise FileNotFoundError(
                    f"Modèle HD x{scale} introuvable : {model_path}\n"
                    f"Lance : python setup_upscaler.py"
                )

            sess_opts = ort.SessionOptions()
            sess_opts.log_severity_level = 3

            if self.gpu_provider == "cuda":
                cuda_opts = {
                    "device_id":                "0",
                    "arena_extend_strategy":    "kNextPowerOfTwo",
                    "gpu_mem_limit":            str(2 * 1024 ** 3),  # 2 Go par tile (256px safe)
                    "cudnn_conv_algo_search":   "EXHAUSTIVE",
                    "do_copy_in_default_stream": "1",
                }
                providers = [("CUDAExecutionProvider", cuda_opts), "CPUExecutionProvider"]

            elif self.gpu_provider == "directml":
                # DirectML — device_id auto-sélectionné (évite l'Intel intégré)
                dml_device = getattr(self, "_dml_device_id", 0)
                providers = [("DmlExecutionProvider", {"device_id": dml_device}), "CPUExecutionProvider"]

            else:
                # CPU : maximise les threads pour le tile processing
                import os as _os
                n_threads = min(_os.cpu_count() or 4, 8)
                sess_opts.intra_op_num_threads = n_threads
                sess_opts.inter_op_num_threads = 2
                sess_opts.execution_mode = ort.ExecutionMode.ORT_PARALLEL
                providers = ["CPUExecutionProvider"]

            sess = ort.InferenceSession(
                model_path, sess_options=sess_opts, providers=providers
            )

            # Vérifie que le provider GPU est vraiment actif (pas un fallback silencieux)
            active = sess.get_providers()
            expected = {"cuda": "CUDAExecutionProvider", "directml": "DmlExecutionProvider"}
            if self.gpu_provider and expected.get(self.gpu_provider) not in active:
                print(f"  ⚠️  {self.gpu_provider.upper()} provider inactif → fallback CPU")
                if self.gpu_provider == "cuda":
                    print("      DLLs CUDA manquantes → vérifie nvidia-cudnn-cu12 / nvidia-cublas-cu12")
                self.gpu_available = False
                self.gpu_provider  = None

            self._sessions[scale] = sess

            # ── Auto-détection du format d'entrée ──────────────────
            inp      = sess.get_inputs()[0]
            inp_type = inp.type
            self._model_meta[scale] = {
                "input_name":  inp.name,
                "input_uint8": "uint8" in inp_type or "int8" in inp_type,
                "input_fp16":  "float16" in inp_type,
            }

        return self._sessions[scale]


# ─────────────────────────────────────────────────────────────────
# Instance globale (chargée une seule fois au démarrage Flask)
# ─────────────────────────────────────────────────────────────────
_upscaler_instance: SmartUpscaler | None = None


def get_upscaler() -> SmartUpscaler:
    global _upscaler_instance
    if _upscaler_instance is None:
        _upscaler_instance = SmartUpscaler()
    return _upscaler_instance
