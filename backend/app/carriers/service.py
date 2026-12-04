from app.carriers.models import CarrierConfig
from app.carriers.repository import CarrierRepository
from app.carriers.schemas import CarrierConfigUpdate
from app.core.errors import AppError


class CarrierService:
    """Business logic for reading and configuring supported shipping carriers."""

    def __init__(self, repo: CarrierRepository) -> None:
        self.repo = repo

    def list_carriers(self) -> list[CarrierConfig]:
        """Return all configured shipping carriers."""
        return self.repo.list_carriers()

    def update_carrier(self, code: str, payload: CarrierConfigUpdate) -> CarrierConfig:
        """Partially update carrier enablement or rate multiplier by carrier code."""
        carrier = self.repo.get_by_code(code)
        if carrier is None:
            raise AppError(404, "NOT_FOUND", "Carrier not found")

        updates = payload.model_dump(exclude_unset=True, exclude_none=True)
        for field, value in updates.items():
            setattr(carrier, field, value)

        return self.repo.save(carrier)
