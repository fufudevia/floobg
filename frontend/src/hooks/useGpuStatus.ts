"use client";

import { useEffect, useState } from "react";
import { fetchGpuStatus, GpuStatus } from "@/lib/api";

export function useGpuStatus() {
  const [gpu, setGpu] = useState<GpuStatus | null>(null);

  useEffect(() => {
    fetchGpuStatus()
      .then(setGpu)
      .catch(() => setGpu(null));
  }, []);

  return gpu;
}
