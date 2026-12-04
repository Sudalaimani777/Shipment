from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.carriers.models import CarrierConfig


class CarrierRepository:
    """Data access repository for shipping carrier configurations."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def list_carriers(self) -> list[CarrierConfig]:
        """Return all carrier configurations ordered by code."""
        stmt = select(CarrierConfig).order_by(CarrierConfig.code.asc())
        return list(self.db.scalars(stmt).all())

    def get_by_code(self, code: str) -> CarrierConfig | None:
        """Fetch a carrier configuration by case-insensitive carrier code."""
        normalized = code.strip().lower()
        stmt = select(CarrierConfig).where(func.lower(CarrierConfig.code) == normalized)
        return self.db.scalar(stmt)

    def save(self, carrier: CarrierConfig) -> CarrierConfig:
        """Persist carrier configuration updates and refresh database state."""
        self.db.add(carrier)
        self.db.commit()
        self.db.refresh(carrier)
        return carrier
