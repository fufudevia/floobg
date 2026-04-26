"use client";

import { useState, useRef } from "react";
import { Download, Copy, Check, Paintbrush, ZoomIn, ZoomOut, Maximize2, Archive } from "lucide-react";
import { useUpscaleJob } from "@/hooks/useUpscaleJob";

interface Props {
  imageb64: string;
  filename: string;
  originalSrc?: string;
  onRefine?: () => void;
}

const ZOOM_STEPS = [50, 75, 100, 125, 150, 200];

type ViewMode = "after" | "before" | "compare";
type BgMode   = "transparent" | "white" | "black" | "custom" | "gradient-soft" | "gradient-dark";

const BG_OPTIONS: { id: BgMode; label: string; swatchStyle?: React.CSSProperties }[] = [
  { id: "transparent",   label: "Transparent" },
  { id: "white",         label: "Blanc",        swatchStyle: { background: "#ffffff", border: "1px solid rgba(128,128,128,0.3)" } },
  { id: "black",         label: "Noir",         swatchStyle: { background: "#111111" } },
  { id: "gradient-soft", label: "Dégradé clair", swatchStyle: { background: "linear-gradient(135deg,#e0e7ff,#fce7f3)" } },
  { id: "gradient-dark", label: "Dégradé sombre", swatchStyle: { background: "linear-gradient(135deg,#1e1b4b,#312e81)" } },
  { id: "custom",        label: "Couleur" },
];

const CHECKER: React.CSSProperties = {
  backgroundColor: "var(--checker-b)",
  backgroundImage: "repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%)",
  backgroundSize: "10px 10px",
};

/* ─── ZIP helpers ─────────────────────────────────────────── */

const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

async function makeZip(files: { name: string; data: Uint8Array }[]): Promise<Blob> {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const now = new Date();
  const dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (Math.floor(now.getSeconds() / 2))) >>> 0;
  const dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) >>> 0;
  const b = (n: number, s: number) => (n >>> s) & 0xff;

  for (const file of files) {
    const nb = enc.encode(file.name);
    const crc = crc32(file.data);
    const sz = file.data.length;

    const lh = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00,
      b(dt,0),b(dt,8), b(dd,0),b(dd,8),
      b(crc,0),b(crc,8),b(crc,16),b(crc,24),
      b(sz,0),b(sz,8),b(sz,16),b(sz,24),
      b(sz,0),b(sz,8),b(sz,16),b(sz,24),
      nb.length & 0xff, (nb.length >> 8) & 0xff, 0x00, 0x00,
      ...nb,
    ]);
    localParts.push(lh, file.data);

    const ch = new Uint8Array([
      0x50, 0x4b, 0x01, 0x02, 0x14, 0x00, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00,
      b(dt,0),b(dt,8), b(dd,0),b(dd,8),
      b(crc,0),b(crc,8),b(crc,16),b(crc,24),
      b(sz,0),b(sz,8),b(sz,16),b(sz,24),
      b(sz,0),b(sz,8),b(sz,16),b(sz,24),
      nb.length & 0xff, (nb.length >> 8) & 0xff,
      0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00, 0x00,0x00,0x00,0x00,
      b(offset,0),b(offset,8),b(offset,16),b(offset,24),
      ...nb,
    ]);
    centralParts.push(ch);
    offset += lh.length + sz;
  }

  const cdSz = centralParts.reduce((s, p) => s + p.length, 0);
  const n = files.length;
  const eocd = new Uint8Array([
    0x50, 0x4b, 0x05, 0x06, 0x00, 0x00, 0x00, 0x00,
    n & 0xff, (n >> 8) & 0xff, n & 0xff, (n >> 8) & 0xff,
    b(cdSz,0),b(cdSz,8),b(cdSz,16),b(cdSz,24),
    b(offset,0),b(offset,8),b(offset,16),b(offset,24),
    0x00, 0x00,
  ]);

  return new Blob([concatBytes(...localParts, ...centralParts, eocd)], { type: "application/zip" });
}

/* ─── Export helpers ──────────────────────────────────────── */

async function exportAs(
  src: string,
  format: "png" | "jpg" | "webp",
  bgColor: string | null,
  downloadName: string,
) {
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = src; });
  const cv = document.createElement("canvas");
  cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const ctx = cv.getContext("2d")!;
  if (bgColor) { ctx.fillStyle = bgColor; ctx.fillRect(0, 0, cv.width, cv.height); }
  ctx.drawImage(img, 0, 0);
  const mime = format === "jpg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
  cv.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = downloadName; a.click();
    URL.revokeObjectURL(url);
  }, mime, 0.93);
}

async function exportWithBg(
  src: string,
  bgMode: BgMode,
  customBg: string,
  baseName: string,
) {
  const img = new Image();
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = rej; img.src = src; });
  const cv = document.createElement("canvas");
  cv.width = img.naturalWidth; cv.height = img.naturalHeight;
  const ctx = cv.getContext("2d")!;

  if (bgMode === "white") {
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
  } else if (bgMode === "black") {
    ctx.fillStyle = "#111111"; ctx.fillRect(0, 0, cv.width, cv.height);
  } else if (bgMode === "custom") {
    ctx.fillStyle = customBg; ctx.fillRect(0, 0, cv.width, cv.height);
  } else if (bgMode === "gradient-soft") {
    const g = ctx.createLinearGradient(0, 0, cv.width, cv.height);
    g.addColorStop(0, "#e0e7ff"); g.addColorStop(1, "#fce7f3");
    ctx.fillStyle = g; ctx.fillRect(0, 0, cv.width, cv.height);
  } else if (bgMode === "gradient-dark") {
    const g = ctx.createLinearGradient(0, 0, cv.width, cv.height);
    g.addColorStop(0, "#1e1b4b"); g.addColorStop(1, "#312e81");
    ctx.fillStyle = g; ctx.fillRect(0, 0, cv.width, cv.height);
  }

  ctx.drawImage(img, 0, 0);
  const useJpeg = bgMode === "white" || bgMode === "black" || bgMode === "custom";
  const mime = useJpeg ? "image/jpeg" : "image/png";
  cv.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${baseName}-floobg-fond.${useJpeg ? "jpg" : "png"}`;
    a.click(); URL.revokeObjectURL(url);
  }, mime, 0.93);
}

/* ─── Component ───────────────────────────────────────────── */

export function ResultViewer({ imageb64, filename, originalSrc, onRefine }: Props) {
  const [copied, setCopied]           = useState(false);
  const [viewMode, setViewMode]       = useState<ViewMode>("after");
  const [zoom, setZoom]               = useState(100);
  const [bgMode, setBgMode]           = useState<BgMode>("transparent");
  const [customBg, setCustomBg]       = useState("#6366f1");
  const [archiveMode, setArchiveMode] = useState<"separate" | "zip">("separate");
  const [comparePos, setComparePos]   = useState(50);
  const [sliding, setSliding]         = useState(false);
  const compareRef = useRef<HTMLDivElement>(null);

  const { status: upscaleStatus, result: upscaleResult, error: upscaleError, usedScale, upscale, reset: upscaleReset } = useUpscaleJob();

  const src        = `data:image/png;base64,${imageb64}`;
  const currentSrc = upscaleResult ? `data:image/png;base64,${upscaleResult}` : src;
  const baseName   = filename.replace(/\.[^.]+$/, "");

  /* ── Background container style ── */
  const bgStyles: Record<BgMode, React.CSSProperties> = {
    transparent:    CHECKER,
    white:          { background: "#ffffff" },
    black:          { background: "#111111" },
    "gradient-soft":{ background: "linear-gradient(135deg,#e0e7ff,#fce7f3)" },
    "gradient-dark":{ background: "linear-gradient(135deg,#1e1b4b,#312e81)" },
    custom:         { background: customBg },
  };
  const containerBg = bgStyles[bgMode];

  /* ── Zoom ── */
  const zoomOut    = () => { const n = [...ZOOM_STEPS].reverse().find(z => z < zoom); if (n) setZoom(n); };
  const zoomIn     = () => { const n = ZOOM_STEPS.find(z => z > zoom); if (n) setZoom(n); };
  const canZoomOut = zoom > ZOOM_STEPS[0];
  const canZoomIn  = zoom < ZOOM_STEPS[ZOOM_STEPS.length - 1];

  /* ── Copy ── */
  const copy = async () => {
    try {
      const blob = await (await fetch(currentSrc)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      await navigator.clipboard.writeText(currentSrc);
    }
  };

  /* ── Compare slider ── */
  const updateCompare = (e: React.PointerEvent) => {
    if (!compareRef.current) return;
    const rect = compareRef.current.getBoundingClientRect();
    setComparePos(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
  };

  /* ── Export tout : fichiers séparés ── */
  const exportAll = async () => {
    await exportAs(currentSrc, "png",  null,      `${baseName}-transparent.png`);
    await exportAs(currentSrc, "jpg",  "#ffffff", `${baseName}-fond-blanc.jpg`);
    await exportAs(currentSrc, "webp", null,      `${baseName}-transparent.webp`);
  };

  /* ── Export tout : archive ZIP ── */
  const exportAllZip = async () => {
    const toUint8 = (fmt: "png" | "jpg" | "webp", bg: string | null): Promise<Uint8Array> =>
      new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => {
          const cv = document.createElement("canvas");
          cv.width = img.naturalWidth; cv.height = img.naturalHeight;
          const ctx = cv.getContext("2d")!;
          if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, cv.width, cv.height); }
          ctx.drawImage(img, 0, 0);
          const mime = fmt === "jpg" ? "image/jpeg" : fmt === "webp" ? "image/webp" : "image/png";
          cv.toBlob(b => b ? b.arrayBuffer().then(ab => res(new Uint8Array(ab))) : rej(new Error("toBlob")), mime, 0.93);
        };
        img.onerror = rej;
        img.src = currentSrc;
      });

    const files = [
      { name: `${baseName}-transparent.png`,  data: await toUint8("png",  null) },
      { name: `${baseName}-fond-blanc.jpg`,   data: await toUint8("jpg",  "#ffffff") },
      { name: `${baseName}-transparent.webp`, data: await toUint8("webp", null) },
    ];
    const zip = await makeZip(files);
    const url = URL.createObjectURL(zip);
    const a = document.createElement("a"); a.href = url; a.download = `${baseName}-floobg.zip`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4 animate-fade-in">

      {/* ── Toolbar : mode vue + zoom ── */}
      <div className="flex items-center justify-between gap-3 flex-wrap">

        {/* Mode : Après / Avant / Comparer */}
        <div
          className="flex items-center rounded-xl p-0.5 text-xs font-semibold"
          style={{ background: "var(--surface-raised)", border: "1px solid var(--surface-border)" }}
        >
          {(["after", "before", "compare"] as ViewMode[]).map((m) => {
            const labels: Record<ViewMode, string> = { after: "Après", before: "Avant", compare: "Comparer" };
            const isDisabled = m !== "after" && !originalSrc;
            return (
              <button
                key={m}
                onClick={() => !isDisabled && setViewMode(m)}
                className="px-3 py-1.5 rounded-lg"
                style={{
                  background: viewMode === m ? "var(--primary)" : "transparent",
                  color: viewMode === m ? "#fff" : isDisabled ? "var(--text-subtle)" : "var(--text-muted)",
                  cursor: isDisabled ? "not-allowed" : "pointer",
                  transition: "all var(--duration-fast) var(--ease-out)",
                }}
              >
                {labels[m]}
              </button>
            );
          })}
        </div>

        {/* Zoom (masqué en mode compare) */}
        {viewMode !== "compare" && (
          <div
            className="flex items-center gap-1 rounded-xl p-0.5"
            style={{ background: "var(--surface-raised)", border: "1px solid var(--surface-border)" }}
          >
            <button onClick={zoomOut} disabled={!canZoomOut}
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{ color: canZoomOut ? "var(--text-muted)" : "var(--text-subtle)", cursor: canZoomOut ? "pointer" : "not-allowed" }}
              onMouseEnter={(e) => { if (canZoomOut) e.currentTarget.style.color = "var(--text)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = canZoomOut ? "var(--text-muted)" : "var(--text-subtle)"; }}
              title="Dézoomer">
              <ZoomOut size={14} />
            </button>
            <button onClick={() => setZoom(100)}
              className="px-2 h-7 rounded-lg text-xs font-mono font-semibold tabular-nums"
              style={{ minWidth: 44, textAlign: "center", color: "var(--text-muted)" }}
              title="Réinitialiser le zoom">
              {zoom}%
            </button>
            <button onClick={zoomIn} disabled={!canZoomIn}
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{ color: canZoomIn ? "var(--text-muted)" : "var(--text-subtle)", cursor: canZoomIn ? "pointer" : "not-allowed" }}
              onMouseEnter={(e) => { if (canZoomIn) e.currentTarget.style.color = "var(--text)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = canZoomIn ? "var(--text-muted)" : "var(--text-subtle)"; }}
              title="Zoomer">
              <ZoomIn size={14} />
            </button>
          </div>
        )}
      </div>

      {/* ── Fond de remplacement (mode after uniquement) ── */}
      {viewMode === "after" && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-subtle)" }}>Fond</span>

          {/* Grille 3×2 */}
          <div className="grid grid-cols-3 gap-1.5">
            {BG_OPTIONS.map((opt) => {
              const isActive = bgMode === opt.id;

              if (opt.id === "custom") {
                return (
                  <label
                    key="custom"
                    className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium cursor-pointer"
                    style={{
                      border: `1px solid ${isActive ? "var(--primary)" : "var(--btn-border)"}`,
                      background: isActive ? "var(--primary-subtle)" : "var(--surface-raised)",
                      color: isActive ? "var(--primary-light)" : "var(--text-muted)",
                      transition: "all var(--duration-fast) var(--ease-out)",
                      position: "relative",
                    }}
                  >
                    <span style={{
                      display: "inline-block", width: 10, height: 10, borderRadius: 3, flexShrink: 0,
                      background: isActive ? customBg : "var(--text-subtle)",
                      border: "1px solid var(--btn-border)",
                    }} />
                    {opt.label}
                    <input
                      type="color"
                      value={customBg}
                      onChange={(e) => { setCustomBg(e.target.value); setBgMode("custom"); }}
                      style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer", width: "100%", height: "100%" }}
                    />
                  </label>
                );
              }

              return (
                <button
                  key={opt.id}
                  onClick={() => setBgMode(opt.id)}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium"
                  style={{
                    border: `1px solid ${isActive ? "var(--primary)" : "var(--btn-border)"}`,
                    background: isActive ? "var(--primary-subtle)" : "var(--surface-raised)",
                    color: isActive ? "var(--primary-light)" : "var(--text-muted)",
                    cursor: "pointer",
                    transition: "all var(--duration-fast) var(--ease-out)",
                  }}
                >
                  {/* Mini swatch */}
                  {opt.id === "transparent" ? (
                    <span style={{
                      display: "inline-block", width: 10, height: 10, borderRadius: 3, flexShrink: 0,
                      backgroundImage: "repeating-conic-gradient(rgba(128,128,128,0.4) 0% 25%, transparent 0% 50%) 0 0 / 6px 6px",
                    }} />
                  ) : (
                    <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, flexShrink: 0, ...opt.swatchStyle }} />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Télécharger avec le fond actuel */}
          {bgMode !== "transparent" && (
            <button
              onClick={() => exportWithBg(currentSrc, bgMode, customBg, baseName)}
              className="flex items-center justify-center gap-2 w-full py-2 rounded-lg text-xs font-semibold"
              style={{
                background: "var(--surface-raised)",
                border: "1px solid var(--btn-border)",
                color: "var(--text-muted)",
                cursor: "pointer",
                transition: "all var(--duration-fast)",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--primary-light)"; e.currentTarget.style.color = "var(--text)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--btn-border)"; e.currentTarget.style.color = "var(--text-muted)"; }}
            >
              <Download size={12} />
              Télécharger avec ce fond
            </button>
          )}
        </div>
      )}

      {/* ── Aperçu image ── */}
      {viewMode === "compare" && originalSrc ? (
        /* ── Mode comparaison glissière ── */
        <div
          ref={compareRef}
          className="relative select-none rounded-2xl overflow-hidden"
          style={{ border: "1px solid var(--surface-border)", cursor: "ew-resize", maxHeight: 520, minHeight: 200 }}
          onPointerDown={(e) => { compareRef.current?.setPointerCapture(e.pointerId); setSliding(true); updateCompare(e); }}
          onPointerMove={(e) => { if (sliding) updateCompare(e); }}
          onPointerUp={() => setSliding(false)}
          onPointerCancel={() => setSliding(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={originalSrc} alt="Image originale" draggable={false}
            style={{ display: "block", width: "100%", maxHeight: 520, objectFit: "contain", pointerEvents: "none" }} />

          <div
            className="absolute inset-0"
            style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)`, ...CHECKER }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={currentSrc} alt="Résultat détouré" draggable={false}
              style={{ display: "block", width: "100%", maxHeight: 520, objectFit: "contain", pointerEvents: "none" }} />
          </div>

          {/* Poignée */}
          <div className="absolute inset-y-0 flex items-center justify-center"
            style={{ left: `${comparePos}%`, transform: "translateX(-50%)", width: 36, pointerEvents: "none" }}>
            <div style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: 2, transform: "translateX(-50%)", background: "white", boxShadow: "0 0 6px rgba(0,0,0,0.5)" }} />
            <div style={{ width: 30, height: 30, borderRadius: "50%", background: "white", boxShadow: "0 2px 10px rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "#444", zIndex: 1, letterSpacing: -2 }}>⟺</div>
          </div>

          <span className="absolute top-2 left-3 text-xs font-bold px-2 py-0.5 rounded-md"
            style={{ background: "rgba(0,0,0,0.5)", color: "white", backdropFilter: "blur(4px)" }}>Après</span>
          <span className="absolute top-2 right-3 text-xs font-bold px-2 py-0.5 rounded-md"
            style={{ background: "rgba(0,0,0,0.5)", color: "white", backdropFilter: "blur(4px)" }}>Avant</span>
        </div>
      ) : (
        /* ── Mode normal (Après / Avant) ── */
        <div
          className="rounded-2xl"
          style={{
            ...containerBg,
            border: "1px solid var(--surface-border)",
            overflow: "auto",
            maxHeight: 520,
            minHeight: 200,
            display: "flex",
            alignItems: zoom <= 100 ? "center" : "flex-start",
            justifyContent: zoom <= 100 ? "center" : "flex-start",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={viewMode === "before" && originalSrc ? originalSrc : currentSrc}
            alt={viewMode === "before" ? "Image originale" : "Résultat détouré"}
            style={{
              display: "block",
              maxHeight: zoom <= 100 ? `${(zoom / 100) * 480}px` : "none",
              maxWidth: zoom <= 100 ? "100%" : "none",
              width: zoom > 100 ? `${zoom}%` : "auto",
              objectFit: "contain",
              transition: "max-height 0.15s ease, width 0.15s ease",
            }}
          />
        </div>
      )}

      {/* ── Actions principales ── */}
      <div className="flex flex-wrap gap-2.5">
        {/* Télécharger PNG */}
        <button
          onClick={() => exportAs(currentSrc, "png", null, `${baseName}-floobg.png`)}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold"
          style={{
            background: "var(--primary)", color: "#fff",
            boxShadow: "0 0 0 0 var(--primary-glow)",
            transition: "all var(--duration-fast) var(--ease-out)",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.boxShadow = "0 4px 24px var(--primary-glow)")}
          onMouseLeave={(e) => (e.currentTarget.style.boxShadow = "0 0 0 0 var(--primary-glow)")}
        >
          <Download size={15} />
          Télécharger PNG
        </button>

        {/* Copier */}
        <button
          onClick={copy}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium"
          style={{
            background: "var(--surface-raised)",
            border: "1px solid var(--surface-border)",
            color: copied ? "var(--success)" : "var(--text-muted)",
            transition: "all var(--duration-fast) var(--ease-out)",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--hover-border)")}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--surface-border)")}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? "Copié !" : "Copier"}
        </button>

        {/* Retoucher (absent en mode lot) */}
        {onRefine && (
          <button
            onClick={onRefine}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium"
            style={{
              background: "var(--primary-subtle)",
              border: "1px solid var(--primary-glow)",
              color: "var(--primary-light)",
              transition: "all var(--duration-fast) var(--ease-out)",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(124,58,237,0.18)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "var(--primary-subtle)")}
          >
            <Paintbrush size={15} />
            Retoucher
          </button>
        )}
      </div>

      {/* ── Améliorer la résolution (Real-ESRGAN) ── */}
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--surface-border)" }}>
        <div className="flex items-center justify-between px-4 py-2.5" style={{ background: "var(--surface-raised)" }}>
          <span className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text-muted)" }}>
            <Maximize2 size={14} />
            Améliorer la résolution
          </span>
          {upscaleStatus === "done" && (
            <span
              className="text-xs px-2 py-0.5 rounded-full font-semibold"
              style={{ background: "rgba(16,185,129,0.15)", color: "var(--success)" }}
            >
              ×{usedScale} appliqué
            </span>
          )}
        </div>
        <div
          className="p-3 flex flex-col gap-2.5"
          style={{ borderTop: "1px solid var(--surface-border)", background: "var(--surface)" }}
        >
          {upscaleStatus === "idle" || upscaleStatus === "error" ? (
            <>
              <div className="flex gap-2">
                {([2, 4] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => upscale(currentSrc, s)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold flex-1 justify-center"
                    style={{
                      background: "var(--surface-raised)",
                      border: "1px solid var(--btn-border)",
                      color: "var(--text-muted)",
                      cursor: "pointer",
                      transition: "all var(--duration-fast)",
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--primary-light)"; e.currentTarget.style.color = "var(--text)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--btn-border)"; e.currentTarget.style.color = "var(--text-muted)"; }}
                  >
                    <Maximize2 size={12} />
                    Agrandir ×{s}
                  </button>
                ))}
              </div>
              {upscaleStatus === "error" && upscaleError && (
                <p className="text-xs" style={{ color: "var(--error)" }}>Erreur : {upscaleError}</p>
              )}
            </>
          ) : upscaleStatus === "done" ? (
            <div className="flex gap-2">
              <button
                onClick={() => exportAs(currentSrc, "png", null, `${baseName}-x${usedScale}-floobg.png`)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold flex-1 justify-center"
                style={{
                  background: "var(--primary-subtle)",
                  border: "1px solid var(--primary-glow)",
                  color: "var(--primary-light)",
                  cursor: "pointer",
                }}
              >
                <Download size={12} />
                Télécharger ×{usedScale}
              </button>
              <button
                onClick={upscaleReset}
                className="px-3 py-2 rounded-lg text-xs font-medium"
                style={{
                  background: "var(--surface-raised)",
                  border: "1px solid var(--btn-border)",
                  color: "var(--text-subtle)",
                  cursor: "pointer",
                }}
              >
                Réinitialiser
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <div
                className="w-3 h-3 rounded-full border-2 animate-spin-smooth shrink-0"
                style={{ borderColor: "var(--primary-light) transparent transparent" }}
              />
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Real-ESRGAN — agrandissement ×{usedScale} en cours…
              </span>
            </div>
          )}
          <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
            Real-ESRGAN ONNX · Résolution multipliée sans perte de netteté (×2 ou ×4).
          </p>
        </div>
      </div>

      {/* ── Export multi-format ── */}
      <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--surface-border)" }}>
        {/* En-tête statique */}
        <div
          className="flex items-center justify-between px-4 py-2.5"
          style={{ background: "var(--surface-raised)" }}
        >
          <span className="flex items-center gap-2 text-sm font-medium" style={{ color: "var(--text-muted)" }}>
            <Download size={14} />
            Export multi-format
          </span>
        </div>

        {/* Contenu toujours visible */}
        <div
          className="flex flex-col gap-2.5 p-3"
          style={{ borderTop: "1px solid var(--surface-border)", background: "var(--surface)" }}
        >
          {/* Formats individuels */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { label: "PNG — transparent",  format: "png"  as const, bg: null,      ext: "png"  },
              { label: "JPG — fond blanc",    format: "jpg"  as const, bg: "#ffffff", ext: "jpg"  },
              { label: "WebP — transparent",  format: "webp" as const, bg: null,      ext: "webp" },
            ].map((item) => (
              <button
                key={item.label}
                onClick={() => exportAs(currentSrc, item.format, item.bg, `${baseName}-floobg.${item.ext}`)}
                className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium"
                style={{
                  background: "var(--surface-raised)", border: "1px solid var(--btn-border)",
                  color: "var(--text-muted)", cursor: "pointer", transition: "all var(--duration-fast)",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "var(--primary-light)"; e.currentTarget.style.color = "var(--text)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--btn-border)"; e.currentTarget.style.color = "var(--text-muted)"; }}
              >
                <Download size={12} />
                {item.label}
              </button>
            ))}
          </div>

          {/* Séparateur + sélecteur format */}
          <div
            className="flex items-center gap-2 pt-1"
            style={{ borderTop: "1px solid var(--surface-border)" }}
          >
            <span className="text-xs shrink-0" style={{ color: "var(--text-subtle)" }}>Format :</span>
            <div
              className="flex items-center rounded-lg p-0.5"
              style={{ background: "var(--surface-raised)", border: "1px solid var(--btn-border)" }}
            >
              {([
                { id: "separate" as const, label: "Séparés",       icon: null as React.ReactNode },
                { id: "zip"      as const, label: "Archive .zip",  icon: <Archive size={10} /> as React.ReactNode },
              ]).map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setArchiveMode(opt.id)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold"
                  style={{
                    background: archiveMode === opt.id ? "var(--primary)" : "transparent",
                    color: archiveMode === opt.id ? "#fff" : "var(--text-muted)",
                    cursor: "pointer",
                    transition: "all var(--duration-fast) var(--ease-out)",
                  }}
                >
                  {opt.icon}
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Bouton tout exporter */}
          <button
            onClick={archiveMode === "zip" ? exportAllZip : exportAll}
            className="flex items-center justify-center gap-2 w-full py-2 rounded-lg text-xs font-semibold"
            style={{
              background: "var(--primary-subtle)", border: "1px solid var(--primary-glow)",
              color: "var(--primary-light)", cursor: "pointer", transition: "background var(--duration-fast)",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(124,58,237,0.18)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "var(--primary-subtle)")}
          >
            {archiveMode === "zip" ? <Archive size={12} /> : <Download size={12} />}
            Tout exporter
          </button>
        </div>
      </div>

      <p className="text-xs truncate" style={{ color: "var(--text-subtle)" }}>{filename}</p>
    </div>
  );
}
