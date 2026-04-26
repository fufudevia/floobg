from fastapi import APIRouter, HTTPException
from celery.result import AsyncResult

from api.tasks.image_tasks import celery_app
from api.schemas.process import JobStatusResponse

router = APIRouter(prefix="/jobs", tags=["jobs"])


@router.get("/{job_id}", response_model=JobStatusResponse)
async def get_job_status(job_id: str):
    result = AsyncResult(job_id, app=celery_app)

    if result.state == "PENDING":
        return JobStatusResponse(job_id=job_id, status="queued")

    if result.state == "STARTED":
        return JobStatusResponse(job_id=job_id, status="processing")

    if result.state == "SUCCESS":
        data = result.result or {}
        if data.get("status") == "error":
            return JobStatusResponse(job_id=job_id, status="error", error=data.get("error"))
        return JobStatusResponse(
            job_id=job_id,
            status="done",
            image_b64=data.get("image_b64"),
            filename=data.get("filename"),
        )

    if result.state == "FAILURE":
        return JobStatusResponse(job_id=job_id, status="error", error=str(result.result))

    return JobStatusResponse(job_id=job_id, status="queued")
