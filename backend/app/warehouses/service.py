from typing import Any, TypeVar
from uuid import UUID
from sqlalchemy.exc import IntegrityError
from app.core.errors import AppError
from app.warehouses.models import ParcelPreset, RecipientAddress, Warehouse
from app.warehouses.repository import (
    ParcelPresetRepository,
    RecipientAddressRepository,
    WarehouseRepository,
)
from app.warehouses.schemas import (
    ParcelPresetCreate,
    ParcelPresetUpdate,
    RecipientAddressCreate,
    WarehouseCreate,
    WarehouseUpdate,
)

_ModelT = TypeVar("_ModelT")


class WarehouseService:
    """Business logic for warehouses, parcel presets, and recipient addresses."""

    def __init__(
        self,
        warehouse_repo: WarehouseRepository,
        preset_repo: ParcelPresetRepository,
        recipient_repo: RecipientAddressRepository,
    ) -> None:
        self.warehouse_repo = warehouse_repo
        self.preset_repo = preset_repo
        self.recipient_repo = recipient_repo

    @staticmethod
    def _save_unique(repo: Any, entity: _ModelT, error_code: str, error_message: str) -> _ModelT:
        """Persist an entity and translate unique constraint violations into AppError."""
        try:
            return repo.save(entity)
        except IntegrityError as exc:
            repo.rollback()
            raise AppError(409, error_code, error_message) from exc

    def list_warehouses(self, *, active_only: bool = False) -> list[Warehouse]:
        """Return all warehouses, optionally restricted to active entries."""
        return self.warehouse_repo.list_warehouses(active_only=active_only)

    def create_warehouse(self, payload: WarehouseCreate) -> Warehouse:
        """Create a warehouse, enforcing unique code and single default warehouse."""
        if self.warehouse_repo.get_by_code(payload.code) is not None:
            raise AppError(409, "DUPLICATE_WAREHOUSE_CODE", "A warehouse with this code already exists")

        if payload.is_default:
            self.warehouse_repo.clear_defaults()

        warehouse = Warehouse(**payload.model_dump())
        return self._save_unique(
            self.warehouse_repo,
            warehouse,
            "DUPLICATE_WAREHOUSE_CODE",
            "A warehouse with this code already exists",
        )

    def update_warehouse(self, warehouse_id: UUID, payload: WarehouseUpdate) -> Warehouse:
        """Partially update an existing warehouse, enforcing code uniqueness and default exclusivity."""
        warehouse = self.warehouse_repo.get_by_id(warehouse_id)
        if warehouse is None:
            raise AppError(404, "NOT_FOUND", "Warehouse not found")

        updates = payload.model_dump(exclude_unset=True, exclude_none=True)
        if "code" in updates:
            existing = self.warehouse_repo.get_by_code(updates["code"])
            if existing is not None and existing.id != warehouse.id:
                raise AppError(
                    409, "DUPLICATE_WAREHOUSE_CODE", "A warehouse with this code already exists"
                )

        if updates.get("is_default") is True:
            self.warehouse_repo.clear_defaults(exclude_id=warehouse.id)

        for field, value in updates.items():
            setattr(warehouse, field, value)
        if "address_line2" in payload.model_fields_set:
            warehouse.address_line2 = payload.address_line2

        return self._save_unique(
            self.warehouse_repo,
            warehouse,
            "DUPLICATE_WAREHOUSE_CODE",
            "A warehouse with this code already exists",
        )

    def list_parcel_presets(self, *, active_only: bool = False) -> list[ParcelPreset]:
        """Return parcel presets, optionally restricted to active entries."""
        return self.preset_repo.list_presets(active_only=active_only)

    def create_parcel_preset(self, payload: ParcelPresetCreate) -> ParcelPreset:
        """Create a parcel preset after enforcing unique preset name."""
        if self.preset_repo.get_by_name(payload.name) is not None:
            raise AppError(409, "DUPLICATE_PRESET_NAME", "A parcel preset with this name already exists")

        preset = ParcelPreset(**payload.model_dump())
        return self._save_unique(
            self.preset_repo,
            preset,
            "DUPLICATE_PRESET_NAME",
            "A parcel preset with this name already exists",
        )

    def update_parcel_preset(self, preset_id: UUID, payload: ParcelPresetUpdate) -> ParcelPreset:
        """Partially update an existing parcel preset."""
        preset = self.preset_repo.get_by_id(preset_id)
        if preset is None:
            raise AppError(404, "NOT_FOUND", "Parcel preset not found")

        updates = payload.model_dump(exclude_unset=True, exclude_none=True)
        if "name" in updates:
            existing = self.preset_repo.get_by_name(updates["name"])
            if existing is not None and existing.id != preset.id:
                raise AppError(
                    409, "DUPLICATE_PRESET_NAME", "A parcel preset with this name already exists"
                )

        for field, value in updates.items():
            setattr(preset, field, value)

        return self._save_unique(
            self.preset_repo,
            preset,
            "DUPLICATE_PRESET_NAME",
            "A parcel preset with this name already exists",
        )

    def list_recipient_addresses(self, *, q: str | None = None) -> list[RecipientAddress]:
        """Return saved recipient addresses matching optional search query."""
        return self.recipient_repo.list_addresses(q=q)

    def create_recipient_address(self, payload: RecipientAddressCreate) -> RecipientAddress:
        """Save a new recipient address book entry."""
        address = RecipientAddress(**payload.model_dump())
        return self.recipient_repo.save(address)
