"use client";

import { useState, useEffect } from "react";
import { Archive, ChevronLeft, ChevronRight, ArrowLeft, RotateCcw, Download } from "lucide-react";
import { ResultViewer } from "./ResultViewer";

export interface BatchResult {
  outFilename: string;
  resultB64: string;
  originalFile: File;
}

interface Props {
  results: BatchResult[];
  errorCount: number;
  onReset: () => void;
}

/* ─── ZIP helpers (pur TS, sans dépendance) ──────────────── */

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

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* Utilise un Blob URL plutôt qu'une data URI (évite l'erreur réseau Chrome) */
function downloadResult(b64: string, name: string) {
  const bytes = b64ToBytes(b64);
  const blob = new Blob([bytes], { type: "image/png" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const CHECKER: React.CSSProperties = {
  backgroundColor: "var(--checker-b)",
  backgroundImage: "repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%)",
  backgroundSize: "10px 10px",
};

/* ─── Component ───────────────────────────────────────────── */

export function BatchResultViewer({ results, errorCount, onReset }: Props) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [originalSrc, setOriginalSrc]     = useState<string | undefined>(undefined);
  const [zipping, setZipping]             = useState(false);

  /* Crée/révoque l'object URL de l'image originale à chaque sélection */
  useEffect(() => {
    if (selectedIndex === null) { setOriginalSrc(undefined); return; }
    const url = URL.createObjectURL(results[selectedIndex].originalFile);
    setOriginalSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedIndex, results]);

  const handleDownloadAll = async () => {
    if (zipping) return;
    setZipping(true);
    try {
      const files = results.map(r => ({ name: r.outFilename, data: b64ToBytes(r.resultB64) }));
      const zip = await makeZip(files);
      const url = URL.createObjectURL(zip);
      const a = document.createElement("a");
      a.href = url;
      a.download = "floobg-lot.zip";
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setZipping(false);
    }
  };

  /* ── Vue détail (ResultViewer complet) ── */
  if (selectedIndex !== null) {
    const r = results[selectedIndex];
    const isFirst = selectedIndex === 0;
    const isLast  = selectedIndex === results.length - 1;

    return (
      <div className="flex flex-col gap-4">

        {/* Barre de navigation */}
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => setSelectedIndex(null)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold"
            style={{
              background: "var(--surface-raised)",
              border: "1px solid var(--btn-border)",
              color: "var(--text-muted)",
              cursor: "pointer",
              transition: "all var(--duration-fast)",
            }}
            onMouseEnter={(e) => { e.currentTarget.style.color = "var(--text)"; e.currentTarget.style.borderColor = "var(--hover-border)"; }}
            onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-muted)"; e.currentTarget.style.borderColor = "var(--btn-border)"; }}
          >
            <ArrowLeft size={13} />
            Retour au lot
          </button>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setSelectedIndex(selectedIndex - 1)}
              disabled={isFirst}
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{
                background: "var(--surface-raised)",
                border: "1px solid var(--btn-border)",
                color: isFirst ? "var(--text-subtle)" : "var(--text-muted)",
                cursor: isFirst ? "not-allowed" : "pointer",
              }}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="text-xs tabular-nums px-2" style={{ color: "var(--text-subtle)" }}>
              {selectedIndex + 1} / {results.length}
            </span>
            <button
              onClick={() => setSelectedIndex(selectedIndex + 1)}
              disabled={isLast}
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{
                background: "var(--surface-raised)",
                border: "1px solid var(--btn-border)",
                color: isLast ? "var(--text-subtle)" : "var(--text-muted)",
                cursor: isLast ? "not-allowed" : "pointer",
              }}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

        {/* ResultViewer complet (sans bouton Retoucher) */}
        <ResultViewer
          imageb64={r.resultB64}
          filename={r.outFilename}
          originalSrc={originalSrc}
        />
      </div>
    );
  }

  /* ── Vue galerie ── */
  return (
    <div className="flex flex-col gap-5">

      {/* Header : stats + Tout télécharger ZIP */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold" style={{ color: "var(--text)" }}>
            {results.length} image{results.length > 1 ? "s" : ""} traitée{results.length > 1 ? "s" : ""}
          </span>
          {errorCount > 0 && (
            <span
              className="text-xs px-1.5 py-0.5 rounded-md font-medium"
              style={{ background: "var(--error-subtle)", color: "var(--error)" }}
            >
              {errorCount} erreur{errorCount > 1 ? "s" : ""}
            </span>
          )}
        </div>

        <button
          onClick={handleDownloadAll}
          disabled={zipping}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold"
          style={{
            background: zipping ? "var(--surface-raised)" : "linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%)",
            color: zipping ? "var(--text-subtle)" : "#fff",
            boxShadow: zipping ? "none" : "0 4px 20px var(--primary-glow)",
            cursor: zipping ? "not-allowed" : "pointer",
            transition: "all var(--duration) var(--ease-out)",
          }}
        >
          <Archive size={14} />
          {zipping ? "Compression…" : "Tout télécharger (.zip)"}
        </button>
      </div>

      {/* Grille galerie — cliquable pour ouvrir le détail */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {results.map((r, i) => (
          <button
            key={r.outFilename}
            onClick={() => setSelectedIndex(i)}
            className="rounded-xl overflow-hidden flex flex-col text-left"
            style={{
              border: "1px solid var(--surface-border)",
              cursor: "pointer",
              transition: "border-color var(--duration-fast), box-shadow var(--duration-fast)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "var(--primary-light)";
              e.currentTarget.style.boxShadow = "0 0 0 2px var(--primary-glow)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--surface-border)";
              e.currentTarget.style.boxShadow = "none";
            }}
          >
            {/* Zone image avec damier */}
            <div style={{ ...CHECKER, aspectRatio: "1 / 1" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`data:image/png;base64,${r.resultB64}`}
                alt={r.outFilename}
                style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
              />
            </div>

            {/* Pied de carte */}
            <div
              className="flex items-center gap-1.5 px-2 py-1.5"
              style={{
                background: "var(--surface-raised)",
                borderTop: "1px solid var(--surface-border)",
              }}
            >
              <span
                className="flex-1 text-xs truncate"
                style={{ color: "var(--text-subtle)" }}
                title={r.outFilename}
              >
                {r.outFilename}
              </span>
              <span
                role="button"
                onClick={(e) => { e.stopPropagation(); downloadResult(r.resultB64, r.outFilename); }}
                title="Télécharger ce fichier"
                className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                style={{
                  background: "var(--primary-subtle)",
                  color: "var(--primary-light)",
                  cursor: "pointer",
                  transition: "background var(--duration-fast)",
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = "var(--primary-glow)")}
                onMouseLeave={(e) => (e.currentTarget.style.background = "var(--primary-subtle)")}
              >
                <Download size={11} />
              </span>
            </div>
          </button>
        ))}
      </div>

      {/* Nouveau lot */}
      <button
        onClick={onReset}
        className="flex items-center justify-center gap-2 w-full py-3 rounded-2xl text-sm font-medium"
        style={{
          background: "var(--surface-raised)",
          border: "1px solid var(--surface-border)",
          color: "var(--text-muted)",
          cursor: "pointer",
          transition: "all var(--duration) var(--ease-out)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = "var(--text)";
          e.currentTarget.style.borderColor = "var(--hover-border)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = "var(--text-muted)";
          e.currentTarget.style.borderColor = "var(--surface-border)";
        }}
      >
        <RotateCcw size={14} />
        Nouveau lot
      </button>
    </div>
  );
}
