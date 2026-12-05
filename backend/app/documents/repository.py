from uuid import UUID
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.documents.models import ShipmentDocument


class DocumentRepository:
    """Data access repository for shipment document metadata records."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def list_for_shipment(self, shipment_id: UUID) -> list[ShipmentDocument]:
        """Return all documents for a shipment ordered chronologically."""
        stmt = (
            select(ShipmentDocument)
            .where(ShipmentDocument.shipment_id == shipment_id)
            .order_by(ShipmentDocument.created_at.asc(), ShipmentDocument.id.asc())
        )
        return list(self.db.scalars(stmt).all())

    def get_by_id(
        self,
        document_id: UUID,
        *,
        shipment_id: UUID | None = None,
    ) -> ShipmentDocument | None:
        """Fetch a document record by ID, optionally scoped to a shipment."""
        stmt = select(ShipmentDocument).where(ShipmentDocument.id == document_id)
        if shipment_id is not None:
            stmt = stmt.where(ShipmentDocument.shipment_id == shipment_id)
        return self.db.scalar(stmt)

    def save(self, document: ShipmentDocument) -> ShipmentDocument:
        """Persist a document metadata record and refresh it from the database."""
        self.db.add(document)
        self.db.commit()
        self.db.refresh(document)
        return document

    def delete(self, document: ShipmentDocument) -> None:
        """Delete a document metadata record from the database."""
        self.db.delete(document)
        self.db.commit()

    def rollback(self) -> None:
        """Roll back the active session transaction."""
        self.db.rollback()
