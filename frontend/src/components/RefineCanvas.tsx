"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { Brush, Eraser, RotateCcw, Check, X, Loader2 } from "lucide-react";
import { RefineStatus } from "@/hooks/useRefineJob";

interface Props {
  imageb64: string;
  status: RefineStatus;
  onApply: (mask: Blob, params: { black_threshold: number; canny_strength: number }) => void;
  onCancel: () => void;
}

export function RefineCanvas({ imageb64, status, onApply, onCancel }: Props) {
  const containerRef  = useRef<HTMLDivElement>(null);
  const canvasRef     = useRef<HTMLCanvasElement>(null);
  const imgRef        = useRef<HTMLImageElement | null>(null);
  const [brushSize, setBrushSize]         = useState(24);
  const [isEraser, setIsEraser]           = useState(false);
  const [isPainting, setIsPainting]       = useState(false);
  const [hasStrokes, setHasStrokes]       = useState(false);
  const [canvasSize, setCanvasSize]       = useState({ w: 0, h: 0 });
  const [blackThreshold, setBlackThreshold] = useState(60);
  const [cannyStrength, setCannyStrength]   = useState(0.65);

  const isWorking = status === "queued" || status === "processing";

  /* Charge l'image et dimensionne le canvas */
  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      const container = containerRef.current;
      if (!container) return;
      const maxW = container.clientWidth || 700;
      const maxH = 460;
      const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
      setCanvasSize({ w: Math.round(img.naturalWidth * ratio), h: Math.round(img.naturalHeight * ratio) });
    };
    img.src = `data:image/png;base64,${imageb64}`;
  }, [imageb64]);

  const getPos = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect   = canvas.getBoundingClientRect();
    const scaleX = canvas.width  / rect.width;
    const scaleY = canvas.height / rect.height;
    if ("touches" in e) {
      return { x: (e.touches[0].clientX - rect.left) * scaleX, y: (e.touches[0].clientY - rect.top) * scaleY };
    }
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  const paint = useCallback((e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isPainting) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const { x, y } = getPos(e);
    ctx.globalCompositeOperation = isEraser ? "destination-out" : "source-over";
    ctx.fillStyle = "rgba(139, 92, 246, 0.7)";
    ctx.beginPath();
    ctx.arc(x, y, brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    setHasStrokes(true);
  }, [isPainting, isEraser, brushSize]);

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext("2d")!.clearRect(0, 0, canvas.width, canvas.height);
    setHasStrokes(false);
  };

  const handleApply = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !imgRef.current) return;
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width  = imgRef.current.naturalWidth;
    maskCanvas.height = imgRef.current.naturalHeight;
    const mCtx = maskCanvas.getContext("2d")!;
    mCtx.drawImage(canvas, 0, 0, maskCanvas.width, maskCanvas.height);
    const imageData = mCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      data[i] = data[i + 1] = data[i + 2] = a > 10 ? 255 : 0;
      data[i + 3] = 255;
    }
    mCtx.putImageData(imageData, 0, 0);
    maskCanvas.toBlob((blob) => {
      if (blob) onApply(blob, { black_threshold: blackThreshold, canny_strength: cannyStrength });
    }, "image/png");
  }, [blackThreshold, cannyStrength, onApply]);

  /* ─── Styles helpers ─────────────────────────────────────── */

  const toolBtn = (active: boolean): React.CSSProperties => ({
    display: "flex", alignItems: "center", gap: 6,
    padding: "6px 12px", borderRadius: 8, fontSize: 12, cursor: "pointer",
    transition: "all var(--duration-fast) var(--ease-out)",
    background: active ? "var(--primary)" : "var(--surface-raised)",
    border:     `1px solid ${active ? "var(--primary)" : "var(--btn-border)"}`,
    color:      active ? "#fff" : "var(--text-muted)",
  });

  return (
    <div className="flex flex-col gap-4">

      {/* En-tête */}
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium" style={{ color: "var(--primary-light)" }}>
          Peins les zones à corriger
        </p>
        <button
          onClick={onCancel}
          className="flex items-center justify-center w-7 h-7 rounded-lg"
          style={{
            background: "var(--surface-raised)",
            border: "1px solid var(--btn-border)",
            color: "var(--text-subtle)",
            cursor: "pointer",
            transition: "color var(--duration-fast)",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-subtle)")}
        >
          <X size={14} />
        </button>
      </div>

      {/* Zone canvas */}
      <div ref={containerRef} className="relative flex justify-center">
        <div
          className="relative rounded-xl overflow-hidden"
          style={{
            /* Damier neutre : visible aussi bien en dark qu'en light */
            backgroundImage: "repeating-conic-gradient(var(--checker-color) 0% 25%, transparent 0% 50%) 0 0 / 16px 16px",
            background: "#1a1a2a",
            width:  canvasSize.w || "100%",
            height: canvasSize.h || 300,
          }}
        >
          {canvasSize.w > 0 && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`data:image/png;base64,${imageb64}`}
              alt="result"
              style={{ width: canvasSize.w, height: canvasSize.h, display: "block" }}
            />
          )}
          {canvasSize.w > 0 && (
            <canvas
              ref={canvasRef}
              width={canvasSize.w}
              height={canvasSize.h}
              className="absolute inset-0"
              style={{
                touchAction: "none",
                cursor: isWorking ? "wait" : isEraser ? "cell" : "crosshair",
              }}
              onMouseDown={(e) => { setIsPainting(true); paint(e); }}
              onMouseMove={paint}
              onMouseUp={() => setIsPainting(false)}
              onMouseLeave={() => setIsPainting(false)}
              onTouchStart={(e) => { setIsPainting(true); paint(e); }}
              onTouchMove={paint}
              onTouchEnd={() => setIsPainting(false)}
            />
          )}
        </div>
      </div>

      {/* Outils pinceau / gomme / taille / reset */}
      <div className="flex flex-wrap items-center gap-2">
        <button style={toolBtn(!isEraser)} onClick={() => setIsEraser(false)}>
          <Brush size={13} /> Pinceau
        </button>
        <button style={toolBtn(isEraser)} onClick={() => setIsEraser(true)}>
          <Eraser size={13} /> Gomme
        </button>

        <div className="flex items-center gap-2 flex-1 min-w-[140px]">
          <span className="text-xs shrink-0" style={{ color: "var(--text-subtle)" }}>Taille</span>
          <input
            type="range" min={8} max={80} step={4} value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            className="flex-1"
          />
          <span className="text-xs font-mono w-6 tabular-nums" style={{ color: "var(--primary-light)" }}>
            {brushSize}
          </span>
        </div>

        <button
          onClick={clearCanvas}
          className="flex items-center justify-center w-8 h-8 rounded-lg"
          style={{
            background: "var(--surface-raised)",
            border: "1px solid var(--btn-border)",
            color: "var(--text-subtle)",
            cursor: "pointer",
            transition: "color var(--duration-fast)",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-subtle)")}
          title="Effacer le tracé"
        >
          <RotateCcw size={14} />
        </button>
      </div>

      {/* Paramètres de raffinement */}
      <div
        className="grid grid-cols-2 gap-4 px-1 py-3 rounded-xl"
        style={{ background: "var(--surface-raised)", border: "1px solid var(--surface-border)" }}
      >
        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between items-center">
            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Seuil noir</span>
            <span className="text-xs font-mono tabular-nums" style={{ color: "var(--primary-light)" }}>
              {blackThreshold}
            </span>
          </div>
          <input
            type="range" min={0} max={255} step={1} value={blackThreshold}
            onChange={(e) => setBlackThreshold(Number(e.target.value))}
            className="w-full"
          />
          <p className="text-xs leading-tight" style={{ color: "var(--text-subtle)" }}>
            Pixels sombres → transparents dans la zone
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex justify-between items-center">
            <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>Force Canny</span>
            <span className="text-xs font-mono tabular-nums" style={{ color: "var(--primary-light)" }}>
              {cannyStrength}
            </span>
          </div>
          <input
            type="range" min={0} max={1} step={0.05} value={cannyStrength}
            onChange={(e) => setCannyStrength(Number(e.target.value))}
            className="w-full"
          />
          <p className="text-xs leading-tight" style={{ color: "var(--text-subtle)" }}>
            Alignement des bords sur les vrais contours
          </p>
        </div>
      </div>

      {/* Bouton Appliquer */}
      <button
        onClick={handleApply}
        disabled={!hasStrokes || isWorking}
        className="flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold"
        style={{
          background: !hasStrokes || isWorking ? "var(--surface-raised)" : "var(--primary)",
          color:      !hasStrokes || isWorking ? "var(--text-subtle)" : "#fff",
          cursor:     !hasStrokes || isWorking ? "not-allowed" : "pointer",
          border:     `1px solid ${!hasStrokes || isWorking ? "var(--btn-border)" : "transparent"}`,
          boxShadow:  !hasStrokes || isWorking ? "none" : "0 4px 20px var(--primary-glow)",
          opacity:    isWorking ? 0.7 : 1,
          transition: "all var(--duration) var(--ease-out)",
        }}
      >
        {isWorking
          ? <><Loader2 size={15} className="animate-spin-smooth" /> Traitement…</>
          : <><Check size={15} /> Appliquer le raffinement</>}
      </button>

      <p className="text-xs text-center" style={{ color: "var(--text-subtle)" }}>
        Peins en violet les zones mal détourées · Le pipeline re-traite uniquement ces zones
      </p>
    </div>
  );
}
