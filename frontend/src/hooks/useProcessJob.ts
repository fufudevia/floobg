"use client";

import { useState, useRef, useCallback } from "react";
import { submitProcess, pollJob, JobResponse } from "@/lib/api";

export type JobStatus = "idle" | "queued" | "processing" | "done" | "error";

export interface ProcessState {
  status: JobStatus;
  result: string | null;
  filename: string | null;
  error: string | null;
}

export function useProcessJob() {
  const [state, setState] = useState<ProcessState>({
    status: "idle",
    result: null,
    filename: null,
    error: null,
  });
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  const startPolling = useCallback(
    (jobId: string) => {
      pollRef.current = setInterval(async () => {
        try {
          const job: JobResponse = await pollJob(jobId);

          if (job.status === "done") {
            stopPolling();
            setState({
              status: "done",
              result: job.image_b64 ?? null,
              filename: job.filename ?? null,
              error: null,
            });
          } else if (job.status === "error") {
            stopPolling();
            setState({ status: "error", result: null, filename: null, error: job.error ?? "Erreur inconnue" });
          } else {
            setState((s) => ({ ...s, status: job.status as JobStatus }));
          }
        } catch (err) {
          stopPolling();
          setState({ status: "error", result: null, filename: null, error: String(err) });
        }
      }, 1500);
    },
    [stopPolling]
  );

  const process = useCallback(
    async (file: File, params: Record<string, string | number | boolean>) => {
      stopPolling();
      setState({ status: "queued", result: null, filename: null, error: null });
      try {
        const { job_id } = await submitProcess(file, params);
        startPolling(job_id);
      } catch (err) {
        setState({ status: "error", result: null, filename: null, error: String(err) });
      }
    },
    [stopPolling, startPolling]
  );

  const reset = useCallback(() => {
    stopPolling();
    setState({ status: "idle", result: null, filename: null, error: null });
  }, [stopPolling]);

  return { ...state, process, reset };
}
