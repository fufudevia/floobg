"use client";

import { useState, useRef, useEffect } from "react";
import { X, CheckCircle2, AlertCircle, Clock, Loader2, Layers, Hourglass } from "lucide-react";
import { ProcessingParams } from "./ProcessingPanel";
import { BatchResult } from "./BatchResultViewer";

/* ─── Types ───────────────────────────────────────────────── */

interface BatchItem {
  id: string;
  file: File;
  status: "pending" | "queued" | "processing" | "done" | "error";
  resultB64?: string;
  outFilename?: string;
  errorMsg?: string;
}

interface Props {
  params: ProcessingParams;
  runTrigger: number;
  stopSignal: boolean;
  resetTrigger: number;
  onRunningChange?: (running: boolean, pendingCount: number) => void;
  onBatchDone?: (results: BatchResult[], errorCount: number) => void;
}

/* ─── API helpers ─────────────────────────────────────────── */

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function submitAndPoll(
  file: File,
  params: ProcessingParams,
  signal: AbortSignal,
  onJobStatus: (s: "queued" | "processing") => void,
): Promise<string> {
  const fd = new FormData();
  fd.append("image", file);
  (Object.entries(params) as [string, string | number | boolean][])
    .forEach(([k, v]) => fd.append(k, String(v)));

  console.log("[Batch] → POST", `${API}/process`, "|", file.name, file.size, "octets");

  const submitRes = await fetch(`${API}/process`, { method: "POST", body: fd, signal });
  console.log("[Batch] ← POST status", submitRes.status, file.name);

  if (!submitRes.ok) {
    const body = await submitRes.text().catch(() => "");
    throw new Error(`HTTP ${submitRes.status} — ${body}`);
  }

  const { job_id } = await submitRes.json();
  console.log("[Batch] job_id:", job_id, "|", file.name);
  onJobStatus("queued");

  for (let tick = 0; tick < 360; tick++) {
    await new Promise(r => setTimeout(r, 1500));
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");

    const poll = await fetch(`${API}/jobs/${job_id}`, { signal });
    const data  = await poll.json();
    console.log("[Batch] poll", tick, "→", data.status, "|", file.name);

    if (data.status === "processing") onJobStatus("processing");
    if (data.status === "done")  return (data.result_b64 ?? data.image_b64) as string;
    if (data.status === "error") throw new Error(data.error ?? "Erreur traitement");
  }
  throw new Error("Délai dépassé (9 min)");
}

/* ─── Component ───────────────────────────────────────────── */

export function BatchProcessor({
  params, runTrigger, stopSignal, resetTrigger,
  onRunningChange, onBatchDone,
}: Props) {
  const [items, setItems]     = useState<BatchItem[]>([]);
  const [running, setRunning] = useState(false);
  const stopRef               = useRef(false);
  const abortRef              = useRef<AbortController | null>(null);
  const inputRef              = useRef<HTMLInputElement>(null);

  const itemsRef  = useRef<BatchItem[]>([]);
  const paramsRef = useRef(params);
  itemsRef.current  = items;
  paramsRef.current = params;

  /* ── Helpers ── */
  const update = (id: string, patch: Partial<BatchItem>) =>
    setItems(prev => prev.map(x => x.id === id ? { ...x, ...patch } : x));

  const addFiles = (fl: FileList | null) => {
    if (!fl) return;
    const next: BatchItem[] = Array.from(fl)
      .slice(0, 50 - itemsRef.current.length)
      .map(f => ({ id: `${f.name}-${Date.now()}-${Math.random()}`, file: f, status: "pending" }));
    setItems(prev => [...prev, ...next]);
  };

  const removeItem = (id: string) => !running && setItems(prev => prev.filter(x => x.id !== id));
  const clearAll   = () => !running && setItems([]);

  /* Stats — "pending" = pas encore soumis */
  const doneCount    = items.filter(x => x.status === "done").length;
  const pendingCount = items.filter(x => x.status === "pending").length;
  const errorCount   = items.filter(x => x.status === "error").length;

  /* ── Batch run ── */
  const runBatch = async () => {
    const snapshot      = [...itemsRef.current];
    const currentParams = { ...paramsRef.current };

    console.log("[Batch] runBatch() — snapshot:", snapshot.length, "items");
    if (snapshot.length === 0) { console.warn("[Batch] snapshot vide, abandon"); return; }

    const controller = new AbortController();
    abortRef.current = controller;
    stopRef.current  = false;
    setRunning(true);

    const doneResults: BatchResult[] = [];
    let errCount = 0;

    for (const item of snapshot) {
      if (stopRef.current) { controller.abort(); console.log("[Batch] stop demandé"); break; }

      if (item.status === "done") {
        if (item.resultB64 && item.outFilename)
          doneResults.push({ outFilename: item.outFilename, resultB64: item.resultB64, originalFile: item.file });
        continue;
      }

      update(item.id, { status: "queued", errorMsg: undefined });
      try {
        const b64 = await submitAndPoll(
          item.file,
          currentParams,
          controller.signal,
          (s) => update(item.id, { status: s }),
        );
        const outFilename = `${item.file.name.replace(/\.[^.]+$/, "")}-floobg.png`;
        update(item.id, { status: "done", resultB64: b64, outFilename });
        doneResults.push({ outFilename, resultB64: b64, originalFile: item.file });
        console.log("[Batch] ✓", item.file.name);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          update(item.id, { status: "pending", errorMsg: undefined });
          console.log("[Batch] aborted —", item.file.name, "→ pending");
          break;
        }
        const msg = err instanceof TypeError && String(err).includes("fetch")
          ? "Impossible de joindre le serveur (backend arrêté ?)"
          : String(err);
        console.error("[Batch] ✗", item.file.name, msg);
        update(item.id, { status: "error", errorMsg: msg });
        errCount++;
      }
    }

    const wasForced = stopRef.current;
    abortRef.current = null;
    setRunning(false);
    console.log("[Batch] fin — wasForced:", wasForced, "done:", doneResults.length, "errors:", errCount);

    if (!wasForced && doneResults.length > 0) onBatchDone?.(doneResults, errCount);
  };

  /* ── Effets déclencheurs ── */

  const prevRunTrigger = useRef(0);
  useEffect(() => {
    console.log("[Batch] useEffect[runTrigger]", runTrigger, "prev:", prevRunTrigger.current);
    if (runTrigger > 0 && runTrigger !== prevRunTrigger.current) {
      prevRunTrigger.current = runTrigger;
      runBatch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runTrigger]);

  useEffect(() => {
    if (stopSignal) {
      console.log("[Batch] stopSignal reçu");
      stopRef.current = true;
      abortRef.current?.abort();
    }
  }, [stopSignal]);

  const prevResetTrigger = useRef(0);
  useEffect(() => {
    if (resetTrigger > 0 && resetTrigger !== prevResetTrigger.current) {
      prevResetTrigger.current = resetTrigger;
      setItems([]); setRunning(false); stopRef.current = false;
      abortRef.current?.abort(); abortRef.current = null;
    }
  }, [resetTrigger]);

  useEffect(() => {
    onRunningChange?.(running, pendingCount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, pendingCount]);

  /* ── Render ── */
  return (
    <div className="flex flex-col gap-4">

      {/* Zone de dépôt */}
      <div
        className="rounded-2xl flex flex-col items-center justify-center gap-3 py-10 px-4 cursor-pointer text-center"
        style={{ border: "2px dashed var(--btn-border)", background: "var(--surface-raised)", transition: "border-color var(--duration-fast)" }}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}
        onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--primary-light)")}
        onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--btn-border)")}
      >
        <Layers size={32} style={{ color: "var(--text-subtle)" }} />
        <div>
          <p className="text-sm font-semibold" style={{ color: "var(--text)" }}>Glissez plusieurs images ici</p>
          <p className="text-xs mt-1" style={{ color: "var(--text-subtle)" }}>PNG, JPG, WebP · Jusqu'à 50 fichiers · Traitement séquentiel</p>
        </div>
        <button
          type="button"
          className="px-4 py-1.5 rounded-xl text-xs font-semibold"
          style={{ background: "var(--primary-subtle)", border: "1px solid var(--primary-glow)", color: "var(--primary-light)" }}
          onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }}
        >
          Sélectionner des fichiers
        </button>
        <input ref={inputRef} type="file" multiple accept="image/*" style={{ display: "none" }} onChange={(e) => addFiles(e.target.files)} />
      </div>

      {/* Liste */}
      {items.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs" style={{ color: "var(--text-subtle)" }}>
              <span className="font-semibold uppercase tracking-widest">{items.length} fichier{items.length > 1 ? "s" : ""}</span>
              {doneCount > 0 && <span className="px-1.5 py-0.5 rounded-md font-medium" style={{ background: "var(--success-subtle)", color: "var(--success)" }}>{doneCount} ✓</span>}
              {errorCount > 0 && <span className="px-1.5 py-0.5 rounded-md font-medium" style={{ background: "var(--error-subtle)", color: "var(--error)" }}>{errorCount} ✗</span>}
            </div>
            <button onClick={clearAll} disabled={running} className="text-xs px-2 py-0.5 rounded-md"
              style={{ color: "var(--text-subtle)", background: "var(--surface-raised)", border: "1px solid var(--btn-border)", cursor: running ? "not-allowed" : "pointer" }}>
              Tout effacer
            </button>
          </div>

          <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--surface-border)", maxHeight: 300, overflowY: "auto" }}>
            {items.map((item, idx) => (
              <div key={item.id} className="flex items-center gap-3 px-3 py-2.5"
                style={{ background: idx % 2 === 0 ? "var(--surface)" : "var(--surface-raised)", borderBottom: "1px solid var(--surface-border)" }}>

                {/* Icône statut */}
                <div className="shrink-0 w-4 flex justify-center">
                  {item.status === "pending"    && <Clock size={14} style={{ color: "var(--text-subtle)" }} />}
                  {item.status === "queued"     && <Hourglass size={14} style={{ color: "var(--warning)" }} />}
                  {item.status === "processing" && <Loader2 size={14} className="animate-spin-smooth" style={{ color: "var(--primary-light)" }} />}
                  {item.status === "done"       && <CheckCircle2 size={14} style={{ color: "var(--success)" }} />}
                  {item.status === "error"      && <AlertCircle size={14} style={{ color: "var(--error)" }} />}
                </div>

                {/* Nom + label statut */}
                <div className="flex-1 min-w-0">
                  <p className="text-xs truncate font-medium" style={{ color: "var(--text-muted)" }}>{item.file.name}</p>
                  {item.status === "queued" && (
                    <p className="text-xs mt-0.5" style={{ color: "var(--warning)" }}>En attente du worker…</p>
                  )}
                  {item.status === "processing" && (
                    <p className="text-xs mt-0.5" style={{ color: "var(--primary-light)" }}>Traitement IA en cours…</p>
                  )}
                  {item.errorMsg && (
                    <p className="text-xs truncate mt-0.5" style={{ color: "var(--error)" }}>{item.errorMsg}</p>
                  )}
                </div>

                <span className="text-xs tabular-nums shrink-0" style={{ color: "var(--text-subtle)" }}>
                  {(item.file.size / 1024).toFixed(0)} Ko
                </span>

                <button onClick={() => removeItem(item.id)} disabled={running} title="Retirer"
                  className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                  style={{ color: "var(--text-subtle)", cursor: running ? "not-allowed" : "pointer" }}>
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
