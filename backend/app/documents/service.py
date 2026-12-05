from pathlib import Path
from uuid import UUID
from fastapi import UploadFile
from sqlalchemy.exc import IntegrityError
from app.auth.models import User
from app.core.errors import AppError
from app.documents.models import ShipmentDocument
from app.documents.repository import DocumentRepository
from app.documents.storage import (
    ALLOWED_CONTENT_TYPES,
    remove_file,
    resolve_path,
    sanitize_filename,
    save_upload,
)
from app.shipments.models import Shipment
from app.shipments.repository import ShipmentRepository


class DocumentService:
    """Business rules and disk storage orchestration for shipment documents."""

    def __init__(
        self,
        document_repo: DocumentRepository,
        shipment_repo: ShipmentRepository,
        upload_dir: Path,
    ) -> None:
        self.document_repo = document_repo
        self.shipment_repo = shipment_repo
        self.upload_dir = upload_dir

    def _require_shipment(self, shipment_id: UUID) -> Shipment:
        shipment = self.shipment_repo.get_by_id(shipment_id, with_events=False)
        if shipment is None:
            raise AppError(404, "NOT_FOUND", "Shipment not found")
        return shipment

    def _require_document(self, shipment_id: UUID, document_id: UUID) -> ShipmentDocument:
        self._require_shipment(shipment_id)
        document = self.document_repo.get_by_id(document_id, shipment_id=shipment_id)
        if document is None:
            raise AppError(404, "NOT_FOUND", "Document not found")
        return document

    def list_documents(self, shipment_id: UUID) -> list[ShipmentDocument]:
        """List all documents attached to a shipment in chronological order."""
        self._require_shipment(shipment_id)
        return self.document_repo.list_for_shipment(shipment_id)

    def upload_document(
        self,
        shipment_id: UUID,
        file: UploadFile,
        document_type: str,
        actor: User,
    ) -> ShipmentDocument:
        """Validate, store on disk, and persist metadata for an uploaded shipment document."""
        self._require_shipment(shipment_id)

        normalized_ct = (file.content_type or "").split(";", 1)[0].strip().lower()
        if normalized_ct not in ALLOWED_CONTENT_TYPES:
            raise AppError(
                415,
                "UNSUPPORTED_MEDIA_TYPE",
                f"Unsupported content type '{file.content_type or 'unknown'}'",
            )

        relative_path, size_bytes = save_upload(file, shipment_id, self.upload_dir)
        document = ShipmentDocument(
            shipment_id=shipment_id,
            document_type=document_type,
            file_name=sanitize_filename(file.filename or "document"),
            content_type=normalized_ct,
            size_bytes=size_bytes,
            storage_path=relative_path,
            uploaded_by=actor.id,
        )
        try:
            return self.document_repo.save(document)
        except IntegrityError as exc:
            self.document_repo.rollback()
            remove_file(relative_path, self.upload_dir)
            raise AppError(409, "CONFLICT", "Document conflicts with an existing record") from exc
        except Exception:
            self.document_repo.rollback()
            remove_file(relative_path, self.upload_dir)
            raise

    def get_download_info(self, shipment_id: UUID, document_id: UUID) -> tuple[ShipmentDocument, Path]:
        """Resolve a shipment document record and verify its backing file exists on disk."""
        document = self._require_document(shipment_id, document_id)
        file_path = resolve_path(document.storage_path, self.upload_dir)
        if not file_path.is_file():
            raise AppError(404, "NOT_FOUND", "Document file not found")
        return document, file_path

    def delete_document(self, shipment_id: UUID, document_id: UUID) -> None:
        """Delete a shipment document record from the database and remove its file on disk."""
        document = self._require_document(shipment_id, document_id)
        storage_path = document.storage_path
        self.document_repo.delete(document)
        remove_file(storage_path, self.upload_dir)
