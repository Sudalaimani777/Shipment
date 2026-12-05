from pathlib import Path
from typing import Annotated
from uuid import UUID
from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from app.auth.models import User
from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import require_permissions
from app.documents.models import ShipmentDocument
from app.documents.repository import DocumentRepository
from app.documents.schemas import DocumentOut, DocumentType
from app.documents.service import DocumentService
from app.shipments.repository import ShipmentRepository

router = APIRouter(tags=["documents"])
documents_router = router


def get_document_service(db: Session = Depends(get_db)) -> DocumentService:
    """Construct DocumentService with request-scoped repositories and configured upload dir."""
    return DocumentService(
        document_repo=DocumentRepository(db),
        shipment_repo=ShipmentRepository(db),
        upload_dir=Path(get_settings().upload_dir),
    )


@router.get("/shipments/{shipment_id}/documents", response_model=list[DocumentOut])
def list_documents(
    shipment_id: UUID,
    _user: User = Depends(require_permissions("shipments:read")),
    service: DocumentService = Depends(get_document_service),
) -> list[ShipmentDocument]:
    """List documents attached to a shipment (shipments:read permission)."""
    return service.list_documents(shipment_id)


@router.post(
    "/shipments/{shipment_id}/documents",
    response_model=DocumentOut,
    status_code=status.HTTP_201_CREATED,
)
def upload_document(
    shipment_id: UUID,
    file: UploadFile = File(...),
    document_type: Annotated[DocumentType, Form()] = "OTHER",
    current_user: User = Depends(require_permissions("documents:write")),
    service: DocumentService = Depends(get_document_service),
) -> ShipmentDocument:
    """Upload and attach a document file to a shipment (documents:write permission)."""
    return service.upload_document(shipment_id, file, document_type, current_user)


@router.get("/shipments/{shipment_id}/documents/{document_id}/download")
def download_document(
    shipment_id: UUID,
    document_id: UUID,
    _user: User = Depends(require_permissions("shipments:read")),
    service: DocumentService = Depends(get_document_service),
) -> FileResponse:
    """Download a shipment document binary stream (shipments:read permission)."""
    document, file_path = service.get_download_info(shipment_id, document_id)
    return FileResponse(
        path=file_path,
        media_type=document.content_type,
        filename=document.file_name,
    )


@router.delete(
    "/shipments/{shipment_id}/documents/{document_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_document(
    shipment_id: UUID,
    document_id: UUID,
    _user: User = Depends(require_permissions(any_of=("documents:write", "shipments:delete"))),
    service: DocumentService = Depends(get_document_service),
) -> Response:
    """Delete a shipment document (documents:write or shipments:delete permission)."""
    service.delete_document(shipment_id, document_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
