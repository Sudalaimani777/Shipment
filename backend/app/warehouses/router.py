from uuid import UUID
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session
from app.auth.models import User
from app.core.database import get_db
from app.core.deps import get_current_user, require_permissions
from app.warehouses.models import ParcelPreset, RecipientAddress, Warehouse
from app.warehouses.repository import (
    ParcelPresetRepository,
    RecipientAddressRepository,
    WarehouseRepository,
)
from app.warehouses.schemas import (
    ParcelPresetCreate,
    ParcelPresetOut,
    ParcelPresetUpdate,
    RecipientAddressCreate,
    RecipientAddressOut,
    WarehouseCreate,
    WarehouseOut,
    WarehouseUpdate,
)
from app.warehouses.service import WarehouseService

router = APIRouter(tags=["reference-data"])
warehouses_router = router


def get_warehouse_service(db: Session = Depends(get_db)) -> WarehouseService:
    """Construct the WarehouseService with request-scoped repositories."""
    return WarehouseService(
        warehouse_repo=WarehouseRepository(db),
        preset_repo=ParcelPresetRepository(db),
        recipient_repo=RecipientAddressRepository(db),
    )


@router.get("/warehouses", response_model=list[WarehouseOut])
def list_warehouses(
    active_only: bool = Query(default=False),
    _user: User = Depends(get_current_user),
    service: WarehouseService = Depends(get_warehouse_service),
) -> list[Warehouse]:
    """List origin warehouses (all authenticated roles)."""
    return service.list_warehouses(active_only=active_only)


@router.post("/warehouses", response_model=WarehouseOut, status_code=status.HTTP_201_CREATED)
def create_warehouse(
    payload: WarehouseCreate,
    _admin: User = Depends(require_permissions("*")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Warehouse:
    """Create a new origin warehouse (admin only)."""
    return service.create_warehouse(payload)


@router.patch("/warehouses/{warehouse_id}", response_model=WarehouseOut)
def update_warehouse(
    warehouse_id: UUID,
    payload: WarehouseUpdate,
    _admin: User = Depends(require_permissions("*")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> Warehouse:
    """Update an existing origin warehouse (admin only)."""
    return service.update_warehouse(warehouse_id, payload)


@router.get("/parcel-presets", response_model=list[ParcelPresetOut])
def list_parcel_presets(
    active_only: bool = Query(default=False),
    _user: User = Depends(get_current_user),
    service: WarehouseService = Depends(get_warehouse_service),
) -> list[ParcelPreset]:
    """List parcel dimension presets (all authenticated roles)."""
    return service.list_parcel_presets(active_only=active_only)


@router.post("/parcel-presets", response_model=ParcelPresetOut, status_code=status.HTTP_201_CREATED)
def create_parcel_preset(
    payload: ParcelPresetCreate,
    _admin: User = Depends(require_permissions("*")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> ParcelPreset:
    """Create a new parcel preset (admin only)."""
    return service.create_parcel_preset(payload)


@router.patch("/parcel-presets/{preset_id}", response_model=ParcelPresetOut)
def update_parcel_preset(
    preset_id: UUID,
    payload: ParcelPresetUpdate,
    _admin: User = Depends(require_permissions("*")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> ParcelPreset:
    """Update an existing parcel preset (admin only)."""
    return service.update_parcel_preset(preset_id, payload)


@router.get("/recipient-addresses", response_model=list[RecipientAddressOut])
def list_recipient_addresses(
    q: str | None = Query(default=None),
    _user: User = Depends(get_current_user),
    service: WarehouseService = Depends(get_warehouse_service),
) -> list[RecipientAddress]:
    """List saved recipient addresses with optional search (all authenticated roles)."""
    return service.list_recipient_addresses(q=q)


@router.post(
    "/recipient-addresses",
    response_model=RecipientAddressOut,
    status_code=status.HTTP_201_CREATED,
)
def create_recipient_address(
    payload: RecipientAddressCreate,
    _user: User = Depends(require_permissions("shipments:write")),
    service: WarehouseService = Depends(get_warehouse_service),
) -> RecipientAddress:
    """Save a recipient address book entry (shipments:write permission)."""
    return service.create_recipient_address(payload)
