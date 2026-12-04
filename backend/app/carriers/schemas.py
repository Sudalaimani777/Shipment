from datetime import datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class CarrierConfigUpdate(BaseModel):
    """Payload for updating a carrier's availability and rate multiplier."""

    is_enabled: bool | None = None
    rate_multiplier: Decimal | None = Field(
        default=None,
        gt=Decimal("0"),
        le=Decimal("10.00"),
        max_digits=5,
        decimal_places=2,
    )


class CarrierConfigOut(BaseModel):
    """Public carrier configuration representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    display_name: str
    is_enabled: bool
    rate_multiplier: Decimal
    updated_at: datetime
