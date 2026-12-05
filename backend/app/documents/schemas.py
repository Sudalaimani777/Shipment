from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import UUID
from pydantic import BaseModel, BeforeValidator, ConfigDict


def _normalize_document_type(value: Any) -> Any:
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned.upper() if cleaned else None
    return value


DocumentType = Annotated[
    Literal["COMMERCIAL_INVOICE", "PACKING_LIST", "BOL", "CUSTOMS", "OTHER"],
    BeforeValidator(_normalize_document_type),
]


class DocumentOut(BaseModel):
    """Public metadata representation of a shipment document (never exposes storage_path)."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shipment_id: UUID
    document_type: str
    file_name: str
    content_type: str
    size_bytes: int
    uploaded_by: UUID | None
    created_at: datetime
