const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export interface JobResponse {
  job_id: string;
  status: "queued" | "processing" | "done" | "error";
  image_b64?: string;
  filename?: string;
  error?: string;
}

export interface GpuStatus {
  gpu_available: boolean;
  gpu_provider: "cuda" | "directml" | null;
  gpu_name: string | null;
  hd_x2: boolean;
  hd_x4: boolean;
  warning?: string;
}

export async function submitProcess(
  file: File,
  params: Record<string, string | number | boolean>
): Promise<{ job_id: string }> {
  const form = new FormData();
  form.append("image", file);
  Object.entries(params).forEach(([k, v]) => form.append(k, String(v)));

  const res = await fetch(`${API_BASE}/process`, { method: "POST", body: form });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function submitRefineZone(
  original: File,
  current: File,
  zoneMask: File,
  params: { black_threshold: number; canny_strength: number }
): Promise<{ job_id: string }> {
  const form = new FormData();
  form.append("original", original);
  form.append("current", current);
  form.append("zone_mask", zoneMask);
  form.append("black_threshold", String(params.black_threshold));
  form.append("canny_strength", String(params.canny_strength));

  const res = await fetch(`${API_BASE}/process/refine-zone`, { method: "POST", body: form });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function submitUpscale(
  imageBlob: Blob,
  scale: 2 | 4,
  mode: "fast" | "hd"
): Promise<{ job_id: string }> {
  const form = new FormData();
  form.append("image", imageBlob, "image.png");
  form.append("scale", String(scale));
  form.append("mode", mode);

  const res = await fetch(`${API_BASE}/upscale`, { method: "POST", body: form });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function pollJob(jobId: string): Promise<JobResponse> {
  const res = await fetch(`${API_BASE}/jobs/${jobId}`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

export async function fetchGpuStatus(): Promise<GpuStatus> {
  const res = await fetch(`${API_BASE}/gpu-status`);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}
