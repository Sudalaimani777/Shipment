import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal
from uuid import UUID
from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    model_validator,
)

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _strip_required(value: str) -> str:
    stripped = value.strip()
    if not stripped:
        raise ValueError("Value must not be blank")
    return stripped


def _strip_optional(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


def _normalize_country(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    normalized = value.strip().upper()
    if len(normalized) != 2 or not normalized.isalpha():
        raise ValueError("Country must be a 2-letter ISO code")
    return normalized


def _normalize_optional_email(value: Any) -> Any:
    cleaned = _strip_optional(value)
    if cleaned is None:
        return None
    if not isinstance(cleaned, str):
        raise ValueError("Invalid email address")
    normalized = cleaned.lower()
    if len(normalized) > 255 or not _EMAIL_PATTERN.match(normalized):
        raise ValueError("Invalid email address")
    return normalized


def _normalize_lower(value: Any) -> Any:
    cleaned = _strip_optional(value)
    if isinstance(cleaned, str):
        return cleaned.lower()
    return cleaned


def _normalize_upper(value: Any) -> Any:
    cleaned = _strip_optional(value)
    if isinstance(cleaned, str):
        return cleaned.upper()
    return cleaned


def _validate_date_order(shipment_date: date | None, delivery_date: date | None) -> None:
    if shipment_date is not None and delivery_date is not None and delivery_date < shipment_date:
        raise ValueError("delivery_date must be on or after shipment_date")


RequiredText = Annotated[str, AfterValidator(_strip_required)]
OptionalText = Annotated[str | None, BeforeValidator(_strip_optional)]
CountryCode = Annotated[str, BeforeValidator(_normalize_country), Field(min_length=2, max_length=2)]
OptionalEmail = Annotated[str | None, BeforeValidator(_normalize_optional_email), Field(max_length=255)]
PositiveDecimal = Annotated[Decimal, Field(gt=Decimal("0"), max_digits=8, decimal_places=2)]
NonNegativeDecimal = Annotated[Decimal, Field(ge=Decimal("0"), max_digits=10, decimal_places=2)]
PositiveInt = Annotated[int, Field(ge=1)]

ShipmentType = Annotated[
    Literal["PARCEL", "FREIGHT", "LTL", "FTL"],
    BeforeValidator(_normalize_upper),
]
TransportMode = Annotated[
    Literal["ROAD", "AIR", "SEA", "RAIL"],
    BeforeValidator(_normalize_upper),
]
ShipmentPriority = Annotated[
    Literal["STANDARD", "EXPRESS", "URGENT"],
    BeforeValidator(_normalize_upper),
]

SortField = Literal["created_at", "rate_amount", "status"]
SortDirection = Literal["asc", "desc"]


class RateRecipientInput(BaseModel):
    """Destination details required to obtain carrier rate quotes."""

    postal_code: RequiredText = Field(min_length=1, max_length=30)
    country: CountryCode = "US"
    city: OptionalText = Field(default=None, max_length=100)
    state: OptionalText = Field(default=None, max_length=100)


class ParcelInput(BaseModel):
    """Physical parcel weight and box dimensions."""

    weight_kg: PositiveDecimal
    length_cm: PositiveDecimal
    width_cm: PositiveDecimal
    height_cm: PositiveDecimal


class RateQuoteRequest(BaseModel):
    """Payload for requesting sorted rate quotes across enabled carriers."""

    origin_warehouse_id: UUID
    recipient: RateRecipientInput
    parcel: ParcelInput


class RateQuoteOut(BaseModel):
    """Carrier rate quote returned by the rate shopping endpoint."""

    carrier_code: str
    carrier_name: str
    service_level: str
    rate_amount: Decimal
    currency: str
    estimated_days: int
    estimated_delivery_at: datetime


class RecipientInput(BaseModel):
    """Full recipient address details captured as an immutable snapshot on shipments."""

    label: OptionalText = Field(default=None, max_length=120)
    contact_name: RequiredText = Field(min_length=1, max_length=120)
    phone: RequiredText = Field(min_length=1, max_length=40)
    email: OptionalEmail = None
    address_line1: RequiredText = Field(min_length=1, max_length=255)
    address_line2: OptionalText = Field(default=None, max_length=255)
    city: RequiredText = Field(min_length=1, max_length=100)
    state: RequiredText = Field(min_length=1, max_length=100)
    postal_code: RequiredText = Field(min_length=1, max_length=30)
    country: CountryCode = "US"


class ShipmentCreate(BaseModel):
    """Payload for creating a draft shipment or immediately booking a label."""

    origin_warehouse_id: UUID
    order_reference: OptionalText = Field(default=None, max_length=80)
    recipient: RecipientInput
    weight_kg: PositiveDecimal
    length_cm: PositiveDecimal
    width_cm: PositiveDecimal
    height_cm: PositiveDecimal
    shipment_type: ShipmentType = "PARCEL"
    mode: TransportMode = "ROAD"
    priority: ShipmentPriority = "STANDARD"
    packages_count: PositiveInt = 1
    driver_name: OptionalText = Field(default=None, max_length=120)
    driver_phone: OptionalText = Field(default=None, max_length=40)
    shipment_date: date | None = None
    delivery_date: date | None = None
    base_charge: NonNegativeDecimal = Decimal("0.00")
    fuel_surcharge: NonNegativeDecimal = Decimal("0.00")
    insurance_fee: NonNegativeDecimal = Decimal("0.00")
    tax_amount: NonNegativeDecimal = Decimal("0.00")
    save_recipient: bool = False
    book_now: bool = False
    carrier_code: OptionalText = Field(default=None, max_length=32)
    service_level: OptionalText = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def validate_booking_fields(self) -> "ShipmentCreate":
        if self.carrier_code is not None:
            self.carrier_code = self.carrier_code.lower()
        if self.book_now and (not self.carrier_code or not self.service_level):
            raise ValueError("carrier_code and service_level are required when book_now is true")
        _validate_date_order(self.shipment_date, self.delivery_date)
        return self


class ShipmentUpdate(BaseModel):
    """Payload for partially updating a draft shipment."""

    origin_warehouse_id: UUID | None = None
    order_reference: OptionalText = Field(default=None, max_length=80)
    recipient: RecipientInput | None = None
    weight_kg: PositiveDecimal | None = None
    length_cm: PositiveDecimal | None = None
    width_cm: PositiveDecimal | None = None
    height_cm: PositiveDecimal | None = None
    shipment_type: ShipmentType | None = None
    mode: TransportMode | None = None
    priority: ShipmentPriority | None = None
    packages_count: PositiveInt | None = None
    driver_name: OptionalText = Field(default=None, max_length=120)
    driver_phone: OptionalText = Field(default=None, max_length=40)
    shipment_date: date | None = None
    delivery_date: date | None = None
    base_charge: NonNegativeDecimal | None = None
    fuel_surcharge: NonNegativeDecimal | None = None
    insurance_fee: NonNegativeDecimal | None = None
    tax_amount: NonNegativeDecimal | None = None

    @model_validator(mode="after")
    def reject_null_required_fields(self) -> "ShipmentUpdate":
        non_nullable = (
            "origin_warehouse_id",
            "recipient",
            "weight_kg",
            "length_cm",
            "width_cm",
            "height_cm",
            "shipment_type",
            "mode",
            "priority",
            "packages_count",
            "base_charge",
            "fuel_surcharge",
            "insurance_fee",
            "tax_amount",
        )
        for field_name in non_nullable:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"{field_name} cannot be null")
        _validate_date_order(self.shipment_date, self.delivery_date)
        return self


class BookShipmentRequest(BaseModel):
    """Payload for booking a draft shipment with a selected carrier service."""

    carrier_code: RequiredText = Field(min_length=1, max_length=32)
    service_level: RequiredText = Field(min_length=1, max_length=64)

    @model_validator(mode="after")
    def normalize_carrier_code(self) -> "BookShipmentRequest":
        self.carrier_code = self.carrier_code.lower()
        return self


class AdvanceTrackingRequest(BaseModel):
    """Optional payload for advancing simulated carrier tracking milestones."""

    force_exception: bool = False


class StatusUpdateRequest(BaseModel):
    """Payload for directly transitioning a shipment's lifecycle status."""

    status: Annotated[str, BeforeValidator(_normalize_lower), Field(min_length=1, max_length=32)]
    location: OptionalText = Field(default=None, max_length=120)
    description: OptionalText = Field(default=None, max_length=500)


class ShipmentStatsOut(BaseModel):
    """Dashboard KPI summary of shipment counts by status and total charges."""

    total_shipments: int
    counts_by_status: dict[str, int]
    total_charges: Decimal
    currency: str


class NewNumbersOut(BaseModel):
    """Preview shipment and tracking number strings for shipment creation."""

    shipment_number: str
    tracking_number: str


class ShipmentFilterParams(BaseModel):
    """Normalized filter and sorting parameters for shipment listing and CSV export."""

    q: OptionalText = None
    status: Annotated[str | None, BeforeValidator(_normalize_lower)] = None
    carrier_code: Annotated[str | None, BeforeValidator(_normalize_lower)] = None
    warehouse_id: UUID | None = None
    date_from: date | datetime | None = None
    date_to: date | datetime | None = None
    sort_by: SortField = "created_at"
    sort_dir: SortDirection = "desc"


class ShipmentEventOut(BaseModel):
    """Public representation of a shipment audit or tracking event."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shipment_id: UUID
    category: str
    status: str
    location: str | None
    description: str
    actor_user_id: UUID | None
    occurred_at: datetime


class ShipmentSummaryOut(BaseModel):
    """Summary shipment representation returned in paginated listing responses."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    shipment_number: str
    order_reference: str | None
    status: str
    origin_warehouse_id: UUID
    origin_snapshot: dict[str, Any]
    recipient_snapshot: dict[str, Any]
    weight_kg: Decimal
    length_cm: Decimal
    width_cm: Decimal
    height_cm: Decimal
    shipment_type: str
    mode: str
    priority: str
    packages_count: int
    volumetric_weight_kg: Decimal
    driver_name: str | None
    driver_phone: str | None
    shipment_date: date | None
    delivery_date: date | None
    base_charge: Decimal
    fuel_surcharge: Decimal
    insurance_fee: Decimal
    tax_amount: Decimal
    subtotal_charges: Decimal
    total_charges: Decimal
    carrier_code: str | None
    service_level: str | None
    rate_amount: Decimal | None
    currency: str
    tracking_number: str | None
    estimated_delivery_at: datetime | None
    created_by: UUID
    booked_at: datetime | None
    voided_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ShipmentDetailOut(ShipmentSummaryOut):
    """Full shipment representation including chronological audit and tracking events."""

    events: list[ShipmentEventOut]


class ShipmentListOut(BaseModel):
    """Paginated shipment listing envelope with status tab summary counts."""

    items: list[ShipmentSummaryOut]
    total: int
    page: int
    page_size: int
    counts_by_status: dict[str, int]
