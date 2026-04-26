"use client";

import { useState, useEffect } from "react";
import { ImageUploader } from "@/components/ImageUploader";
import { ProcessingPanel, ProcessingParams, DEFAULT_PARAMS } from "@/components/ProcessingPanel";
import { ResultViewer } from "@/components/ResultViewer";
import { RefineCanvas } from "@/components/RefineCanvas";
import { GpuStatusBadge } from "@/components/GpuStatusBadge";
import { ProcessingStatus } from "@/components/ProcessingStatus";
import { useProcessJob } from "@/hooks/useProcessJob";
import { useRefineJob } from "@/hooks/useRefineJob";
import { Sparkles, ArrowRight, RotateCcw, Sun, Moon, Layers, Image, Code2, History, Loader2 } from "lucide-react";
import Link from "next/link";
import { BatchProcessor } from "@/components/BatchProcessor";
import { BatchResultViewer, BatchResult } from "@/components/BatchResultViewer";
import { ActivityLog } from "@/components/ActivityLog";
import { useActivityHistory } from "@/hooks/useActivityHistory";

/* ─── Step indicator ─────────────────────────────────────── */

const STEPS = ["Importer", "Configurer", "Télécharger"];

function StepBar({ current }: { current: 0 | 1 | 2 }) {
  return (
    <div className="flex items-center justify-center gap-0 mb-8">
      {STEPS.map((label, i) => {
        const isDone = i < current;
        const isActive = i === current;
        return (
          <div key={label} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5">
              <div
                className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold"
                style={{
                  background: isDone ? "var(--success)" : isActive ? "var(--primary)" : "var(--surface-raised)",
                  color: isDone || isActive ? "#fff" : "var(--text-subtle)",
                  boxShadow: isActive ? "0 0 0 4px var(--primary-glow)" : "none",
                  border: isActive ? "2px solid var(--primary-light)" : "2px solid transparent",
                  transition: "all var(--duration) var(--ease-out)",
                }}
              >
                {isDone ? "✓" : i + 1}
              </div>
              <span
                className="text-xs font-medium hidden sm:block"
                style={{
                  color: isActive ? "var(--text)" : isDone ? "var(--success)" : "var(--text-subtle)",
                  transition: "color var(--duration)",
                }}
              >
                {label}
              </span>
            </div>
            {i < STEPS.length - 1 && (
              <div
                className="w-10 sm:w-16 h-px mb-4 mx-1"
                style={{
                  background: isDone ? "var(--success)" : "var(--surface-border)",
                  transition: "background var(--duration)",
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ─── Card wrapper ───────────────────────────────────────── */

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-2xl p-5 sm:p-6 ${className}`}
      style={{ background: "var(--surface)", border: "1px solid var(--surface-border)" }}
    >
      {children}
    </div>
  );
}

function CardLabel({ step, label, children }: { step: number; label: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between mb-5">
      <div className="flex items-center gap-2.5">
        <div
          className="w-6 h-6 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
          style={{ background: "var(--primary-subtle)", color: "var(--primary-light)" }}
        >
          {step}
        </div>
        <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>{label}</p>
      </div>
      {children}
    </div>
  );
}

/* ─── Page ───────────────────────────────────────────────── */

export default function Home() {
  const [file, setFile]               = useState<File | null>(null);
  const [batchMode, setBatchMode]     = useState(false);
  const [params, setParams]           = useState<ProcessingParams>(DEFAULT_PARAMS);
  const [refineMode, setRefineMode]   = useState(false);
  const [theme, setTheme]             = useState<"dark" | "light">("dark");
  const [originalSrc, setOriginalSrc] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const [batchRunTrigger, setBatchRunTrigger]     = useState(0);
  const [batchStopSignal, setBatchStopSignal]     = useState(false);
  const [batchResetTrigger, setBatchResetTrigger] = useState(0);
  const [batchRunning, setBatchRunning]           = useState(false);
  const [batchPendingCount, setBatchPendingCount] = useState(0);
  const [batchResults, setBatchResults]           = useState<BatchResult[] | null>(null);
  const [batchErrorCount, setBatchErrorCount]     = useState(0);

  const { entries, addEntry, addBatchEntry, clearHistory, removeEntry } = useActivityHistory();

  const { status, result, filename, error, process, reset } = useProcessJob();
  const { status: refineStatus, result: refineResult, error: refineError, refine, reset: refineReset } = useRefineJob();

  const isWorking = status === "queued" || status === "processing";
  const isDone = status === "done";
  const displayResult = refineResult ?? result;
  const isBatchDone = batchMode && batchResults !== null;
  const currentStep: 0 | 1 | 2 =
    (isDone && !batchMode) || isBatchDone ? 2
    : (!batchMode && !!file) || (batchMode && (batchRunning || batchPendingCount > 0)) ? 1
    : 0;

  /* Theme persistence */
  useEffect(() => {
    const saved = localStorage.getItem("floobg-theme") as "dark" | "light" | null;
    const initial = saved ?? "dark";
    setTheme(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem("floobg-theme", next);
    document.documentElement.setAttribute("data-theme", next);
  };

  /* Historique — enregistrer quand un traitement/retouche se termine */
  useEffect(() => {
    if (status === "done" && result && filename) {
      const settings = [
        params.supersampling   && "Suréchantillonnage",
        params.do_defringe     && "Correction frange",
        params.black_mode !== "off" && "Zones sombres",
        params.outline_enabled && "Bordure",
      ].filter(Boolean) as string[];
      addEntry(filename, result, "remove_bg", params.model, settings);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  useEffect(() => {
    if (refineStatus === "done" && refineResult && filename) {
      addEntry(filename, refineResult, "refine");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refineStatus]);

  /* Original image URL for Avant/Après */
  useEffect(() => {
    if (!file) { setOriginalSrc(null); return; }
    const url = URL.createObjectURL(file);
    setOriginalSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const handleProcess = () => {
    if (!file) return;
    refineReset();
    process(file, params as unknown as Record<string, string | number | boolean>);
  };

  const handleNewImage = () => {
    setFile(null);
    setRefineMode(false);
    reset();
    refineReset();
  };

  const handleBatchReset = () => {
    setBatchResults(null);
    setBatchErrorCount(0);
    setBatchRunning(false);
    setBatchPendingCount(0);
    setBatchStopSignal(false);
    setBatchResetTrigger(t => t + 1);
  };

  const handleRefineApply = (mask: Blob, refineParams: { black_threshold: number; canny_strength: number }) => {
    if (!file || !displayResult) return;
    refine(file, displayResult, mask, refineParams);
    setRefineMode(false);
  };

  return (
    <div className="min-h-dvh flex flex-col" style={{ background: "var(--bg)", color: "var(--text)" }}>

      {/* ── Header ── */}
      <header
        className="sticky top-0 z-40 grid grid-cols-3 items-center px-5 sm:px-8 py-3"
        style={{
          background: "var(--header-bg)",
          backdropFilter: "blur(20px)",
          borderBottom: "1px solid var(--surface-border)",
        }}
      >
        {/* Gauche — Indicateur GPU/CPU */}
        <div className="flex justify-start">
          <GpuStatusBadge />
        </div>

        {/* Centre — Logo + nom */}
        <div className="flex items-center justify-center gap-2.5">
          <div
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: "linear-gradient(135deg, var(--primary) 0%, #a855f7 100%)" }}
          >
            <Sparkles size={20} color="#fff" />
          </div>
          <span className="font-bold text-xl sm:text-2xl tracking-tight" style={{ color: "var(--text)" }}>
            FlooBG
          </span>
        </div>

        {/* Droite — Historique + thème */}
        <div className="flex items-center justify-end gap-2.5">
          <button
            onClick={() => setShowHistory(true)}
            className="w-9 h-9 rounded-xl flex items-center justify-center relative"
            title="Historique d'activité"
            style={{
              background: "var(--surface-raised)",
              border: "1px solid var(--surface-border)",
              color: "var(--text-muted)",
              transition: "all var(--duration-fast) var(--ease-out)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "var(--primary-light)";
              e.currentTarget.style.color = "var(--primary-light)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--surface-border)";
              e.currentTarget.style.color = "var(--text-muted)";
            }}
          >
            <History size={15} />
            {entries.length > 0 && (
              <span
                className="absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-xs font-bold"
                style={{ background: "var(--primary)", color: "#fff", fontSize: 9 }}
              >
                {entries.length > 9 ? "9+" : entries.length}
              </span>
            )}
          </button>

          <button
            onClick={toggleTheme}
            className="w-9 h-9 rounded-xl flex items-center justify-center"
            title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
            style={{
              background: "var(--surface-raised)",
              border: "1px solid var(--surface-border)",
              color: "var(--text-muted)",
              transition: "all var(--duration-fast) var(--ease-out)",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "var(--primary-light)";
              e.currentTarget.style.color = "var(--primary-light)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "var(--surface-border)";
              e.currentTarget.style.color = "var(--text-muted)";
            }}
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      {/* ── Main ── */}
      <main className="flex-1 max-w-3xl mx-auto w-full px-4 sm:px-6 py-10 sm:py-14">

        {/* Hero */}
        <div className="text-center mb-10">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight mb-3">
            <span style={{
              background: "linear-gradient(135deg, var(--primary-light) 0%, #c084fc 55%, #f472b6 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
              backgroundClip: "text",
            }}>
              Détourage IA ultra-précis
            </span>
          </h1>
          <p className="text-sm sm:text-base max-w-md mx-auto leading-relaxed" style={{ color: "var(--text-muted)" }}>
            Détourez vos images au pixel près en quelques secondes. Qualité studio, contrôle total.
          </p>
        </div>

        <StepBar current={currentStep} />

        {/* ── État résultat ── */}
        {isBatchDone && batchResults ? (
          <div className="flex flex-col gap-4 animate-fade-in">
            <Card>
              <CardLabel step={3} label="Résultats du lot" />
              <BatchResultViewer
                results={batchResults}
                errorCount={batchErrorCount}
                onReset={handleBatchReset}
              />
            </Card>
          </div>

        ) : isDone && displayResult && filename ? (
          <div className="flex flex-col gap-4 animate-fade-in">
            <Card>
              <CardLabel step={3} label="Résultat" />
              {refineMode ? (
                <RefineCanvas
                  imageb64={displayResult}
                  status={refineStatus}
                  onApply={handleRefineApply}
                  onCancel={() => setRefineMode(false)}
                />
              ) : (
                <ResultViewer
                  imageb64={displayResult}
                  filename={filename}
                  originalSrc={originalSrc ?? undefined}
                  onRefine={() => setRefineMode(true)}
                />
              )}
            </Card>

            {refineStatus !== "idle" && (
              <ProcessingStatus status={refineStatus} error={refineError} />
            )}

            <button
              onClick={handleNewImage}
              className="flex items-center justify-center gap-2 w-full py-3 rounded-2xl text-sm font-medium"
              style={{
                background: "var(--surface-raised)",
                border: "1px solid var(--surface-border)",
                color: "var(--text-muted)",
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
              Traiter une nouvelle image
            </button>
          </div>

        ) : (
          /* ── Flow upload + config ── */
          <div className="flex flex-col gap-4">
            <Card>
              <CardLabel step={1} label={batchMode ? "Traitement par lot" : "Importer une image"}>
                {/* Toggle image unique / lot */}
                <div
                  className="flex items-center rounded-xl p-0.5 text-xs font-semibold"
                  style={{ background: "var(--surface-raised)", border: "1px solid var(--btn-border)" }}
                >
                  {[
                    { mode: false, icon: <Image size={12} />, label: "Image" },
                    { mode: true,  icon: <Layers size={12} />, label: "Lot" },
                  ].map(({ mode, icon, label }) => (
                    <button
                      key={String(mode)}
                      onClick={() => setBatchMode(mode)}
                      disabled={isWorking}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg"
                      style={{
                        background: batchMode === mode ? "var(--primary)" : "transparent",
                        color: batchMode === mode ? "#fff" : "var(--text-muted)",
                        cursor: isWorking ? "not-allowed" : "pointer",
                        transition: "all var(--duration-fast) var(--ease-out)",
                      }}
                    >
                      {icon}{label}
                    </button>
                  ))}
                </div>
              </CardLabel>

              {batchMode ? (
                <BatchProcessor
                  params={params}
                  runTrigger={batchRunTrigger}
                  stopSignal={batchStopSignal}
                  resetTrigger={batchResetTrigger}
                  onRunningChange={(r, p) => { setBatchRunning(r); setBatchPendingCount(p); if (!r) setBatchStopSignal(false); }}
                  onBatchDone={(results, errCount) => {
                    setBatchResults(results);
                    setBatchErrorCount(errCount);
                    if (results.length > 0) {
                      const settings = [
                        params.supersampling   && "Suréchantillonnage",
                        params.do_defringe     && "Correction frange",
                        params.black_mode !== "off" && "Zones sombres",
                        params.outline_enabled && "Bordure",
                      ].filter(Boolean) as string[];
                      addBatchEntry(results[0].resultB64, results.length, errCount, params.model, settings);
                    }
                  }}
                />
              ) : (
                <ImageUploader onFile={setFile} disabled={isWorking} />
              )}
            </Card>

            <Card>
              <CardLabel step={2} label="Configurer le traitement" />
              <ProcessingPanel params={params} onChange={setParams} disabled={isWorking} imageFile={file} />

              {status !== "idle" && (
                <div className="mt-5">
                  <ProcessingStatus status={status} error={error} />
                </div>
              )}

              {batchMode ? (
                <button
                  onClick={() => {
                    if (batchRunning) {
                      console.log("[Page] → stop signal envoyé");
                      setBatchStopSignal(true);
                    } else {
                      console.log("[Page] → run trigger incrémenté, batchPendingCount:", batchPendingCount);
                      setBatchStopSignal(false);
                      setBatchRunning(true); // optimistic — évite le délai de propagation child→parent
                      setBatchRunTrigger(t => t + 1);
                    }
                  }}
                  disabled={batchPendingCount === 0 && !batchRunning}
                  className="flex items-center justify-center gap-2.5 w-full mt-6 py-4 rounded-2xl text-base font-bold"
                  style={{
                    background: batchRunning
                      ? "var(--error)"
                      : batchPendingCount === 0
                      ? "var(--surface-raised)"
                      : "linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%)",
                    color: !batchRunning && batchPendingCount === 0 ? "var(--text-subtle)" : "#fff",
                    cursor: !batchRunning && batchPendingCount === 0 ? "not-allowed" : "pointer",
                    boxShadow: batchRunning || batchPendingCount > 0 ? "0 4px 28px var(--primary-glow)" : "none",
                    transition: "all var(--duration) var(--ease-out)",
                  }}
                >
                  {batchRunning ? (
                    <><Loader2 size={16} className="animate-spin-smooth" /> Arrêter</>
                  ) : (
                    <>Traiter {batchPendingCount} image{batchPendingCount > 1 ? "s" : ""}<ArrowRight size={16} /></>
                  )}
                </button>
              ) : (
                <button
                  onClick={handleProcess}
                  disabled={!file || isWorking}
                  className="flex items-center justify-center gap-2.5 w-full mt-6 py-4 rounded-2xl text-base font-bold"
                  style={{
                    background: !file || isWorking
                      ? "var(--surface-raised)"
                      : "linear-gradient(135deg, var(--primary) 0%, #8b5cf6 100%)",
                    color: !file || isWorking ? "var(--text-subtle)" : "#fff",
                    cursor: !file || isWorking ? "not-allowed" : "pointer",
                    boxShadow: !file || isWorking ? "none" : "0 4px 28px var(--primary-glow)",
                    opacity: isWorking ? 0.7 : 1,
                    transition: "all var(--duration) var(--ease-out)",
                  }}
                >
                  {isWorking ? (
                    <>
                      <div
                        className="w-4 h-4 rounded-full border-2 animate-spin-smooth shrink-0"
                        style={{ borderColor: "rgba(255,255,255,0.5) transparent transparent" }}
                      />
                      Traitement en cours…
                    </>
                  ) : (
                    <>
                      Lancer le traitement
                      <ArrowRight size={16} />
                    </>
                  )}
                </button>
              )}
            </Card>
          </div>
        )}
      </main>

      {/* ── Historique d'activité ── */}
      {showHistory && (
        <ActivityLog
          entries={entries}
          onClose={() => setShowHistory(false)}
          onClear={clearHistory}
          onRemove={removeEntry}
        />
      )}

      {/* ── Footer ── */}
      <footer style={{ borderTop: "1px solid var(--surface-border)", marginTop: "auto" }}>
        {/* Ligne accent violet */}
        <div style={{
          height: 2,
          background: "linear-gradient(90deg, transparent 0%, var(--primary) 35%, #a855f7 65%, transparent 100%)",
        }} />

        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
          <div className="flex flex-col sm:flex-row justify-between gap-8">

            {/* Marque */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: "linear-gradient(135deg, var(--primary) 0%, #a855f7 100%)" }}
                >
                  <Sparkles size={13} color="#fff" />
                </div>
                <span className="font-bold text-base" style={{ color: "var(--text)" }}>FlooBG</span>
              </div>
              <p className="text-xs leading-relaxed max-w-xs" style={{ color: "var(--text-muted)" }}>
                Le détourage IA nouvelle génération. Précision pixel-perfect, rendu studio, workflows pensés pour les créateurs exigeants.
              </p>
            </div>

            {/* Stack technique */}
            <div className="flex flex-col gap-3">
              <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-subtle)" }}>
                Propulsé par
              </p>
              <div className="flex flex-wrap gap-2">
                {["IS-Net", "BiRefNet", "Real-ESRGAN", "FastAPI", "Celery"].map((tech) => (
                  <span
                    key={tech}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium"
                    style={{
                      background: "var(--surface-raised)",
                      border: "1px solid var(--surface-border)",
                      color: "var(--text-muted)",
                    }}
                  >
                    {tech}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Barre du bas */}
          <div
            className="mt-8 pt-5 flex flex-col sm:flex-row justify-between items-center gap-3"
            style={{ borderTop: "1px solid var(--surface-border)" }}
          >
            <p className="text-xs" style={{ color: "var(--text-subtle)" }}>
              © 2026 FlooBG
            </p>
            <div className="flex items-center gap-4">
              <Link
                href="/developer"
                className="text-xs flex items-center gap-1.5"
                style={{ color: "var(--text-subtle)", transition: "color var(--duration-fast)" }}
                onMouseEnter={(e) => (e.currentTarget.style.color = "var(--primary-light)")}
                onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-subtle)")}
              >
                <Code2 size={11} />
                API Développeur
              </Link>
              <span className="text-xs flex items-center gap-2" style={{ color: "var(--text-subtle)" }}>
                <span
                  className="w-1.5 h-1.5 rounded-full inline-block shrink-0"
                  style={{ background: "var(--success)" }}
                />
                Pipeline IA 10 passes · Service opérationnel
              </span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
