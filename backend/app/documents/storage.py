from pathlib import Path
import re
import shutil
import uuid
from uuid import UUID
from fastapi import UploadFile
from app.core.errors import AppError

MAX_DOCUMENT_BYTES = 10 * 1024 * 1024
ALLOWED_CONTENT_TYPES: set[str] = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "text/plain",
    "text/csv",
}

_CHUNK_SIZE = 64 * 1024
_UNSAFE_FILENAME_CHARS = re.compile(r"[^A-Za-z0-9._-]")


def sanitize_filename(name: str) -> str:
    """Return a safe basename capped at 120 chars with non-ASCII/special characters replaced."""
    base = (name or "").replace("\\", "/").rsplit("/", 1)[-1].strip()
    cleaned = _UNSAFE_FILENAME_CHARS.sub("_", base)[:120]
    if not cleaned or set(cleaned) <= {"."}:
        return "document"
    return cleaned


def save_upload(upload: UploadFile, shipment_id: UUID, upload_dir: Path) -> tuple[str, int]:
    """Stream an UploadFile to disk under upload_dir/shipment_id and return (relative_path, size_bytes)."""
    base_dir = upload_dir.resolve()
    shipment_dir = base_dir / str(shipment_id)
    shipment_dir.mkdir(parents=True, exist_ok=True)

    safe_name = sanitize_filename(upload.filename or "document")
    stored_name = f"{uuid.uuid4().hex}_{safe_name}"
    dest_path = shipment_dir / stored_name

    total_bytes = 0
    try:
        with dest_path.open("wb") as out_file:
            while True:
                chunk = upload.file.read(_CHUNK_SIZE)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > MAX_DOCUMENT_BYTES:
                    raise AppError(
                        413,
                        "FILE_TOO_LARGE",
                        f"File exceeds maximum allowed size of {MAX_DOCUMENT_BYTES} bytes",
                    )
                out_file.write(chunk)
    except Exception:
        dest_path.unlink(missing_ok=True)
        raise

    if total_bytes == 0:
        dest_path.unlink(missing_ok=True)
        raise AppError(422, "EMPTY_FILE", "Uploaded file is empty")

    return f"{shipment_id}/{stored_name}", total_bytes


def resolve_path(relative: str, upload_dir: Path) -> Path:
    """Resolve a relative storage path inside upload_dir or raise 404 on traversal attempts."""
    if not relative:
        raise AppError(404, "NOT_FOUND", "Document file not found")
    base = upload_dir.resolve()
    candidate = (base / relative).resolve()
    if not candidate.is_relative_to(base) or candidate == base:
        raise AppError(404, "NOT_FOUND", "Document file not found")
    return candidate


def remove_file(relative: str, upload_dir: Path) -> None:
    """Remove a single stored file inside upload_dir if present."""
    if not relative:
        return
    base = upload_dir.resolve()
    candidate = (base / relative).resolve()
    if candidate.is_relative_to(base) and candidate != base and candidate.is_file():
        candidate.unlink(missing_ok=True)


def remove_shipment_dir(shipment_id: UUID, upload_dir: Path) -> None:
    """Remove a shipment's entire upload subdirectory if present."""
    base = upload_dir.resolve()
    target = (base / str(shipment_id)).resolve()
    if target.is_relative_to(base) and target != base and target.is_dir():
        shutil.rmtree(target, ignore_errors=True)
