"use client";

import { useState, useEffect, useCallback } from "react";

export interface ActivityEntry {
  id: string;
  filename: string;
  timestamp: number;
  thumbnail: string;
  operation: "remove_bg" | "refine" | "batch";
  model?: string;
  width?: number;
  height?: number;
  settings?: string[];
  batchCount?: number;
  batchErrors?: number;
}

const KEY = "floobg-activity";
const MAX_ENTRIES = 30;

async function makeThumbnailAndDims(b64: string): Promise<{ thumbnail: string; width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w0, naturalHeight: h0 } = img;
      const MAX = 80;
      const scale = Math.min(MAX / w0, MAX / h0, 1);
      const w = Math.max(1, Math.round(w0 * scale));
      const h = Math.max(1, Math.round(h0 * scale));
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      cv.getContext("2d")!.drawImage(img, 0, 0, w, h);
      resolve({ thumbnail: cv.toDataURL("image/png", 0.7), width: w0, height: h0 });
    };
    img.onerror = () => resolve({ thumbnail: "", width: 0, height: 0 });
    img.src = `data:image/png;base64,${b64}`;
  });
}

export function useActivityHistory() {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setEntries(JSON.parse(raw));
    } catch { /* ignore */ }
  }, []);

  const addEntry = useCallback(async (
    filename: string,
    imageb64: string,
    operation: ActivityEntry["operation"],
    model?: string,
    settings?: string[],
  ) => {
    const { thumbnail, width, height } = await makeThumbnailAndDims(imageb64);
    const entry: ActivityEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      filename,
      timestamp: Date.now(),
      thumbnail,
      operation,
      model,
      width,
      height,
      settings,
    };
    setEntries(prev => {
      const next = [entry, ...prev].slice(0, MAX_ENTRIES);
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full */ }
      return next;
    });
  }, []);

  const addBatchEntry = useCallback(async (
    firstImageb64: string,
    count: number,
    errors: number,
    model?: string,
    settings?: string[],
  ) => {
    const { thumbnail, width, height } = await makeThumbnailAndDims(firstImageb64);
    const entry: ActivityEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      filename: `Lot de ${count} image${count > 1 ? "s" : ""}`,
      timestamp: Date.now(),
      thumbnail,
      operation: "batch",
      model,
      width,
      height,
      settings,
      batchCount: count,
      batchErrors: errors > 0 ? errors : undefined,
    };
    setEntries(prev => {
      const next = [entry, ...prev].slice(0, MAX_ENTRIES);
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full */ }
      return next;
    });
  }, []);

  const clearHistory = useCallback(() => {
    setEntries([]);
    localStorage.removeItem(KEY);
  }, []);

  const removeEntry = useCallback((id: string) => {
    setEntries(prev => {
      const next = prev.filter(e => e.id !== id);
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  return { entries, addEntry, addBatchEntry, clearHistory, removeEntry };
}
