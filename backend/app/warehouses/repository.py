from uuid import UUID
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session
from app.warehouses.models import ParcelPreset, RecipientAddress, Warehouse


class WarehouseRepository:
    """Data access repository for warehouse locations."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def list_warehouses(self, *, active_only: bool = False) -> list[Warehouse]:
        """Return warehouses ordered with default first, then by code."""
        stmt = select(Warehouse)
        if active_only:
            stmt = stmt.where(Warehouse.is_active.is_(True))
        stmt = stmt.order_by(Warehouse.is_default.desc(), Warehouse.code.asc())
        return list(self.db.scalars(stmt).all())

    def get_by_id(self, warehouse_id: UUID) -> Warehouse | None:
        """Fetch a warehouse by primary key UUID."""
        return self.db.get(Warehouse, warehouse_id)

    def get_by_code(self, code: str) -> Warehouse | None:
        """Fetch a warehouse by normalized uppercase code."""
        normalized = code.strip().upper()
        stmt = select(Warehouse).where(func.upper(Warehouse.code) == normalized)
        return self.db.scalar(stmt)

    def clear_defaults(self, *, exclude_id: UUID | None = None) -> None:
        """Unset is_default on existing default warehouses within the active transaction."""
        stmt = update(Warehouse).where(Warehouse.is_default.is_(True))
        if exclude_id is not None:
            stmt = stmt.where(Warehouse.id != exclude_id)
        self.db.execute(stmt.values(is_default=False))

    def save(self, warehouse: Warehouse) -> Warehouse:
        """Persist a warehouse and refresh its database state."""
        self.db.add(warehouse)
        self.db.commit()
        self.db.refresh(warehouse)
        return warehouse

    def rollback(self) -> None:
        """Roll back the active session transaction."""
        self.db.rollback()


class ParcelPresetRepository:
    """Data access repository for parcel dimension presets."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def list_presets(self, *, active_only: bool = False) -> list[ParcelPreset]:
        """Return parcel presets ordered alphabetically by name."""
        stmt = select(ParcelPreset)
        if active_only:
            stmt = stmt.where(ParcelPreset.is_active.is_(True))
        stmt = stmt.order_by(ParcelPreset.name.asc())
        return list(self.db.scalars(stmt).all())

    def get_by_id(self, preset_id: UUID) -> ParcelPreset | None:
        """Fetch a parcel preset by primary key UUID."""
        return self.db.get(ParcelPreset, preset_id)

    def get_by_name(self, name: str) -> ParcelPreset | None:
        """Fetch a parcel preset by case-insensitive trimmed name."""
        normalized = name.strip().lower()
        stmt = select(ParcelPreset).where(func.lower(ParcelPreset.name) == normalized)
        return self.db.scalar(stmt)

    def save(self, preset: ParcelPreset) -> ParcelPreset:
        """Persist a parcel preset and refresh its database state."""
        self.db.add(preset)
        self.db.commit()
        self.db.refresh(preset)
        return preset

    def rollback(self) -> None:
        """Roll back the active session transaction."""
        self.db.rollback()


class RecipientAddressRepository:
    """Data access repository for saved recipient addresses."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def list_addresses(self, *, q: str | None = None) -> list[RecipientAddress]:
        """Return saved recipient addresses optionally filtered by case-insensitive search."""
        stmt = select(RecipientAddress)
        if q is not None and q.strip():
            escaped = q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            pattern = f"%{escaped}%"
            stmt = stmt.where(
                or_(
                    RecipientAddress.label.ilike(pattern, escape="\\"),
                    RecipientAddress.contact_name.ilike(pattern, escape="\\"),
                    RecipientAddress.city.ilike(pattern, escape="\\"),
                    RecipientAddress.postal_code.ilike(pattern, escape="\\"),
                )
            )
        stmt = stmt.order_by(RecipientAddress.created_at.desc(), RecipientAddress.contact_name.asc())
        return list(self.db.scalars(stmt).all())

    def save(self, address: RecipientAddress) -> RecipientAddress:
        """Persist a recipient address and refresh its database state."""
        self.db.add(address)
        self.db.commit()
        self.db.refresh(address)
        return address
