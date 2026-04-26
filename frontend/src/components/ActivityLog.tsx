"use client";

import { X, Trash2, History, Scissors, Paintbrush, Layers } from "lucide-react";
import { ActivityEntry } from "@/hooks/useActivityHistory";

interface Props {
  entries: ActivityEntry[];
  onClose: () => void;
  onClear: () => void;
  onRemove: (id: string) => void;
}

const MODEL_LABELS: Record<string, string> = {
  "isnet-general-use": "IS-Net",
  "birefnet-general":  "BiRefNet",
};

function formatDate(ts: number): string {
  const d = new Date(ts);
  const today = new Date();
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === today.toDateString()) return `Aujourd'hui · ${time}`;
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return `Hier · ${time}`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + ` · ${time}`;
}

function fmtDims(w?: number, h?: number): string | null {
  if (!w || !h) return null;
  const fmt = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1).replace(".0", "")}k` : String(n);
  return `${fmt(w)} × ${fmt(h)}`;
}

export function ActivityLog({ entries, onClose, onClear, onRemove }: Props) {
  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ background: "rgba(0,0,0,0.45)", backdropFilter: "blur(4px)" }}
        onClick={onClose}
      />

      {/* Drawer */}
      <div
        className="fixed top-0 right-0 bottom-0 z-50 flex flex-col"
        style={{
          width: "min(420px, 100vw)",
          background: "var(--surface)",
          borderLeft: "1px solid var(--surface-border)",
          boxShadow: "-16px 0 48px rgba(0,0,0,0.3)",
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 shrink-0"
          style={{ borderBottom: "1px solid var(--surface-border)", background: "var(--surface-raised)" }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center"
              style={{ background: "var(--primary-subtle)", border: "1px solid var(--primary-glow)" }}
            >
              <History size={14} style={{ color: "var(--primary-light)" }} />
            </div>
            <div>
              <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>
                Historique d'activité
              </p>
              <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
                {entries.length === 0
                  ? "Aucune entrée"
                  : `${entries.length} traitement${entries.length > 1 ? "s" : ""}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {entries.length > 0 && (
              <button
                onClick={onClear}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium"
                style={{
                  background: "transparent",
                  border: "1px solid var(--btn-border)",
                  color: "var(--text-subtle)",
                  cursor: "pointer",
                  transition: "all var(--duration-fast)",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = "var(--error)";
                  e.currentTarget.style.borderColor = "var(--error)";
                  e.currentTarget.style.background = "rgba(239,68,68,0.08)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = "var(--text-subtle)";
                  e.currentTarget.style.borderColor = "var(--btn-border)";
                  e.currentTarget.style.background = "transparent";
                }}
              >
                <Trash2 size={11} />
                Effacer tout
              </button>
            )}
            <button
              onClick={onClose}
              className="w-7 h-7 rounded-lg flex items-center justify-center"
              style={{
                background: "transparent",
                border: "1px solid var(--btn-border)",
                color: "var(--text-muted)",
                cursor: "pointer",
                transition: "all var(--duration-fast)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = "var(--hover-border)";
                e.currentTarget.style.color = "var(--text)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = "var(--btn-border)";
                e.currentTarget.style.color = "var(--text-muted)";
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* List */}
        <div className="flex-1 overflow-y-auto">
          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 px-6 text-center">
              <div
                className="w-16 h-16 rounded-2xl flex items-center justify-center"
                style={{ background: "var(--surface-raised)", border: "1px solid var(--surface-border)" }}
              >
                <History size={24} style={{ color: "var(--text-subtle)" }} />
              </div>
              <div>
                <p className="text-sm font-semibold" style={{ color: "var(--text-muted)" }}>
                  Aucun traitement
                </p>
                <p className="text-xs mt-1.5 leading-relaxed" style={{ color: "var(--text-subtle)" }}>
                  Vos détourages et retouches<br />apparaîtront ici automatiquement.
                </p>
              </div>
            </div>
          ) : (
            entries.map((entry, idx) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                onRemove={onRemove}
                hasBorderTop={idx > 0}
              />
            ))
          )}
        </div>
      </div>
    </>
  );
}

function EntryRow({
  entry,
  onRemove,
  hasBorderTop,
}: {
  entry: ActivityEntry;
  onRemove: (id: string) => void;
  hasBorderTop: boolean;
}) {
  const isRefine = entry.operation === "refine";
  const isBatch = entry.operation === "batch";
  const modelLabel = entry.model ? MODEL_LABELS[entry.model] ?? entry.model : null;
  const dims = fmtDims(entry.width, entry.height);

  const opIcon = isBatch ? <Layers size={8} /> : isRefine ? <Paintbrush size={8} /> : <Scissors size={8} />;
  const opLabel = isBatch
    ? `Lot · ${entry.batchCount ?? 0} image${(entry.batchCount ?? 0) > 1 ? "s" : ""}`
    : isRefine
    ? "Retouche"
    : "Détourage";
  const opBg = isBatch
    ? "rgba(99,102,241,0.14)"
    : isRefine
    ? "rgba(245,158,11,0.12)"
    : "var(--primary-subtle)";
  const opColor = isBatch
    ? "var(--secondary)"
    : isRefine
    ? "var(--warning)"
    : "var(--primary-light)";

  return (
    <div
      className="flex items-start gap-3 px-4 py-3.5"
      style={{
        borderTop: hasBorderTop ? "1px solid var(--surface-border)" : "none",
        transition: "background var(--duration-fast)",
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLDivElement).style.background = "var(--surface-raised)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLDivElement).style.background = "transparent";
      }}
    >
      {/* Thumbnail damier neutre */}
      <div
        className="shrink-0 rounded-xl overflow-hidden"
        style={{
          width: 58,
          height: 58,
          backgroundColor: "var(--checker-b)",
          backgroundImage:
            "repeating-conic-gradient(var(--checker-a) 0% 25%, var(--checker-b) 0% 50%)",
          backgroundSize: "8px 8px",
          border: "1px solid var(--surface-border)",
        }}
      >
        {entry.thumbnail && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={entry.thumbnail}
            alt={entry.filename}
            style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
          />
        )}
      </div>

      {/* Infos */}
      <div className="flex-1 min-w-0 flex flex-col gap-1">

        {/* Nom de fichier */}
        <p
          className="text-xs font-semibold truncate leading-tight"
          style={{ color: "var(--text)" }}
          title={entry.filename}
        >
          {entry.filename}
        </p>

        {/* Badges : opération + modèle */}
        <div className="flex items-center gap-1 flex-wrap">
          <span
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-medium"
            style={{
              fontSize: "0.62rem",
              background: opBg,
              color: opColor,
            }}
          >
            {opIcon}
            {opLabel}
          </span>

          {modelLabel && (
            <span
              className="inline-flex items-center px-1.5 py-0.5 rounded-md font-medium"
              style={{
                fontSize: "0.62rem",
                background: "rgba(99,102,241,0.12)",
                color: "var(--secondary)",
              }}
            >
              {modelLabel}
            </span>
          )}

          {isBatch && entry.batchErrors && (
            <span
              className="inline-flex items-center px-1.5 py-0.5 rounded-md font-medium"
              style={{
                fontSize: "0.62rem",
                background: "rgba(239,68,68,0.12)",
                color: "var(--error)",
              }}
            >
              {entry.batchErrors} échec{entry.batchErrors > 1 ? "s" : ""}
            </span>
          )}
        </div>

        {/* Settings chips (paramètres actifs) */}
        {entry.settings && entry.settings.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap">
            {entry.settings.map((s) => (
              <span
                key={s}
                className="inline-flex items-center px-1.5 py-0.5 rounded-md"
                style={{
                  fontSize: "0.60rem",
                  background: "var(--surface-raised)",
                  border: "1px solid var(--surface-border)",
                  color: "var(--text-subtle)",
                }}
              >
                {s}
              </span>
            ))}
          </div>
        )}

        {/* Date + dimensions */}
        <div className="flex items-center justify-between gap-2">
          <span style={{ fontSize: "0.62rem", color: "var(--text-subtle)" }}>
            {formatDate(entry.timestamp)}
          </span>
          {dims && (
            <span
              className="font-mono shrink-0"
              style={{ fontSize: "0.60rem", color: "var(--text-subtle)" }}
            >
              {dims}
            </span>
          )}
        </div>
      </div>

      {/* Supprimer */}
      <button
        onClick={() => onRemove(entry.id)}
        className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 mt-0.5"
        style={{
          background: "transparent",
          border: "1px solid transparent",
          color: "var(--text-subtle)",
          cursor: "pointer",
          transition: "all var(--duration-fast)",
          opacity: 0,
        }}
        onFocus={(e) => { e.currentTarget.style.opacity = "1"; }}
        onBlur={(e) => { e.currentTarget.style.opacity = "0"; }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = "1";
          e.currentTarget.style.color = "var(--error)";
          e.currentTarget.style.borderColor = "var(--error)";
          e.currentTarget.style.background = "rgba(239,68,68,0.1)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = "0";
          e.currentTarget.style.color = "var(--text-subtle)";
          e.currentTarget.style.borderColor = "transparent";
          e.currentTarget.style.background = "transparent";
        }}
        title="Supprimer cette entrée"
      >
        <X size={11} />
      </button>
    </div>
  );
}
