"use client";

import { useGpuStatus } from "@/hooks/useGpuStatus";
import { Zap, Cpu, Layers } from "lucide-react";

export function GpuStatusBadge() {
  const gpu = useGpuStatus();
  if (!gpu) return null;

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full text-sm"
      style={{
        background: "var(--surface-raised)",
        border: "1px solid var(--surface-border)",
      }}
    >
      {gpu.gpu_available ? (
        <>
          <Zap size={13} style={{ color: "var(--warning)" }} />
          <span className="font-medium" style={{ color: "var(--text)" }}>
            {gpu.gpu_name ?? gpu.gpu_provider}
          </span>
          {(gpu.hd_x4 || gpu.hd_x2) && (
            <span className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-xs font-semibold"
              style={{ background: "var(--primary-subtle)", color: "var(--primary-light)" }}>
              <Layers size={10} />
              HD×{gpu.hd_x4 ? "4" : "2"}
            </span>
          )}
        </>
      ) : (
        <>
          <Cpu size={13} style={{ color: "var(--text-subtle)" }} />
          <span style={{ color: "var(--text-muted)" }}>CPU</span>
        </>
      )}
    </div>
  );
}
