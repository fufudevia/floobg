import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(__file__))))

from fastapi import APIRouter
from upscaler import get_upscaler

router = APIRouter(prefix="/gpu-status", tags=["gpu"])

_upscaler = None


def _get_upscaler():
    global _upscaler
    if _upscaler is None:
        _upscaler = get_upscaler()
        _upscaler.warmup()
    return _upscaler


@router.get("")
async def gpu_status():
    return _get_upscaler().status()
