from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.auth.models import User
from app.carriers.models import CarrierConfig
from app.carriers.repository import CarrierRepository
from app.carriers.schemas import CarrierConfigOut, CarrierConfigUpdate
from app.carriers.service import CarrierService
from app.core.database import get_db
from app.core.deps import get_current_user, require_permissions

router = APIRouter(tags=["carriers"])
carriers_router = router


def get_carrier_service(db: Session = Depends(get_db)) -> CarrierService:
    """Construct the CarrierService with a request-scoped CarrierRepository."""
    return CarrierService(CarrierRepository(db))


@router.get("/carriers", response_model=list[CarrierConfigOut])
def list_carriers(
    _user: User = Depends(get_current_user),
    service: CarrierService = Depends(get_carrier_service),
) -> list[CarrierConfig]:
    """List shipping carrier configurations (all authenticated roles)."""
    return service.list_carriers()


@router.patch("/carriers/{code}", response_model=CarrierConfigOut)
def update_carrier(
    code: str,
    payload: CarrierConfigUpdate,
    _admin: User = Depends(require_permissions("*")),
    service: CarrierService = Depends(get_carrier_service),
) -> CarrierConfig:
    """Update a carrier's availability or rate multiplier (admin only)."""
    return service.update_carrier(code, payload)
