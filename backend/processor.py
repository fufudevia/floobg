"""
Moteur de traitement d'image — Background Remover v5
Pipeline 10 passes :
  1. rembg (BiRefNet ou IS-Net)  → suppression du fond (super-sampling + alpha matting)
  2. smooth_mask                 → lissage morphologique conservateur (3x3, protège le fin)
  3. smooth_alpha_contours       → lissage géométrique sub-pixel (thin-feature aware)
  4. feather_edges               → bilateral filter + guided refinement
  5. refine_alpha_edges          → Canny dual-scale : aligne l'alpha sur les vrais contours
  6. defringe                    → inpaint TELEA : suppression du halo couleur
  7. black_to_transparent        → seuillage luminance : noirs purs → transparent
  8. remove_interior_black_voids → flood fill topologique : vides enclavés → transparent
  9. remove_dark_specks          → composantes connexes : micro-taches sombres → transparent
 10. add_outline                 → contour extérieur lisse (distance transform L2)
"""

import io
import numpy as np
from PIL import Image
import cv2
from rembg import remove, new_session

# Mettre à True uniquement pour diagnostiquer des artefacts visuels
DEBUG_SAVE = False

_sessions: dict = {}

MODEL_ISNET    = "isnet-general-use"
MODEL_BIREFNET = "birefnet-general"


def get_session(model: str = MODEL_ISNET):
    if model not in _sessions:
        _sessions[model] = new_session(model)
    return _sessions[model]


# ─────────────────────────────────────────────
# Passe 1 — Suppression du fond + super-sampling + alpha matting
# ─────────────────────────────────────────────

def remove_background(
    image_bytes: bytes,
    model: str = MODEL_ISNET,
    supersampling: bool = True,
) -> tuple[Image.Image, Image.Image]:
    """
    Supprime le fond via rembg avec :

    • Super-sampling 2× (images ≤ 1800px) :
      upscale LANCZOS → modèle IA → downscale LANCZOS
      → 4× plus de pixels analysés → masque plus précis sur les détails fins

    • Alpha matting (try/except) :
      tente le matting pymatting pour les bords mous (cheveux, fins tracés).
      Si le solver Cholesky échoue sur l'image, fallback sur post_process_mask.
      → Bords semi-transparents plus naturels et précis

    Retourne (img_rgba, img_original_taille_native).
    """
    img_orig = Image.open(io.BytesIO(image_bytes)).convert("RGBA")
    w, h = img_orig.size
    scale = 1.0

    if supersampling and max(w, h) <= 1800:
        scale = 2.0
        img_up = img_orig.resize((int(w * scale), int(h * scale)), Image.LANCZOS)
        buf = io.BytesIO()
        img_up.convert("RGB").save(buf, format="PNG")
        process_bytes = buf.getvalue()
    else:
        process_bytes = image_bytes

    # Tentative avec alpha matting (meilleur pour les fins détails)
    try:
        result_bytes = remove(
            process_bytes,
            session=get_session(model),
            alpha_matting=True,
            alpha_matting_foreground_threshold=240,
            alpha_matting_background_threshold=10,
            alpha_matting_erode_size=2,
        )
    except Exception:
        # Fallback si le solver Cholesky est instable sur cette image
        result_bytes = remove(
            process_bytes,
            session=get_session(model),
            alpha_matting=False,
            post_process_mask=True,
        )

    img_rgba = Image.open(io.BytesIO(result_bytes)).convert("RGBA")

    if scale != 1.0:
        img_rgba = img_rgba.resize((w, h), Image.LANCZOS)

    return img_rgba, img_orig


# ─────────────────────────────────────────────
# Passe 2 — Lissage morphologique conservateur
# ─────────────────────────────────────────────

def smooth_mask(img: Image.Image) -> Image.Image:
    """
    Closing 3×3 (bouche les micro-trous) + Opening 3×3 (retire le bruit isolé).

    Pourquoi 3×3 et pas 5×5 ?
    Un kernel 5×5 détruit les détails fins du logo (lignes < 4px, fins tracés,
    petites lettres). Le 3×3 ne ferme que les trous de ≤ 1px et laisse intact
    tout ce qui est au-delà → protection des contours fins.
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]
    k3    = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    alpha = cv2.morphologyEx(alpha, cv2.MORPH_CLOSE, k3)
    alpha = cv2.morphologyEx(alpha, cv2.MORPH_OPEN,  k3)
    data[:, :, 3] = alpha
    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 3 — Lissage géométrique sub-pixel (thin-feature aware)
# ─────────────────────────────────────────────

def smooth_alpha_contours(img: Image.Image, smooth_px: float = 1.5) -> Image.Image:
    """
    Lisse géométriquement les contours (Gaussian binaire + distance transform AA)
    avec protection des zones fines.

    Protection thin-feature :
      - Distance transform intérieure : chaque pixel intérieur → sa distance au bord
      - Zone "fine" = dist_in < smooth_px × 2 (feature d'épaisseur < 2×smooth_px)
      - Dans ces zones : blend conservateur 20% smooth / 80% original
      - Dans les zones larges : 100% smooth appliqué

    → Les fins tracés, petites lettres et détails de logo restent intacts.
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]

    binary  = (alpha > 127).astype(np.uint8) * 255
    k       = max(3, int(smooth_px * 2) | 1)   # 4→2 : évite les gros kernels qui rongent les détails fins
    blurred = cv2.GaussianBlur(binary.astype(np.float32), (k, k), smooth_px)
    smooth_bin = (blurred > 127).astype(np.uint8) * 255

    dist_in  = cv2.distanceTransform(smooth_bin,       cv2.DIST_L2, cv2.DIST_MASK_PRECISE)
    dist_out = cv2.distanceTransform(255 - smooth_bin, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)

    aa = 1.5
    alpha_smooth = np.where(
        smooth_bin > 0,
        np.clip(dist_in  / aa, 0.0, 1.0) * 255,
        np.clip(1.0 - dist_out / aa, 0.0, 1.0) * 255,
    ).astype(np.float32)

    edge_zone    = (alpha > 5) & (alpha < 250)
    mask_changed = smooth_bin.astype(bool) != (alpha > 127)
    apply_zone   = edge_zone | mask_changed

    # Zones fines (feature d'épaisseur < smooth_px×2) → blend conservateur
    thin_zone      = (dist_in > 0) & (dist_in < smooth_px * 2)
    thick_apply    = apply_zone & ~thin_zone
    thin_apply     = apply_zone &  thin_zone

    result                  = alpha.astype(np.float32)
    result[thick_apply]     = alpha_smooth[thick_apply]
    result[thin_apply]      = alpha_smooth[thin_apply] * 0.2 + alpha[thin_apply].astype(np.float32) * 0.8

    data[:, :, 3] = np.clip(result, 0, 255).astype(np.uint8)
    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 4 — Feathering edge-preserving + guided refinement
# ─────────────────────────────────────────────

def feather_edges(img: Image.Image, original: Image.Image = None, radius: float = 1.5) -> Image.Image:
    """
    Bilateral filter sur l'alpha (edge-preserving) +
    guided refinement par gradient couleur de l'image originale.

    Là où le gradient couleur est fort (vrai bord) → préserve l'alpha.
    Là où c'est plat → applique le bilateral smoothing.
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3].copy()

    d     = max(5, int(radius * 6) | 1)
    sigma = int(50 + radius * 16)
    alpha_bilateral = cv2.bilateralFilter(alpha, d=d, sigmaColor=sigma, sigmaSpace=sigma)

    if original is not None:
        orig_rgb = np.array(original.convert("RGB"), dtype=np.float32) / 255.0
        gray     = (0.299 * orig_rgb[:, :, 0]
                  + 0.587 * orig_rgb[:, :, 1]
                  + 0.114 * orig_rgb[:, :, 2])
        gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
        grad_mag    = cv2.GaussianBlur(np.sqrt(gx**2 + gy**2), (5, 5), 1.0)
        p99         = np.percentile(grad_mag, 99)
        edge_weight = np.clip(grad_mag / (p99 + 1e-6), 0.0, 1.0)

        alpha_result = np.clip(
            alpha.astype(np.float32) * edge_weight
          + alpha_bilateral.astype(np.float32) * (1.0 - edge_weight),
            0, 255,
        ).astype(np.uint8)
    else:
        alpha_result = alpha_bilateral

    transition        = (alpha > 3) & (alpha < 252)
    final             = alpha.copy()
    final[transition] = alpha_result[transition]

    data[:, :, 3] = final
    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 5 — Alignement Canny dual-scale (NOUVEAU)
# ─────────────────────────────────────────────

def refine_alpha_edges(
    img: Image.Image,
    original: Image.Image,
    canny_low: int = 30,
    canny_high: int = 100,
    strength: float = 0.35,
) -> Image.Image:
    """
    Aligne les bords du masque alpha sur les vrais contours de couleur
    de l'image originale via détection Canny dual-scale.

    Problème résolu :
      Après rembg + bilateral, l'alpha "flotte" parfois à 1-2px du vrai bord
      de l'objet. Pour les fins détails (petites lignes, lettres fines),
      ce décalage est visible et donne un rendu imprécis.

    Algorithme :
      1. Canny fine-scale  (canny_low,    canny_high)    → bords francs
         Canny gross-scale (canny_low//2, canny_high//2) → bords doux/larges
         Union des deux → carte de bords complète

      2. Dilation 3×3 → zone d'influence autour de chaque bord détecté

      3. Dans la zone de transition alpha (8–247) ET proche d'un bord Canny :
         - alpha ≥ 127 → "cristalliser" vers 255 (pixel probablement intérieur)
         - alpha < 127  → "cristalliser" vers 0   (pixel probablement fond)
         Force de cristallisation = strength × edge_weight

      Résultat : les contours fins s'alignent précisément sur les vrais bords,
      même pour les détails les plus petits.

    strength : force de l'alignement (0 = off, 0.55 = recommandé, 1 = binaire)
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3].copy().astype(np.float32)

    orig_gray = cv2.cvtColor(
        np.array(original.convert("RGB"), dtype=np.uint8),
        cv2.COLOR_RGB2GRAY,
    )

    # ── Canny dual-scale ────────────────────────────────────────────
    edges_fine  = cv2.Canny(orig_gray, canny_low,     canny_high,     L2gradient=True)
    edges_gross = cv2.Canny(orig_gray, canny_low // 2, canny_high // 2, L2gradient=True)
    edges       = cv2.bitwise_or(edges_fine, edges_gross)

    # Zone d'influence (dilation 3×3 autour de chaque bord détecté)
    k3           = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    edge_weight  = cv2.dilate(edges, k3).astype(np.float32) / 255.0

    # ── Cristallisation de l'alpha ──────────────────────────────────
    transition = (alpha > 8) & (alpha < 247) & (edge_weight > 0.1)
    target     = np.where(alpha >= 127, 255.0, 0.0)
    w          = edge_weight * strength

    alpha = np.where(
        transition,
        alpha * (1.0 - w) + target * w,
        alpha,
    )

    data[:, :, 3] = np.clip(alpha, 0, 255).astype(np.uint8)
    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 6 — Defringe amélioré (inpaint TELEA)
# ─────────────────────────────────────────────

def defringe(img: Image.Image, radius: int = 3) -> Image.Image:
    """
    Supprime le halo de couleur (color bleeding) sur les bords semi-transparents.

    Méthode améliorée — inpaint TELEA (Telea 2004) :
      Les pixels de bord (semi-transparents ou opaques mais proches du bord)
      sont marqués comme "à remplir". cv2.inpaint les reconstruit en propageant
      les couleurs des pixels intérieurs opaques via l'équation de Navier-Stokes.

      Avantage vs simple moyenne pondérée :
      - Cohérence spatiale : les couleurs se propagent de manière fluide
      - Pas de "bleeding" de la couleur du fond dans les pixels reconstruits
      - Préserve les textures fines de l'objet

    radius : rayon d'inpainting (2-4 recommandé)
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]

    binary   = (alpha > 200).astype(np.uint8) * 255
    k7       = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    interior = cv2.erode(binary, k7)

    # Masque des pixels à reconstruire :
    # UNIQUEMENT les pixels semi-transparents (bords flous de l'IA)
    # On N'inpainte PAS les pixels opaques → évite de changer les couleurs
    # des contours nets du logo (bord blanc, texte, etc.)
    inpaint_mask = ((alpha > 5) & (alpha < 200)).astype(np.uint8)

    if inpaint_mask.sum() == 0:
        return img

    rgb       = data[:, :, :3].copy()
    inpainted = cv2.inpaint(rgb, inpaint_mask, inpaintRadius=radius, flags=cv2.INPAINT_TELEA)

    # Appliquer uniquement sur les pixels de bord (préserver l'intérieur intact)
    mask3            = inpaint_mask[:, :, np.newaxis].astype(bool)
    data[:, :, :3]   = np.where(mask3, inpainted, rgb)

    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 7 — Noirs intérieurs → transparent
# ─────────────────────────────────────────────

def black_to_transparent(
    img: Image.Image,
    black_threshold: int = 40,
    only_interior: bool = True,
) -> Image.Image:
    """
    Transforme les pixels noirs/très sombres en transparents.
    Transition douce autour du seuil (évite la coupure franche).
    """
    data      = np.array(img, dtype=np.uint8)
    r, g, b, a = data[:, :, 0], data[:, :, 1], data[:, :, 2], data[:, :, 3]
    luminance = (0.299 * r.astype(np.float32)
               + 0.587 * g.astype(np.float32)
               + 0.114 * b.astype(np.float32))

    if only_interior:
        mask = (luminance <= black_threshold) & (a > 0)
    else:
        mask = luminance <= black_threshold

    fade_zone          = (luminance > black_threshold) & (luminance <= black_threshold * 1.4) & (a > 0)
    fade_factor        = (luminance[fade_zone] - black_threshold) / (black_threshold * 0.4 + 1)
    data[fade_zone, 3] = (a[fade_zone] * fade_factor).astype(np.uint8)
    data[mask, 3]      = 0

    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 8 — Vides intérieurs fermés → transparent (flood fill topologique)
# ─────────────────────────────────────────────

def remove_interior_black_voids(img: Image.Image, dark_threshold: int = 35) -> Image.Image:
    """
    Supprime les zones noires ENCLAVÉES à l'intérieur du logo :
    intérieur des lettres (M, D, R…), bouche du loup, trous dans les motifs.

    Pourquoi le seuillage luminance seul ne suffit pas ?
      Un pixel noir à luminance=12 DANS l'intérieur d'un "M" et un pixel noir
      à luminance=12 dans l'ombre du loup ont la MÊME valeur → impossible de
      les distinguer par valeur seule.

    Algorithme flood fill topologique :
      1. Carte "franchissable" = transparent (alpha < 10) OU noir visible (lum ≤ seuil)
      2. Flood fill depuis (0,0) avec padding 1px → remonte tout le fond extérieur
         et tous les noirs CONNECTÉS à l'extérieur
      3. Pixels noirs NON atteints = enclavés dans le logo (intérieur de lettre,
         bouche du loup, trou dans un motif) → alpha = 0

    Avantage clé : ne touche JAMAIS aux zones sombres du loup qui sont
    connectées à d'autres zones visibles (ombres, fourrure, textures).
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]
    r = data[:, :, 0].astype(np.float32)
    g = data[:, :, 1].astype(np.float32)
    b = data[:, :, 2].astype(np.float32)
    lum   = 0.299 * r + 0.587 * g + 0.114 * b
    h, w  = alpha.shape

    transparent  = alpha < 10
    dark_visible = (lum <= dark_threshold) & (alpha >= 10)
    passable     = (transparent | dark_visible).astype(np.uint8) * 255

    # Padding 1px → garantit un point de départ dans le fond extérieur même si
    # le logo touche les bords de l'image
    padded = cv2.copyMakeBorder(passable, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=255)
    flood  = padded.copy()
    fmask  = np.zeros((h + 4, w + 4), np.uint8)
    cv2.floodFill(flood, fmask, seedPoint=(0, 0), newVal=128)

    reached = (flood[1:h+1, 1:w+1] == 128).astype(bool)

    # Vides intérieurs = noirs visibles NON connectés à l'extérieur transparent
    interior_void         = dark_visible & ~reached
    data[interior_void, 3] = 0

    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Passe 9 — Micro-taches sombres résiduelles → transparent
# ─────────────────────────────────────────────

def remove_dark_specks(
    img: Image.Image,
    lum_threshold: int = 60,
    max_area: int = 100,
) -> Image.Image:
    """
    Supprime les petits artefacts sombres résiduels après le détourage :
    points noirs isolés, résidus d'anti-aliasing, pixels parasites.

    Algorithme composantes connexes (connectivity=8) :
      - Identifie tous les groupes connexes de pixels sombres (lum ≤ seuil)
        et visibles (alpha > 20)
      - Supprime uniquement les groupes de taille ≤ max_area pixels
      - Laisse intacts les grandes zones sombres légitimes (ombres du loup,
        textures, lettres épaisses)

    lum_threshold : luminance max pour considérer un pixel comme "sombre"
                    60 = sombre sans toucher le gris moyen du loup
    max_area      : taille max en pixels des composantes à supprimer
                    100 = élimine les points de 1 à ~10×10px
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]
    r = data[:, :, 0].astype(np.float32)
    g = data[:, :, 1].astype(np.float32)
    b = data[:, :, 2].astype(np.float32)
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    dark_visible = ((lum <= lum_threshold) & (alpha > 20)).astype(np.uint8)

    n_labels, labels, stats, _ = cv2.connectedComponentsWithStats(
        dark_visible, connectivity=8
    )

    for label_id in range(1, n_labels):
        if stats[label_id, cv2.CC_STAT_AREA] <= max_area:
            data[labels == label_id, 3] = 0

    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# ─────────────────────────────────────────────
# Passe 1b — Contour-fill (mode Extérieur seulement)
# ─────────────────────────────────────────────

def _contour_fill_alpha(img_rembg: Image.Image, img_orig: Image.Image) -> Image.Image:
    """
    Mode 'Extérieur seulement' en 2 principes simples :

      A) De rembg on prend la FORME (le contour extérieur) — pas les couleurs.
      B) De l'image originale on prend les COULEURS — intactes, sans dégradation.

    Pourquoi les anciennes approches échouaient :
      rembg altère les couleurs des pixels de bord (mélange avec le fond,
      alpha partiel → couleurs pré-multipliées). Inpainter ces couleurs
      corrompues donne toujours un résultat médiocre.

    Algorithme :
      1. Alpha rembg → binarisation permissive (seuil=5)
      2. Morphologie close 15×15 → fermer les fissures
      3. findContours RETR_EXTERNAL → contour(s) du logo
      4. approxPolyDP → simplifier l'escalier pixel
      5. fillPoly → masque solide
      6. Gaussian blur + re-seuil → lisser la forme
      7. Distance transform → anti-aliasing sub-pixel parfait
      8. Inpaint 3px de bord sur l'image ORIGINALE (pas rembg)
         pour supprimer le bleed du fond original aux bords
      9. Appliquer l'alpha propre sur les couleurs originales
    """
    rembg_arr = np.array(img_rembg, dtype=np.uint8)
    alpha     = rembg_arr[:, :, 3]
    h, w      = alpha.shape

    if DEBUG_SAVE:
        import os as _os
        dbg = _os.path.join(_os.path.dirname(__file__) or ".", "debug")
        _os.makedirs(dbg, exist_ok=True)
        Image.fromarray(alpha, "L").save(_os.path.join(dbg, "01_alpha_rembg.png"))

    # Couleurs brutes de l'image originale (non altérées par rembg)
    result = np.array(img_orig.convert("RGBA"), dtype=np.uint8)

    # ── 1. Binarisation lissée ───────────────────────────────────────────
    #   Le downscale LANCZOS 2×→1× crée des micro-irrégularités dans
    #   l'alpha aux bords quasi-verticaux/horizontaux du cercle.
    #   Un Gaussian blur (5×5, σ=1.5) avant seuillage lisse ces
    #   irrégularités → la frontière binaire est propre et régulière.
    k3     = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    alpha_smooth = cv2.GaussianBlur(alpha.astype(np.float32), (5, 5), 1.5)
    binary = (alpha_smooth > 127).astype(np.uint8) * 255

    if DEBUG_SAVE:
        Image.fromarray(binary, "L").save(_os.path.join(dbg, "02_binary_127.png"))

    if binary.sum() == 0:
        return img_rembg

    # ── 2. Remplir les trous intérieurs par flood fill ─────────────
    inv    = (255 - binary).astype(np.uint8)
    padded = cv2.copyMakeBorder(inv, 1, 1, 1, 1,
                                cv2.BORDER_CONSTANT, value=255)
    flood  = padded.copy()
    fmask  = np.zeros((h + 4, w + 4), np.uint8)
    cv2.floodFill(flood, fmask, seedPoint=(0, 0), newVal=128)
    exterior = (flood[1:h+1, 1:w+1] == 128)
    mask = (~exterior).astype(np.uint8) * 255

    if DEBUG_SAVE:
        Image.fromarray(mask, "L").save(_os.path.join(dbg, "03_after_floodfill.png"))

    # ── 3. Lisser la forme (close + open : neutre en taille) ─────────
    k7   = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, k7)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN,  k7)

    if DEBUG_SAVE:
        Image.fromarray(mask, "L").save(_os.path.join(dbg, "04_after_morpho.png"))

    # ── 4. Érosion 1px : couper le dernier pixel de fond ─────────────
    mask = cv2.erode(mask, k3)

    if DEBUG_SAVE:
        Image.fromarray(mask, "L").save(_os.path.join(dbg, "05_after_erode.png"))

    # ── 6. Distance transform → AA intérieur sub-pixel ───────────────
    dist_in = cv2.distanceTransform(mask, cv2.DIST_L2,
                                    cv2.DIST_MASK_PRECISE)
    alpha_clean = np.where(
        mask > 0,
        np.clip(dist_in / 1.2, 0.0, 1.0) * 255.0,
        0.0,
    )

    if DEBUG_SAVE:
        Image.fromarray(np.clip(alpha_clean, 0, 255).astype(np.uint8), "L").save(
            _os.path.join(dbg, "06_alpha_final.png"))

    # ── 7. Defringe : inpaint 3px de bord sur l'image ORIGINALE ──────
    k_def   = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    safe_in = cv2.erode(mask, k_def)
    edge    = ((mask > 0) & (safe_in == 0)).astype(np.uint8)

    if edge.sum() > 0:
        rgb = result[:, :, :3].copy()
        inp = cv2.inpaint(rgb, edge, inpaintRadius=5,
                          flags=cv2.INPAINT_TELEA)
        result[:, :, :3] = np.where(edge[:, :, np.newaxis].astype(bool),
                                    inp, rgb)

    # ── 8. Appliquer l'alpha propre ──────────────────────────────────
    result[:, :, 3] = np.clip(alpha_clean, 0, 255).astype(np.uint8)

    return Image.fromarray(result, "RGBA")


# ─────────────────────────────────────────────
# Passe 7b — Noirs EXTÉRIEURS connectés → transparent
# ─────────────────────────────────────────────

def remove_exterior_black(img: Image.Image, dark_threshold: int = 40) -> Image.Image:
    """
    Supprime les pixels noirs situés à l'EXTÉRIEUR du logo.

    Stratégie robuste (résistante à l'anti-aliasing des bords) :
      1. Flood fill depuis le coin à travers les pixels PUREMENT transparents (alpha < 5)
         pour obtenir le masque du fond extérieur réel.
      2. Dilater ce masque de ~9 px pour couvrir la bande semi-transparente (anti-alias)
         et le halo sombre adjacent.
      3. Supprimer les pixels sombres qui se trouvent dans cette zone dilatée.

    Les détails sombres intérieurs (ombres du loup, fourrure, textures, pupilles…)
    ne sont PAS atteints car ils sont géographiquement loin du fond extérieur.
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]
    lum   = (0.299 * data[:, :, 0].astype(np.float32)
             + 0.587 * data[:, :, 1].astype(np.float32)
             + 0.114 * data[:, :, 2].astype(np.float32))
    h, w  = alpha.shape

    dark_visible = (lum <= dark_threshold) & (alpha >= 10)

    # ── Étape 1 : masque du fond extérieur transparent (alpha pur) ──────────
    trans_only = (alpha < 5).astype(np.uint8) * 255
    padded     = cv2.copyMakeBorder(trans_only, 1, 1, 1, 1,
                                    cv2.BORDER_CONSTANT, value=255)
    flood  = padded.copy()
    fmask  = np.zeros((h + 4, w + 4), np.uint8)
    cv2.floodFill(flood, fmask, seedPoint=(0, 0), newVal=128)
    ext_mask = (flood[1:h+1, 1:w+1] == 128).astype(np.uint8)

    # ── Étape 2 : dilater pour absorber le halo + bande semi-transparente ───
    kernel      = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    ext_dilated = cv2.dilate(ext_mask, kernel).astype(bool)

    # ── Étape 3 : pixels sombres dans la zone extérieure → transparent ──────
    exterior_black          = dark_visible & ext_dilated
    data[exterior_black, 3] = 0

    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Raffinement de zone ciblée (pinceau IA)
# ─────────────────────────────────────────────

def refine_zone(
    original_bytes: bytes,
    current_result_bytes: bytes,
    zone_mask_bytes: bytes,
    black_threshold: int = 60,
    canny_strength: float = 0.65,
) -> bytes:
    """
    Re-traite uniquement les zones marquées par l'utilisateur avec des
    paramètres plus agressifs, sans toucher au reste de l'image.

    Paramètres :
        original_bytes      : image source originale (avant tout traitement)
        current_result_bytes: résultat actuel (PNG RGBA)
        zone_mask_bytes     : masque de zone (PNG niveaux de gris — blanc=zone)
        black_threshold     : seuil noir→transparent renforcé (défaut 60)
        canny_strength      : force de l'alignement Canny (défaut 0.65)

    Pipeline appliqué DANS la zone :
        1. black_to_transparent     (seuil renforcé)
        2. remove_interior_black_voids (seuil renforcé : 50)
        3. remove_dark_specks       (agressif : lum≤80, max_area=500)
        4. refine_alpha_edges       (Canny force renforcée, guidé par l'original)

    Composition finale :
        final = raffiné × zone_poids + original_résultat × (1 − zone_poids)

    Le masque de zone est dilaté (15px) puis flou gaussien (σ=10) avant
    utilisation → transition douce et invisible entre zone retouchée et reste.
    """
    original = Image.open(io.BytesIO(original_bytes)).convert("RGBA")
    current  = Image.open(io.BytesIO(current_result_bytes)).convert("RGBA")

    # Masque de zone → niveau de gris float [0,1]
    zone_pil = Image.open(io.BytesIO(zone_mask_bytes)).convert("L")
    if zone_pil.size != current.size:
        zone_pil = zone_pil.resize(current.size, Image.LANCZOS)
    zone_np = np.array(zone_pil, dtype=np.uint8)

    # Dilation + flou → bords de zone progressifs
    k15      = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    zone_dil = cv2.dilate(zone_np, k15)
    zone_blr = cv2.GaussianBlur(zone_dil.astype(np.float32), (61, 61), 15.0)
    weight   = np.clip(zone_blr / 255.0, 0.0, 1.0)          # (H, W) float32

    # ── Passes de raffinement sur le résultat courant ──────────────
    img = current.copy()

    if black_threshold > 0:
        img = black_to_transparent(img, black_threshold=black_threshold, only_interior=True)

    img = remove_interior_black_voids(img, dark_threshold=max(black_threshold, 50))
    img = remove_dark_specks(img, lum_threshold=80, max_area=500)

    # Alignement Canny guidé par l'original (si même taille)
    if original.size == current.size:
        img = refine_alpha_edges(img, original=original, strength=canny_strength)

    # ── Blend : zone raffinée ↔ résultat original ──────────────────
    refined_np  = np.array(img,     dtype=np.float32)
    current_np  = np.array(current, dtype=np.float32)
    w4          = weight[:, :, np.newaxis]                   # broadcast RGBA
    blended     = np.clip(refined_np * w4 + current_np * (1.0 - w4), 0, 255)

    out = io.BytesIO()
    Image.fromarray(blended.astype(np.uint8), "RGBA").save(
        out, format="PNG", optimize=False, compress_level=1
    )
    return out.getvalue()


# ─────────────────────────────────────────────
# Passe 10 — Contour extérieur lisse (distance transform L2)
# ─────────────────────────────────────────────

def _exterior_background_mask(alpha: np.ndarray) -> np.ndarray:
    """
    Fond EXTÉRIEUR uniquement via flood fill depuis les bords.
    Les trous intérieurs ne sont jamais atteints.
    """
    h, w    = alpha.shape
    binary  = (alpha > 127).astype(np.uint8)
    inv     = ((1 - binary) * 255).astype(np.uint8)
    padded  = cv2.copyMakeBorder(inv, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=255)
    flood   = padded.copy()
    fmask   = np.zeros((h + 4, w + 4), np.uint8)
    cv2.floodFill(flood, fmask, seedPoint=(0, 0), newVal=128)
    return (flood[1:h+1, 1:w+1] == 128).astype(np.uint8) * 255


def add_outline(
    img: Image.Image,
    thickness: int = 12,
    color: tuple[int, int, int] = (255, 255, 255),
    feather_outer: float = 1.2,
    opacity: int = 100,
) -> Image.Image:
    """
    Contour coloré extérieur uniquement — style sticker / Lacoste.
    Les trous intérieurs du logo restent inchangés.

    Distance transform L2 → iso-contours parfaits (coins ronds, épaisseur uniforme).
    """
    data  = np.array(img, dtype=np.uint8)
    alpha = data[:, :, 3]
    h, w  = alpha.shape

    exterior   = _exterior_background_mask(alpha)
    dist       = cv2.distanceTransform(exterior, cv2.DIST_L2, cv2.DIST_MASK_PRECISE)

    feather_px = max(0.8, feather_outer * 1.5)
    t_inner    = max(0.5, thickness - feather_px)
    t_outer    = thickness + feather_px

    ring_f                 = np.zeros((h, w), dtype=np.float32)
    solid                  = (dist > 0) & (dist <= t_inner)
    ring_f[solid]          = 1.0

    fade                   = (dist > t_inner) & (dist <= t_outer)
    t                      = (dist[fade] - t_inner) / (t_outer - t_inner)
    ring_f[fade]           = np.clip(1.0 - t, 0.0, 1.0)
    ring_f[exterior == 0]  = 0.0

    ring_mask              = (ring_f * 255 * np.clip(opacity / 100.0, 0.0, 1.0)).astype(np.uint8)

    outline_layer          = np.zeros((h, w, 4), dtype=np.uint8)
    outline_layer[:, :, 0] = color[0]
    outline_layer[:, :, 1] = color[1]
    outline_layer[:, :, 2] = color[2]
    outline_layer[:, :, 3] = ring_mask

    base    = Image.fromarray(outline_layer, "RGBA")
    subject = Image.fromarray(data, "RGBA")
    base.paste(subject, mask=subject.split()[3])

    return base


def hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    hex_color = hex_color.lstrip("#")
    return tuple(int(hex_color[i:i+2], 16) for i in (0, 2, 4))


# ─────────────────────────────────────────────
# Passe 9b — Nettoyage final des bords sombres
# ─────────────────────────────────────────────

def _cleanup_dark_edge(img: Image.Image, lum_threshold: int = 55,
                       passes: int = 3) -> Image.Image:
    """
    Post-processing itératif « pelure d'oignon » :

    Chaque passe :
      1. Identifie les pixels au bord du masque alpha (2px de la frontière)
      2. Supprime ceux dont la luminance ≤ seuil (pixels sombres parasites)
      3. Inpaint les NOUVEAUX pixels de bord (les anciens voisins intérieurs
         qui se retrouvent exposés) pour nettoyer toute couleur contaminée
      4. Répète jusqu'à stabilisation (ou max passes)

    Résultat : les couches successives de pixels sombres sont toutes
    pelées et les couleurs des bords restants sont propres.
    """
    data = np.array(img, dtype=np.uint8)
    k5   = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    k3   = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))

    for i in range(passes):
        alpha = data[:, :, 3]
        lum   = (0.299 * data[:, :, 0].astype(np.float32)
               + 0.587 * data[:, :, 1].astype(np.float32)
               + 0.114 * data[:, :, 2].astype(np.float32))

        visible = (alpha > 0).astype(np.uint8)
        inner   = cv2.erode(visible, k5)
        at_edge = (visible > 0) & (inner == 0)

        # Seuil dégressif à chaque passe (55 → 45 → 35)
        # La première passe est agressive, les suivantes rattrape les résidus
        t = max(lum_threshold - i * 10, 30)
        dark_edge = at_edge & (lum <= t)

        if dark_edge.sum() == 0:
            break

        data[dark_edge, 3] = 0

        # Inpaint les nouveaux pixels de bord pour nettoyer les couleurs
        new_visible = (data[:, :, 3] > 0).astype(np.uint8)
        new_inner   = cv2.erode(new_visible, k3)
        new_edge    = ((new_visible > 0) & (new_inner == 0)).astype(np.uint8)
        if new_edge.sum() > 0:
            rgb = data[:, :, :3].copy()
            inp = cv2.inpaint(rgb, new_edge, inpaintRadius=3,
                              flags=cv2.INPAINT_TELEA)
            data[:, :, :3] = np.where(
                new_edge[:, :, np.newaxis].astype(bool), inp, rgb)

    return Image.fromarray(data, "RGBA")


# ─────────────────────────────────────────────
# Pipeline complet
# ─────────────────────────────────────────────

def process_image(
    image_bytes: bytes,
    model: str = MODEL_ISNET,
    supersampling: bool = True,
    contour_smoothing: float = 1.5,
    feather_radius: float = 1.5,
    do_defringe: bool = True,
    black_threshold: int = 40,
    black_mode: str = "full",   # "off" | "full" | "interior_voids"
    outline_enabled: bool = False,
    outline_thickness: int = 12,
    outline_color: str = "#ffffff",
    outline_feather: float = 1.2,
    outline_opacity: int = 100,
) -> bytes:
    """
    Pipeline complet 8 passes.

    model              : "isnet-general-use" | "birefnet-general"
    supersampling      : upscale 2× avant IA (images ≤ 1800px)
    contour_smoothing  : lissage géométrique des bords (0=off, 1.5=recommandé)
    feather_radius     : bilateral + guided feathering (0.5–4.0)
    do_defringe        : inpaint TELEA pour supprimer le halo couleur
    black_threshold    : luminance seuil noir→transparent (0=off)
    black_mode             : "off" | "full" | "interior_voids"
    outline_*          : paramètres du contour extérieur
    """
    # Passe 1 — suppression du fond + alpha matting
    img, img_orig = remove_background(image_bytes, model=model, supersampling=supersampling)

    # Passe 1b — Contour-fill pour TOUS les modes
    # ──────────────────────────────────────────────────────────────────────
    # rembg détecte correctement la FRONTIÈRE mais ses couleurs et alpha
    # intérieurs sont souvent dégradés. Contour-fill :
    #   → prend la FORME (contour) de rembg
    #   → prend les COULEURS de l'image originale
    #   → remplit l'intérieur à 100% opaque avec anti-aliasing sub-pixel
    #
    # Avantage pour le mode "Complet" : les passes de suppression des noirs
    # (black_to_transparent, remove_interior_black_voids) travaillent sur un
    # masque SOLIDE et PROPRE → les vides enclavés sont bien définis
    # topologiquement → nettoyage aussi bon que le mode "Vides intérieurs".
    img = _contour_fill_alpha(img, img_orig)

    # Passes 7 & 8 — suppression des noirs selon le mode choisi
    if black_mode == "full" and black_threshold > 0:
        # Complet : seuillage luminance (tous les noirs visibles)
        img = black_to_transparent(img, black_threshold=black_threshold, only_interior=True)
        # Pass A : vides intérieurs enclavés (lettres M/D, bouche du loup…)
        img = remove_interior_black_voids(img, dark_threshold=max(black_threshold, 35))
        # Pass B : second passage avec seuil +15 pour les résidus BiRefNet
        #   Après le pass A, certains pixels sombres dans les vides ont perdu leurs
        #   voisins noirs → ils sont maintenant isolés et détectables à seuil plus haut.
        img = remove_interior_black_voids(img, dark_threshold=min(max(black_threshold + 15, 50), 80))

    elif black_mode == "interior_voids":
        t = max(black_threshold, 35) if black_threshold > 0 else 35
        img = remove_interior_black_voids(img, dark_threshold=t)
        img = remove_interior_black_voids(img, dark_threshold=min(t + 15, 80))

    # Si black_mode == "off" : on ne touche pas aux noirs

    # Passe 9 — micro-taches sombres résiduelles → transparent
    if black_mode != "off":
        img = remove_dark_specks(img, lum_threshold=70, max_area=200)

    # Passe 9b — nettoyage final itératif des bords sombres
    #   Uniquement pour "complet" et "vides intérieurs" — jamais en mode "off"
    #   (extérieur seulement) car le noir au bord EST le design du logo.
    if black_mode != "off":
        img = _cleanup_dark_edge(img, lum_threshold=55, passes=3)

    # Passe 10 — contour extérieur lisse
    if outline_enabled and outline_thickness > 0:
        rgb = hex_to_rgb(outline_color)
        img = add_outline(img, thickness=outline_thickness, color=rgb, feather_outer=outline_feather, opacity=outline_opacity)

    out = io.BytesIO()
    img.save(out, format="PNG", optimize=False, compress_level=1)
    return out.getvalue()
