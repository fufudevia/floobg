"use client";

import { useState, useRef, useCallback } from "react";
import { submitUpscale, pollJob, JobResponse } from "@/lib/api";

export type UpscaleStatus = "idle" | "queued" | "processing" | "done" | "error";

export function useUpscaleJob() {
  const [status, setStatus]       = useState<UpscaleStatus>("idle");
  const [result, setResult]       = useState<string | null>(null);
  const [error, setError]         = useState<string | null>(null);
  const [usedScale, setUsedScale] = useState<2 | 4>(2);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  const startPolling = useCallback((jobId: string) => {
    pollRef.current = setInterval(async () => {
      try {
        const job: JobResponse = await pollJob(jobId);
        if (job.status === "done") {
          stopPolling();
          setResult(job.image_b64 ?? null);
          setStatus("done");
        } else if (job.status === "error") {
          stopPolling();
          setError(job.error ?? "Erreur inconnue");
          setStatus("error");
        } else {
          setStatus(job.status as UpscaleStatus);
        }
      } catch (e) {
        stopPolling();
        setError(String(e));
        setStatus("error");
      }
    }, 1500);
  }, [stopPolling]);

  const upscale = useCallback(async (imageSrc: string, scale: 2 | 4) => {
    stopPolling();
    setStatus("queued");
    setResult(null);
    setError(null);
    setUsedScale(scale);
    try {
      const blob = await fetch(imageSrc).then((r) => r.blob());
      const { job_id } = await submitUpscale(blob, scale, "fast");
      startPolling(job_id);
    } catch (e) {
      setError(String(e));
      setStatus("error");
    }
  }, [stopPolling, startPolling]);

  const reset = useCallback(() => {
    stopPolling();
    setStatus("idle");
    setResult(null);
    setError(null);
  }, [stopPolling]);

  return { status, result, error, usedScale, upscale, reset };
}
