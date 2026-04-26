from pydantic import BaseModel, Field
from typing import Literal, Optional


class ProcessParams(BaseModel):
    model: Literal["isnet-general-use", "birefnet-general"] = "isnet-general-use"
    supersampling: bool = True
    contour_smoothing: float = Field(2.0, ge=0.0, le=4.0)
    black_threshold: int = Field(40, ge=0, le=255)
    feather_radius: float = Field(1.5, ge=0.5, le=4.0)
    do_defringe: bool = True
    black_mode: Literal["off", "full", "interior_voids"] = "full"
    outline_enabled: bool = False
    outline_thickness: int = Field(12, ge=1, le=100)
    outline_color: str = "#ffffff"
    outline_feather: float = Field(1.2, ge=0.8, le=2.0)
    outline_opacity: int = Field(100, ge=0, le=100)


class RefineParams(BaseModel):
    black_threshold: int = Field(60, ge=0, le=255)
    canny_strength: float = Field(0.65, ge=0.0, le=1.0)


class UpscaleParams(BaseModel):
    scale: Literal[2, 4] = 4
    mode: Literal["fast", "hd"] = "fast"


class JobStatusResponse(BaseModel):
    job_id: str
    status: Literal["queued", "processing", "done", "error"]
    image_b64: Optional[str] = None
    filename: Optional[str] = None
    error: Optional[str] = None
