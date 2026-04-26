"use client";

import { useCallback, useState } from "react";
import { UploadCloud, ImageIcon, X, CheckCircle2 } from "lucide-react";
import clsx from "clsx";

interface Props {
  onFile: (file: File) => void;
  disabled?: boolean;
}

const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/tiff"];
const ALLOWED_LABELS = "PNG · JPG · WEBP · GIF · BMP · TIFF";
const MAX_MB = 50;

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export function ImageUploader({ onFile, disabled }: Props) {
  const [dragOver, setDragOver] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [fileInfo, setFileInfo] = useState<{ name: string; size: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = useCallback((file: File) => {
    setError(null);
    if (!ALLOWED.includes(file.type)) {
      setError("Format non supporté. Utilise PNG, JPG, WEBP, GIF, BMP ou TIFF.");
      return;
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      setError(`Fichier trop lourd. Maximum ${MAX_MB} Mo.`);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    setFileInfo({ name: file.name, size: formatSize(file.size) });
    onFile(file);
  }, [onFile]);

  const clear = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPreview(null);
    setFileInfo(null);
    setError(null);
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (disabled) return;
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile, disabled]);

  return (
    <div className="flex flex-col gap-2">
      <div
        onDrop={onDrop}
        onDragOver={(e) => { e.preventDefault(); if (!disabled) setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onClick={() => !disabled && !preview && document.getElementById("file-input")?.click()}
        className={clsx(
          "relative rounded-2xl border-2 border-dashed transition-all select-none",
          "flex flex-col items-center justify-center text-center",
          preview ? "p-4 min-h-[200px] cursor-default" : "p-10 min-h-[220px] cursor-pointer",
          dragOver
            ? "border-[var(--primary)] bg-[var(--primary-subtle)] scale-[1.01]"
            : preview
              ? "border-[var(--surface-border)] bg-[var(--surface)]"
              : "border-[var(--surface-border)] bg-[var(--surface)] hover:border-[var(--primary)]/50 hover:bg-[var(--surface-raised)]",
          disabled && "opacity-50 cursor-not-allowed pointer-events-none"
        )}
        style={{ transition: "all var(--duration) var(--ease-out)" }}
      >
        <input
          id="file-input"
          type="file"
          accept={ALLOWED.join(",")}
          className="hidden"
          disabled={disabled}
          onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
        />

        {preview && fileInfo ? (
          <div className="flex flex-col items-center gap-3 w-full">
            {/* Image preview */}
            <div
              className="rounded-xl overflow-hidden max-h-40"
              style={{ backgroundImage: "repeating-conic-gradient(#333 0% 25%, #1a1a1a 0% 50%) 0 0 / 12px 12px" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="preview" className="max-h-40 max-w-full object-contain" />
            </div>

            {/* File info */}
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} className="text-[var(--success)] shrink-0" />
              <span className="text-sm font-medium text-[var(--text)] truncate max-w-[260px]">{fileInfo.name}</span>
              <span className="text-sm text-[var(--text-muted)] shrink-0">{fileInfo.size}</span>
            </div>

            {/* Change button */}
            <button
              onClick={() => document.getElementById("file-input")?.click()}
              className="text-xs text-[var(--text-subtle)] hover:text-[var(--primary-light)] transition-colors underline underline-offset-2"
            >
              Changer d&apos;image
            </button>

            {/* Clear */}
            <button
              onClick={clear}
              aria-label="Supprimer l'image"
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-[var(--surface-raised)] hover:bg-[var(--error-subtle)] text-[var(--text-muted)] hover:text-[var(--error)] flex items-center justify-center transition-all"
            >
              <X size={13} />
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-4">
            {/* Icon */}
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center"
              style={{ background: "var(--primary-subtle)", border: "1px solid var(--primary-glow)" }}
            >
              <UploadCloud size={28} style={{ color: "var(--primary-light)" }} />
            </div>

            {/* Text */}
            <div>
              <p className="text-base font-semibold text-[var(--text)] mb-1">
                {dragOver ? "Dépose l'image ici" : "Glisse ton image ici"}
              </p>
              <p className="text-sm text-[var(--text-muted)]">
                ou{" "}
                <span className="text-[var(--primary-light)] font-medium cursor-pointer hover:underline">
                  clique pour parcourir
                </span>
              </p>
            </div>

            {/* Formats */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full" style={{ background: "var(--surface-raised)", border: "1px solid var(--surface-border)" }}>
              <ImageIcon size={12} style={{ color: "var(--text-subtle)" }} />
              <span className="text-xs" style={{ color: "var(--text-subtle)" }}>
                {ALLOWED_LABELS} · max {MAX_MB} Mo
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm animate-fade-in"
          style={{ background: "var(--error-subtle)", border: "1px solid rgba(239,68,68,0.2)", color: "var(--error)" }}>
          <X size={14} className="shrink-0" />
          {error}
        </div>
      )}
    </div>
  );
}
