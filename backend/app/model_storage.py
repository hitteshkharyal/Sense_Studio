import io
import os
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

import joblib
from fastapi import HTTPException

STORAGE_BACKEND = os.getenv("MODEL_STORAGE_BACKEND", "local").strip().lower()
STORE = Path(os.getenv("STORAGE_DIR", "./storage"))
MODELS = STORE / "models"
SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SECRET_KEY = os.getenv("SUPABASE_SECRET_KEY", "").strip()
MODEL_STORAGE_BUCKET = os.getenv("MODEL_STORAGE_BUCKET", "sense-studio-models").strip()

if STORAGE_BACKEND not in {"local", "supabase"}:
    raise RuntimeError("MODEL_STORAGE_BACKEND must be 'local' or 'supabase'")

if STORAGE_BACKEND == "local":
    MODELS.mkdir(parents=True, exist_ok=True)
elif not SUPABASE_URL or not SUPABASE_SECRET_KEY or not MODEL_STORAGE_BUCKET:
    raise RuntimeError(
        "Supabase model storage requires SUPABASE_URL, SUPABASE_SECRET_KEY, "
        "and MODEL_STORAGE_BUCKET"
    )


def _object_key(artifact: str) -> str:
    prefix = f"supabase://{MODEL_STORAGE_BUCKET}/"
    if not artifact.startswith(prefix):
        raise HTTPException(410, "Model artifact uses an unsupported storage location")
    key = artifact[len(prefix):]
    if not key or any(part in {"", ".", ".."} for part in key.split("/")):
        raise HTTPException(410, "Model artifact has an invalid storage key")
    return key


def _storage_request(method: str, key: str, data: bytes | None = None) -> bytes:
    encoded_key = quote(key, safe="/")
    url = f"{SUPABASE_URL}/storage/v1/object/{quote(MODEL_STORAGE_BUCKET)}/{encoded_key}"
    headers = {"apikey": SUPABASE_SECRET_KEY}
    if data is not None:
        headers["Content-Type"] = "application/octet-stream"
        headers["x-upsert"] = "true"

    request = Request(url, data=data, headers=headers, method=method)
    try:
        with urlopen(request, timeout=60) as response:
            return response.read()
    except HTTPError as error:
        if error.code == 404 and method == "GET":
            raise HTTPException(410, "Model artifact missing from object storage") from error
        if error.code == 404 and method == "DELETE":
            return b""
        detail = error.read().decode("utf-8", errors="replace")
        raise HTTPException(
            502, f"Supabase Storage returned HTTP {error.code}: {detail}"
        ) from error
    except URLError as error:
        raise HTTPException(502, f"Could not reach Supabase Storage: {error.reason}") from error


def save_model_artifact(model: Any, filename: str) -> str:
    if STORAGE_BACKEND == "local":
        path = MODELS / filename
        joblib.dump(model, path)
        return str(path)

    key = f"models/{filename}"
    buffer = io.BytesIO()
    joblib.dump(model, buffer)
    _storage_request("POST", key, buffer.getvalue())
    return f"supabase://{MODEL_STORAGE_BUCKET}/{key}"


def read_model_artifact(artifact: str) -> bytes:
    if artifact.startswith("supabase://"):
        return _storage_request("GET", _object_key(artifact))

    path = Path(artifact).resolve()
    try:
        path.relative_to(MODELS.resolve())
    except ValueError as error:
        raise HTTPException(410, "Model artifact is outside configured storage") from error
    if not path.is_file():
        raise HTTPException(410, "Model artifact missing; retrain the model")
    return path.read_bytes()


def load_model_artifact(artifact: str) -> Any:
    return joblib.load(io.BytesIO(read_model_artifact(artifact)))


def delete_model_artifact(artifact: str) -> None:
    if artifact.startswith("supabase://"):
        _storage_request("DELETE", _object_key(artifact))
        return

    path = Path(artifact).resolve()
    try:
        path.relative_to(MODELS.resolve())
    except ValueError as error:
        raise HTTPException(410, "Model artifact is outside configured storage") from error
    path.unlink(missing_ok=True)
