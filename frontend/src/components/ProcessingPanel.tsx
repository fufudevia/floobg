"use client";

import { useState } from "react";
import { Crosshair } from "lucide-react";

/* ─── Types ───────────────────────────────────────────────── */

export interface ProcessingParams {
  model: "isnet-general-use" | "birefnet-general";
  supersampling: boolean;
  contour_smoothing: number;
  black_threshold: number;
  feather_radius: number;
  do_defringe: boolean;
  black_mode: "off" | "full" | "interior_voids";
  outline_enabled: boolean;
  outline_thickness: number;
  outline_color: string;
  outline_feather: number;
  outline_opacity: number;
}

export const DEFAULT_PARAMS: ProcessingParams = {
  model: "isnet-general-use",
  supersampling: true,
  contour_smoothing: 2.0,
  black_threshold: 40,
  feather_radius: 1.5,
  do_defringe: true,
  black_mode: "full",
  outline_enabled: false,
  outline_thickness: 12,
  outline_color: "#ffffff",
  outline_feather: 1.2,
  outline_opacity: 100,
};

const PRESET_COLORS = [
  "#ffffff", "#000000", "#f87171", "#fb923c",
  "#fbbf24", "#34d399", "#60a5fa", "#a78bfa",
];

interface Props {
  params: ProcessingParams;
  onChange: (p: ProcessingParams) => void;
  disabled?: boolean;
  imageFile?: File | null;
}

/* ─── Utilitaires ─────────────────────────────────────────── */

function hexToLuminance(hex: string): number {
  const m = hex.match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return 0;
  return Math.round(
    0.299 * parseInt(m[1], 16) +
    0.587 * parseInt(m[2], 16) +
    0.114 * parseInt(m[3], 16)
  );
}

async function detectDominantBorderColor(file: File): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const S = 80;
      const cv = document.createElement("canvas");
      cv.width = S; cv.height = S;
      const ctx = cv.getContext("2d")!;
      ctx.drawImage(img, 0, 0, S, S);
      URL.revokeObjectURL(url);

      const { data } = ctx.getImageData(0, 0, S, S);
      const counts: Record<string, { r: number; g: number; b: number; n: number }> = {};
      const BORDER = 8;

      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          if (x >= BORDER && x < S - BORDER && y >= BORDER && y < S - BORDER) continue;
          const i = (y * S + x) * 4;
          const r = Math.round(data[i]     / 16) * 16;
          const g = Math.round(data[i + 1] / 16) * 16;
          const b = Math.round(data[i + 2] / 16) * 16;
          const k = `${r},${g},${b}`;
          if (!counts[k]) counts[k] = { r, g, b, n: 0 };
          counts[k].n++;
        }
      }

      const top = Object.values(counts).sort((a, b) => b.n - a.n)[0] ?? { r: 0, g: 0, b: 0 };
      const h = (v: number) => v.toString(16).padStart(2, "0");
      resolve(`#${h(top.r)}${h(top.g)}${h(top.b)}`);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve("#000000"); };
    img.src = url;
  });
}

/* ─── Sous-composants ─────────────────────────────────────── */

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-subtle)" }}>
        {title}
      </p>
      {children}
    </div>
  );
}

function Divider() {
  return <div className="h-px" style={{ background: "var(--surface-border)" }} />;
}

function Desc({ children }: { children: string }) {
  return (
    <p className="text-xs leading-relaxed mt-0.5" style={{ color: "var(--text-subtle)" }}>
      {children}
    </p>
  );
}

function Slider({
  label, desc, value, min, max, step, onChange, disabled,
}: {
  label: string; desc: string; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void; disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex justify-between items-center">
        <span className="text-sm font-medium" style={{ color: "var(--text)" }}>{label}</span>
        <span
          className="text-sm font-mono font-semibold tabular-nums px-2 py-0.5 rounded-md"
          style={{ background: "var(--primary-subtle)", color: "var(--primary-light)" }}
        >
          {value}
        </span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full"
      />
      <Desc>{desc}</Desc>
    </div>
  );
}

function Toggle({
  label, desc, checked, onChange, disabled,
}: {
  label: string; desc: string; checked: boolean;
  onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => !disabled && onChange(!checked)}
        disabled={disabled}
        className="flex items-center justify-between w-full"
        style={{ opacity: disabled ? 0.4 : 1, cursor: disabled ? "not-allowed" : "pointer" }}
      >
        <span className="text-sm font-medium text-left" style={{ color: "var(--text)" }}>{label}</span>

        {/* Track */}
        <div
          className="relative shrink-0 ml-3"
          style={{
            width: 44, height: 24,
            borderRadius: 999,
            background: checked ? "var(--primary)" : "var(--toggle-off)",
            border: checked ? "1.5px solid transparent" : "1.5px solid var(--btn-border)",
            transition: "background var(--duration) var(--ease-out), border-color var(--duration) var(--ease-out)",
          }}
        >
          {/* Knob */}
          <span
            className="absolute rounded-full bg-white"
            style={{
              top: 1, left: 2,
              width: 18, height: 18,
              boxShadow: "0 1px 3px rgba(0,0,0,0.3)",
              transform: checked ? "translateX(20px)" : "translateX(0px)",
              transition: "transform var(--duration) var(--ease-out)",
            }}
          />
        </div>
      </button>
      <Desc>{desc}</Desc>
    </div>
  );
}

/* ─── Composant principal ─────────────────────────────────── */

export function ProcessingPanel({ params, onChange, disabled, imageFile }: Props) {
  const set = <K extends keyof ProcessingParams>(k: K, v: ProcessingParams[K]) =>
    onChange({ ...params, [k]: v });

  /* ── Détection couleur de fond ── */
  const [bgColorHex, setBgColorHex]   = useState("#000000");
  const [colorSource, setColorSource] = useState<"none" | "auto" | "manual">("none");
  const [detecting, setDetecting]     = useState(false);

  const handleManualColor = (e: React.ChangeEvent<HTMLInputElement>) => {
    setBgColorHex(e.target.value);
    setColorSource("manual");
  };

  const handleDetect = async () => {
    if (!imageFile) return;
    setDetecting(true);
    try {
      const hex = await detectDominantBorderColor(imageFile);
      setBgColorHex(hex);
      setColorSource("auto");
    } finally {
      setDetecting(false);
    }
  };

  const applyBgColor = () => {
    const lum = hexToLuminance(bgColorHex);
    set("black_threshold", Math.min(lum + 20, 240));
    if (params.black_mode === "off") set("black_mode", "full");
  };

  const luminance = hexToLuminance(bgColorHex);

  return (
    <div
      className="flex flex-col gap-6"
      style={{ opacity: disabled ? 0.65 : 1, transition: "opacity var(--duration)" }}
    >

      {/* ── Modèle IA ── */}
      <Section title="Modèle IA">
        <div className="grid grid-cols-2 gap-2">
          {([
            { id: "isnet-general-use", label: "IS-Net",   tag: "Rapide" },
            { id: "birefnet-general",  label: "BiRefNet", tag: "Précis" },
          ] as const).map((m) => (
            <button
              key={m.id}
              onClick={() => set("model", m.id)}
              disabled={disabled}
              className="relative flex flex-col items-center justify-center py-3 rounded-xl text-sm font-medium"
              style={{
                border: `1px solid ${params.model === m.id ? "var(--primary)" : "var(--btn-border)"}`,
                background: params.model === m.id ? "var(--primary-subtle)" : "var(--surface-raised)",
                color: params.model === m.id ? "var(--primary-light)" : "var(--text-muted)",
                cursor: disabled ? "not-allowed" : "pointer",
                transition: "all var(--duration-fast) var(--ease-out)",
              }}
            >
              <span className="font-semibold">{m.label}</span>
              <span className="text-xs mt-0.5 opacity-70">{m.tag}</span>
              {params.model === m.id && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ background: "var(--primary-light)" }} />
              )}
            </button>
          ))}
        </div>
        <Desc>
          {params.model === "isnet-general-use"
            ? "IS-Net — polyvalent et rapide. Idéal pour logos, objets, produits et sujets simples."
            : "BiRefNet — plus précis sur les détails fins : cheveux, poils, contours complexes et transparences."}
        </Desc>
      </Section>

      <Divider />

      {/* ── Couleur de fond ── */}
      <Section title="Couleur de fond">

        {/* Encart principal */}
        <div
          className="flex items-center gap-3 p-3 rounded-xl"
          style={{
            background: "var(--surface-raised)",
            border: `1.5px solid ${colorSource !== "none" ? "var(--primary)" : "var(--btn-border)"}`,
            transition: "border-color var(--duration-fast)",
          }}
        >
          {/* Color picker pastille */}
          <label
            title="Sélectionner manuellement la couleur de fond"
            style={{
              position: "relative", flexShrink: 0,
              width: 44, height: 44, borderRadius: 12,
              border: "2px solid var(--btn-border)",
              background: "var(--surface)",
              padding: 4, cursor: "pointer",
              boxShadow: colorSource !== "none" ? `0 0 0 2px var(--surface), 0 0 0 4px ${bgColorHex}55` : "none",
              transition: "box-shadow var(--duration-fast)",
            }}
          >
            <div style={{ width: "100%", height: "100%", borderRadius: 7, background: bgColorHex, pointerEvents: "none" }} />
            <input
              type="color"
              value={bgColorHex}
              onChange={handleManualColor}
              disabled={disabled}
              style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", width: "100%", height: "100%" }}
            />
          </label>

          {/* Info */}
          <div className="flex flex-col leading-tight flex-1 min-w-0">
            <span className="text-sm font-medium truncate" style={{ color: "var(--text)" }}>
              {colorSource === "auto"   ? "Couleur détectée"
               : colorSource === "manual" ? "Couleur personnalisée"
               : "Non définie — cliquez sur la pastille"}
            </span>
            <span className="text-xs font-mono" style={{ color: "var(--text-subtle)" }}>
              {colorSource !== "none" ? `${bgColorHex} · luminance ${luminance}/255` : "ou utilisez la détection auto"}
            </span>
          </div>

          {/* Boutons */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Détecter auto */}
            <button
              onClick={handleDetect}
              disabled={!imageFile || detecting || !!disabled}
              title={imageFile ? "Analyser les bords de l'image" : "Importez d'abord une image (étape 1)"}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--btn-border)",
                color: imageFile && !detecting && !disabled ? "var(--text-muted)" : "var(--text-subtle)",
                cursor: imageFile && !detecting && !disabled ? "pointer" : "not-allowed",
                transition: "all var(--duration-fast)",
              }}
              onMouseEnter={(e) => {
                if (imageFile && !detecting && !disabled) e.currentTarget.style.color = "var(--text)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = imageFile && !detecting && !disabled ? "var(--text-muted)" : "var(--text-subtle)";
              }}
            >
              {detecting ? (
                <span
                  className="w-3 h-3 rounded-full border-2 animate-spin-smooth inline-block shrink-0"
                  style={{ borderColor: "var(--text-subtle) transparent transparent" }}
                />
              ) : (
                <Crosshair size={12} />
              )}
              {detecting ? "Analyse…" : "Détecter"}
            </button>

            {/* Appliquer */}
            {colorSource !== "none" && (
              <button
                onClick={applyBgColor}
                disabled={!!disabled}
                className="flex items-center px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                style={{
                  background: "var(--primary-subtle)",
                  border: "1px solid var(--primary-glow)",
                  color: "var(--primary-light)",
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                Appliquer
              </button>
            )}
          </div>
        </div>

        <Desc>
          Sélectionnez la couleur dominante de l&apos;arrière-plan manuellement ou via la détection automatique (disponible après import). &quot;Appliquer&quot; ajuste le seuil de transparence en conséquence.
        </Desc>
      </Section>

      <Divider />

      {/* ── Qualité ── */}
      <Section title="Qualité">
        <Toggle
          label="Suréchantillonnage 2×"
          desc="Double la résolution avant l'IA pour un masque plus précis sur les petits détails. Recommandé pour les images de moins de 1800 px."
          checked={params.supersampling}
          onChange={(v) => set("supersampling", v)}
          disabled={disabled}
        />
        <Toggle
          label="Correction de frange"
          desc="Supprime le halo de couleur résiduel aux bords du sujet après détourage."
          checked={params.do_defringe}
          onChange={(v) => set("do_defringe", v)}
          disabled={disabled}
        />
        <Slider
          label="Lissage contour"
          desc="Valeur basse = bords nets (logos). Valeur haute = bords doux (photos)."
          value={params.contour_smoothing} min={0} max={4} step={0.1}
          onChange={(v) => set("contour_smoothing", v)}
          disabled={disabled}
        />
        <Slider
          label="Douceur bords"
          desc="Fondu des bords semi-transparents. Valeur haute = transition plus progressive."
          value={params.feather_radius} min={0.5} max={4} step={0.1}
          onChange={(v) => set("feather_radius", v)}
          disabled={disabled}
        />
      </Section>

      <Divider />

      {/* ── Zones sombres ── */}
      <Section title="Zones sombres">

        {/* Seuil de transparence */}
        <Slider
          label="Seuil de transparence"
          desc="Pixels plus sombres que ce seuil deviennent transparents. 0 = aucun effet. Utilisez 'Couleur de fond → Appliquer' pour le calculer automatiquement."
          value={params.black_threshold} min={0} max={255} step={1}
          onChange={(v) => set("black_threshold", v)}
          disabled={disabled}
        />

        {/* Mode suppression */}
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium" style={{ color: "var(--text)" }}>Mode suppression</span>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              { id: "off",            label: "Désactivé", sub: "Aucun effet" },
              { id: "full",           label: "Intégral",  sub: "Zones & artefacts" },
              { id: "interior_voids", label: "Intérieur", sub: "Vides creux seuls" },
            ] as const).map((m) => (
              <button
                key={m.id}
                onClick={() => set("black_mode", m.id)}
                disabled={disabled}
                className="flex flex-col items-center justify-center gap-0.5 py-2.5 rounded-xl text-xs font-medium"
                style={{
                  border: `1px solid ${params.black_mode === m.id ? "var(--primary)" : "var(--btn-border)"}`,
                  background: params.black_mode === m.id ? "var(--primary-subtle)" : "var(--surface-raised)",
                  color: params.black_mode === m.id ? "var(--primary-light)" : "var(--text-muted)",
                  cursor: disabled ? "not-allowed" : "pointer",
                  transition: "all var(--duration-fast) var(--ease-out)",
                }}
              >
                <span className="font-semibold">{m.label}</span>
                <span style={{ fontSize: 10, opacity: 0.7 }}>{m.sub}</span>
              </button>
            ))}
          </div>
          <Desc>
            {params.black_mode === "off"
              ? "Les pixels noirs à l'intérieur du sujet détouré sont conservés. Seul l'arrière-plan est transparent (détourage standard, sans suppression supplémentaire du noir)."
              : params.black_mode === "full"
              ? "Supprime pixels sombres, vides intérieurs et artefacts de bord."
              : "Supprime uniquement les trous intérieurs (lettres creuses, logos). Préserve les ombres légitimes."}
          </Desc>
        </div>
      </Section>

      <Divider />

      {/* ── Bordure / Sticker ── */}
      <Section title="Bordure / Sticker">
        <Toggle
          label="Activer la bordure"
          desc="Ajoute un contour coloré autour du sujet, style sticker. Calculé par transformée de distance."
          checked={params.outline_enabled}
          onChange={(v) => set("outline_enabled", v)}
          disabled={disabled}
        />

        {params.outline_enabled && (
          <div
            className="flex flex-col gap-4 pl-4 border-l-2 animate-fade-in"
            style={{ borderColor: "var(--primary-glow)" }}
          >
            <Slider
              label="Épaisseur (px)"
              desc="Largeur du contour sur l'image finale."
              value={params.outline_thickness} min={1} max={60} step={1}
              onChange={(v) => set("outline_thickness", v)}
              disabled={disabled}
            />
            <Slider
              label="Douceur bord externe"
              desc="0.8 = net et précis · 2.0 = très fondu et doux."
              value={params.outline_feather} min={0.8} max={2} step={0.1}
              onChange={(v) => set("outline_feather", v)}
              disabled={disabled}
            />
            <Slider
              label="Opacité (%)"
              desc="100 % = plein · 0 % = invisible."
              value={params.outline_opacity} min={0} max={100} step={1}
              onChange={(v) => set("outline_opacity", v)}
              disabled={disabled}
            />

            {/* ── Couleur du contour ── */}
            <div className="flex flex-col gap-3">
              <span className="text-sm font-medium" style={{ color: "var(--text)" }}>
                Couleur du contour
              </span>

              {/* Rangée 1 — Couleurs prédéfinies */}
              <div className="flex flex-wrap gap-2">
                {PRESET_COLORS.map(color => (
                  <button
                    key={color}
                    onClick={() => set("outline_color", color)}
                    title={color}
                    style={{
                      width: 28, height: 28, borderRadius: 7,
                      background: color, flexShrink: 0, cursor: "pointer",
                      border: `2.5px solid ${params.outline_color === color ? "var(--primary)" : "var(--btn-border)"}`,
                      boxShadow: params.outline_color === color ? "0 0 0 3px var(--primary-glow)" : "none",
                      transition: "border-color var(--duration-fast), box-shadow var(--duration-fast)",
                    }}
                  />
                ))}
              </div>

              {/* Rangée 2 — Couleur personnalisée */}
              <div
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl"
                style={{
                  background: "var(--surface-raised)",
                  border: `1.5px solid ${
                    !PRESET_COLORS.includes(params.outline_color)
                      ? "var(--primary)"
                      : "var(--btn-border)"
                  }`,
                  transition: "border-color var(--duration-fast)",
                }}
              >
                {/* Pastille + picker */}
                <label
                  title="Sélectionner une couleur personnalisée"
                  style={{
                    position: "relative", flexShrink: 0,
                    width: 32, height: 32, borderRadius: 9,
                    border: "2px solid var(--btn-border)",
                    background: "var(--surface)",
                    padding: 3, cursor: "pointer",
                    boxShadow: `0 0 0 2px var(--surface), 0 0 0 4px ${params.outline_color}55`,
                  }}
                >
                  <div style={{
                    width: "100%", height: "100%",
                    borderRadius: 5, background: params.outline_color,
                    pointerEvents: "none",
                  }} />
                  <input
                    type="color"
                    value={params.outline_color}
                    onChange={(e) => set("outline_color", e.target.value)}
                    disabled={disabled}
                    style={{
                      position: "absolute", inset: 0,
                      opacity: 0, cursor: "pointer",
                      width: "100%", height: "100%",
                    }}
                  />
                </label>

                {/* Texte + hex */}
                <div className="flex flex-col leading-tight">
                  <span className="text-xs font-medium" style={{ color: "var(--text)" }}>
                    Couleur personnalisée
                  </span>
                  <span className="text-xs font-mono" style={{ color: "var(--text-subtle)" }}>
                    {params.outline_color}
                  </span>
                </div>

                <span className="ml-auto text-xs" style={{ color: "var(--text-subtle)" }}>
                  Cliquez sur la pastille
                </span>
              </div>
            </div>
          </div>
        )}
      </Section>
    </div>
  );
}
