import base64
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from typing import Optional

from api.tasks.image_tasks import task_process_image, task_refine_zone, celery_app
from api.schemas.process import ProcessParams

router = APIRouter(prefix="/process", tags=["process"])

ALLOWED_EXT = {"png", "jpg", "jpeg", "webp", "bmp", "tiff", "gif"}


def _check_ext(filename: str):
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if ext not in ALLOWED_EXT:
        raise HTTPException(400, f"Format non supporté : {ext}")


@router.post("")
async def process_image(
    image: UploadFile = File(...),
    model: str = Form("isnet-general-use"),
    supersampling: bool = Form(True),
    contour_smoothing: float = Form(2.0),
    black_threshold: int = Form(40),
    feather_radius: float = Form(1.5),
    do_defringe: bool = Form(True),
    black_mode: str = Form("full"),
    outline_enabled: bool = Form(False),
    outline_thickness: int = Form(12),
    outline_color: str = Form("#ffffff"),
    outline_feather: float = Form(1.2),
    outline_opacity: int = Form(100),
):
    _check_ext(image.filename or "")
    img_bytes = await image.read()
    img_b64 = base64.b64encode(img_bytes).decode("utf-8")

    params = {
        "model": model if model in ("isnet-general-use", "birefnet-general") else "isnet-general-use",
        "supersampling": supersampling,
        "contour_smoothing": contour_smoothing,
        "black_threshold": black_threshold,
        "feather_radius": feather_radius,
        "do_defringe": do_defringe,
        "black_mode": black_mode if black_mode in ("off", "full", "interior_voids") else "full",
        "outline_enabled": outline_enabled,
        "outline_thickness": outline_thickness,
        "outline_color": outline_color,
        "outline_feather": outline_feather,
        "outline_opacity": outline_opacity,
    }

    task = task_process_image.delay(img_b64, params, image.filename or "image.png")
    return {"job_id": task.id, "status": "queued"}


@router.post("/refine-zone")
async def refine_zone(
    original: UploadFile = File(...),
    current: UploadFile = File(...),
    zone_mask: UploadFile = File(...),
    black_threshold: int = Form(60),
    canny_strength: float = Form(0.65),
):
    original_b64 = base64.b64encode(await original.read()).decode()
    current_b64 = base64.b64encode(await current.read()).decode()
    mask_b64 = base64.b64encode(await zone_mask.read()).decode()

    params = {"black_threshold": black_threshold, "canny_strength": canny_strength}
    task = task_refine_zone.delay(original_b64, current_b64, mask_b64, params)
    return {"job_id": task.id, "status": "queued"}
