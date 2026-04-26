import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware

from api.routers import process, upscale, jobs, gpu
from api.routers.apikeys import router as apikeys_router, validate_api_key

# Quand le frontend proxifie via /backend/*, FastAPI doit savoir que son
# root path est /backend pour générer les bons liens dans Swagger UI.
# En dev local (sans Docker), ROOT_PATH est vide → docs sur localhost:8000/docs.
root_path = os.getenv("ROOT_PATH", "")

app = FastAPI(
    title="Floobg API",
    description="Background removal & image processing API",
    version="1.0.0",
    root_path=root_path,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:3000").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# UI endpoints (aucune clé requise)
app.include_router(process.router)
app.include_router(upscale.router)
app.include_router(jobs.router)
app.include_router(gpu.router)

# Gestion des clés API
app.include_router(apikeys_router)

# v1 — API externe (X-API-Key obligatoire)
app.include_router(process.router, prefix="/v1", dependencies=[Depends(validate_api_key)], tags=["v1"])
app.include_router(upscale.router, prefix="/v1", dependencies=[Depends(validate_api_key)], tags=["v1"])
app.include_router(jobs.router,    prefix="/v1", dependencies=[Depends(validate_api_key)], tags=["v1"])


@app.get("/health")
async def health():
    return {"status": "ok"}
