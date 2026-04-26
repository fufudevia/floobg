"use client";

import { useState, useRef, useCallback } from "react";
import { submitRefineZone, pollJob } from "@/lib/api";

export type RefineStatus = "idle" | "queued" | "processing" | "done" | "error";

export function useRefineJob() {
  const [status, setStatus] = useState<RefineStatus>("idle");
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  const refine = useCallback(async (
    originalFile: File,
    currentImageB64: string,
    maskBlob: Blob,
    params: { black_threshold: number; canny_strength: number }
  ) => {
    stopPolling();
    setStatus("queued");
    setResult(null);
    setError(null);

    try {
      const currentFile = new File(
        [await (await fetch(`data:image/png;base64,${currentImageB64}`)).blob()],
        "current.png",
        { type: "image/png" }
      );
      const maskFile = new File([maskBlob], "mask.png", { type: "image/png" });

      const { job_id } = await submitRefineZone(originalFile, currentFile, maskFile, params);

      pollRef.current = setInterval(async () => {
        try {
          const job = await pollJob(job_id);
          if (job.status === "done") {
            stopPolling();
            setStatus("done");
            setResult(job.image_b64 ?? null);
          } else if (job.status === "error") {
            stopPolling();
            setStatus("error");
            setError(job.error ?? "Erreur inconnue");
          } else {
            setStatus(job.status as RefineStatus);
          }
        } catch (e) {
          stopPolling();
          setStatus("error");
          setError(String(e));
        }
      }, 1500);
    } catch (e) {
      setStatus("error");
      setError(String(e));
    }
  }, [stopPolling]);

  const reset = useCallback(() => {
    stopPolling();
    setStatus("idle");
    setResult(null);
    setError(null);
  }, [stopPolling]);

  return { status, result, error, refine, reset };
}
