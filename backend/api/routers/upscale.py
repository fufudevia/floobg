import base64
from fastapi import APIRouter, UploadFile, File, Form

from api.tasks.image_tasks import task_upscale

router = APIRouter(prefix="/upscale", tags=["upscale"])


@router.post("")
async def upscale_image(
    image: UploadFile = File(...),
    scale: int = Form(4),
    mode: str = Form("fast"),
):
    if scale not in (2, 4):
        scale = 4
    if mode not in ("fast", "hd"):
        mode = "fast"

    img_b64 = base64.b64encode(await image.read()).decode()
    task = task_upscale.delay(img_b64, scale, mode)
    return {"job_id": task.id, "status": "queued"}
