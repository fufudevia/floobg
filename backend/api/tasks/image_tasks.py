import base64
import io
import sys
import os

# Ensure backend root is on path so processor/upscaler are importable
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from celery import Celery
from PIL import Image as PILImage

from processor import process_image, refine_zone
from upscaler import get_upscaler

redis_url = os.getenv("REDIS_URL", "redis://localhost:6379/0")

celery_app = Celery(
    "floobg",
    broker=redis_url,
    backend=redis_url,
)
celery_app.conf.update(
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    result_expires=3600,       # résultats gardés 1h
    worker_prefetch_multiplier=1,  # 1 tâche à la fois par worker (processing lourd)
    task_track_started=True,   # publie l'état STARTED → le polling voit "processing"
)

# Upscaler singleton partagé dans le worker
_upscaler = None


def _get_upscaler():
    global _upscaler
    if _upscaler is None:
        _upscaler = get_upscaler()
        _upscaler.warmup()
    return _upscaler


@celery_app.task(bind=True, name="tasks.process_image", queue="cpu")
def task_process_image(self, img_b64: str, params: dict, original_filename: str):
    try:
        image_bytes = base64.b64decode(img_b64)
        result_bytes = process_image(
            image_bytes,
            model=params.get("model", "isnet-general-use"),
            supersampling=params.get("supersampling", True),
            contour_smoothing=params.get("contour_smoothing", 2.0),
            black_threshold=params.get("black_threshold", 40),
            feather_radius=params.get("feather_radius", 1.5),
            do_defringe=params.get("do_defringe", True),
            black_mode=params.get("black_mode", "full"),
            outline_enabled=params.get("outline_enabled", False),
            outline_thickness=params.get("outline_thickness", 12),
            outline_color=params.get("outline_color", "#ffffff"),
            outline_feather=params.get("outline_feather", 1.2),
            outline_opacity=params.get("outline_opacity", 100),
        )
        b64 = base64.b64encode(result_bytes).decode("utf-8")
        stem = os.path.splitext(original_filename)[0]
        return {"status": "done", "image_b64": b64, "filename": f"{stem}_transparent.png"}
    except Exception as exc:
        return {"status": "error", "error": str(exc)}


@celery_app.task(bind=True, name="tasks.refine_zone", queue="cpu")
def task_refine_zone(self, original_b64: str, current_b64: str, zone_mask_b64: str, params: dict):
    try:
        result_bytes = refine_zone(
            base64.b64decode(original_b64),
            base64.b64decode(current_b64),
            base64.b64decode(zone_mask_b64),
            black_threshold=params.get("black_threshold", 60),
            canny_strength=params.get("canny_strength", 0.65),
        )
        return {"status": "done", "image_b64": base64.b64encode(result_bytes).decode("utf-8")}
    except Exception as exc:
        return {"status": "error", "error": str(exc)}


@celery_app.task(bind=True, name="tasks.upscale", queue="gpu")
def task_upscale(self, img_b64: str, scale: int, mode: str):
    try:
        upscaler = _get_upscaler()
        img_bytes = base64.b64decode(img_b64)
        img_rgba = PILImage.open(io.BytesIO(img_bytes)).convert("RGBA")

        result_rgba, info_msg = upscaler.upscale(img_rgba, scale=scale, mode=mode)

        buf = io.BytesIO()
        result_rgba.save(buf, format="PNG", optimize=False, compress_level=1)
        b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
        return {"status": "done", "image_b64": b64, "info": info_msg}
    except Exception as exc:
        return {"status": "error", "error": str(exc)}
