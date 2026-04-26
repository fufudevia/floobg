import os
import json
import secrets
from datetime import datetime, timezone
from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel

router = APIRouter(prefix="/api-keys", tags=["api-keys"])

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
KEY_PREFIX = "floobg:apikey:"
KEY_SET    = "floobg:apikeys"


def _redis():
    import redis as _r
    return _r.from_url(REDIS_URL, decode_responses=True)


def validate_api_key(x_api_key: str = Header(..., alias="X-API-Key")):
    r = _redis()
    raw = r.get(f"{KEY_PREFIX}{x_api_key}")
    if not raw:
        raise HTTPException(status_code=401, detail="Clé API invalide ou révoquée")
    meta = json.loads(raw)
    meta["call_count"] = meta.get("call_count", 0) + 1
    meta["last_used"] = datetime.now(timezone.utc).isoformat()
    r.set(f"{KEY_PREFIX}{x_api_key}", json.dumps(meta))
    return meta


class ApiKeyCreate(BaseModel):
    name: str


@router.post("/generate")
def generate_key(body: ApiKeyCreate):
    r = _redis()
    key = f"flo_{secrets.token_urlsafe(32)}"
    meta = {
        "name": body.name,
        "key": key,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "call_count": 0,
        "last_used": None,
    }
    r.set(f"{KEY_PREFIX}{key}", json.dumps(meta))
    r.sadd(KEY_SET, key)
    return meta


@router.get("")
def list_keys():
    r = _redis()
    keys = r.smembers(KEY_SET)
    result = []
    for k in sorted(keys):
        raw = r.get(f"{KEY_PREFIX}{k}")
        if raw:
            data = json.loads(raw)
            data["key_preview"] = data["key"][:12] + "…" + data["key"][-4:]
            result.append(data)
    return result


@router.delete("/{key:path}")
def revoke_key(key: str):
    r = _redis()
    if not r.exists(f"{KEY_PREFIX}{key}"):
        raise HTTPException(status_code=404, detail="Clé introuvable")
    r.delete(f"{KEY_PREFIX}{key}")
    r.srem(KEY_SET, key)
    return {"status": "revoked"}
