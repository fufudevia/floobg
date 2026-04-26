"use client";

import { JobStatus } from "@/hooks/useProcessJob";
import { AlertCircle, CheckCircle2 } from "lucide-react";

const STEPS: { status: JobStatus; label: string }[] = [
  { status: "queued", label: "En file d'attente" },
  { status: "processing", label: "Traitement IA en cours" },
  { status: "done", label: "Terminé" },
];

interface Props {
  status: JobStatus;
  error: string | null;
}

export function ProcessingStatus({ status, error }: Props) {
  if (status === "idle") return null;

  if (status === "error") {
    return (
      <div className="flex items-start gap-3 px-4 py-3.5 rounded-2xl text-sm animate-fade-in"
        style={{ background: "var(--error-subtle)", border: "1px solid rgba(239,68,68,0.25)" }}>
        <AlertCircle size={16} style={{ color: "var(--error)", marginTop: 1 }} className="shrink-0" />
        <div>
          <p className="font-semibold" style={{ color: "var(--error)" }}>Erreur de traitement</p>
          {error && <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>{error}</p>}
        </div>
      </div>
    );
  }

  if (status === "done") {
    return (
      <div className="flex items-center gap-3 px-4 py-3.5 rounded-2xl text-sm animate-fade-in"
        style={{ background: "var(--success-subtle)", border: "1px solid rgba(16,185,129,0.25)" }}>
        <CheckCircle2 size={16} style={{ color: "var(--success)" }} />
        <p className="font-semibold" style={{ color: "var(--success)" }}>Traitement terminé avec succès !</p>
      </div>
    );
  }

  // queued / processing
  const currentStep = STEPS.findIndex((s) => s.status === status);
  const activeLabel = STEPS[currentStep]?.label ?? "En cours…";

  return (
    <div className="flex flex-col gap-3 px-5 py-4 rounded-2xl animate-fade-in"
      style={{ background: "var(--surface)", border: "1px solid var(--surface-border)" }}>
      {/* Steps */}
      <div className="flex items-center gap-2">
        {STEPS.filter(s => s.status !== "done").map((step, i) => {
          const isCurrent = step.status === status;
          const isPast = currentStep > i;
          return (
            <div key={step.status} className="flex items-center gap-2 flex-1">
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="w-2 h-2 rounded-full transition-all"
                  style={{
                    background: isCurrent ? "var(--primary-light)" : isPast ? "var(--success)" : "var(--surface-border)",
                    boxShadow: isCurrent ? "0 0 0 4px var(--primary-glow)" : "none",
                    transition: "all var(--duration)",
                  }}
                />
              </div>
              {i < 1 && <div className="flex-1 h-px" style={{ background: "var(--surface-border)" }} />}
            </div>
          );
        })}
      </div>

      {/* Label + spinner */}
      <div className="flex items-center gap-3">
        <div className="w-4 h-4 rounded-full border-2 border-t-transparent animate-spin-smooth shrink-0"
          style={{ borderColor: `var(--primary-light) var(--primary-glow) var(--primary-glow)` }} />
        <p className="text-sm font-medium" style={{ color: "var(--text)" }}>{activeLabel}…</p>
      </div>

      <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
        Premier lancement : le modèle IA se télécharge (~170 Mo). Les traitements suivants sont plus rapides.
      </p>
    </div>
  );
}
