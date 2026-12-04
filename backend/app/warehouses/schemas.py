import re
from datetime import datetime
from decimal import Decimal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _strip_required(value: str) -> str:
    """Strip surrounding whitespace and reject blank strings."""
    stripped = value.strip()
    if not stripped:
        raise ValueError("Value must not be blank")
    return stripped


def _strip_optional(value: str | None) -> str | None:
    """Strip optional string values and collapse blanks to None."""
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def _normalize_code(value: str) -> str:
    """Normalize a warehouse code to trimmed uppercase."""
    normalized = value.strip().upper()
    if not normalized or len(normalized) > 32:
        raise ValueError("Warehouse code must be between 1 and 32 characters")
    return normalized


def _normalize_country(value: str) -> str:
    """Normalize and validate a 2-letter ISO country code."""
    normalized = value.strip().upper()
    if len(normalized) != 2 or not normalized.isalpha():
        raise ValueError("Country must be a 2-letter ISO code")
    return normalized


def _normalize_optional_email(value: str | None) -> str | None:
    """Normalize an optional email address and validate its format if present."""
    cleaned = _strip_optional(value)
    if cleaned is None:
        return None
    normalized = cleaned.lower()
    if len(normalized) > 255 or not _EMAIL_PATTERN.match(normalized):
        raise ValueError("Invalid email address")
    return normalized


class WarehouseCreate(BaseModel):
    """Payload for creating a warehouse location."""

    code: str = Field(min_length=1, max_length=32)
    name: str = Field(min_length=1, max_length=120)
    contact_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=1, max_length=40)
    address_line1: str = Field(min_length=1, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    city: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    postal_code: str = Field(min_length=1, max_length=30)
    country: str = Field(default="US", min_length=2, max_length=2)
    is_default: bool = False
    is_active: bool = True

    @field_validator("code")
    @classmethod
    def validate_code(cls, value: str) -> str:
        return _normalize_code(value)

    @field_validator("name", "contact_name", "phone", "address_line1", "city", "state", "postal_code")
    @classmethod
    def validate_required_strings(cls, value: str) -> str:
        return _strip_required(value)

    @field_validator("address_line2")
    @classmethod
    def validate_address_line2(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        return _normalize_country(value)


class WarehouseUpdate(BaseModel):
    """Payload for partially updating a warehouse location."""

    code: str | None = Field(default=None, min_length=1, max_length=32)
    name: str | None = Field(default=None, min_length=1, max_length=120)
    contact_name: str | None = Field(default=None, min_length=1, max_length=120)
    phone: str | None = Field(default=None, min_length=1, max_length=40)
    address_line1: str | None = Field(default=None, min_length=1, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, min_length=1, max_length=100)
    state: str | None = Field(default=None, min_length=1, max_length=100)
    postal_code: str | None = Field(default=None, min_length=1, max_length=30)
    country: str | None = Field(default=None, min_length=2, max_length=2)
    is_default: bool | None = None
    is_active: bool | None = None

    @field_validator("code")
    @classmethod
    def validate_code(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_code(value)

    @field_validator("name", "contact_name", "phone", "address_line1", "city", "state", "postal_code")
    @classmethod
    def validate_required_strings(cls, value: str | None) -> str | None:
        return None if value is None else _strip_required(value)

    @field_validator("address_line2")
    @classmethod
    def validate_address_line2(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str | None) -> str | None:
        return None if value is None else _normalize_country(value)


class WarehouseOut(BaseModel):
    """Public warehouse representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str
    contact_name: str
    phone: str
    address_line1: str
    address_line2: str | None
    city: str
    state: str
    postal_code: str
    country: str
    is_default: bool
    is_active: bool
    created_at: datetime


class ParcelPresetCreate(BaseModel):
    """Payload for creating a standard parcel preset."""

    name: str = Field(min_length=1, max_length=100)
    length_cm: Decimal = Field(gt=Decimal("0"), max_digits=8, decimal_places=2)
    width_cm: Decimal = Field(gt=Decimal("0"), max_digits=8, decimal_places=2)
    height_cm: Decimal = Field(gt=Decimal("0"), max_digits=8, decimal_places=2)
    default_weight_kg: Decimal = Field(gt=Decimal("0"), max_digits=8, decimal_places=2)
    is_active: bool = True

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _strip_required(value)


class ParcelPresetUpdate(BaseModel):
    """Payload for partially updating a standard parcel preset."""

    name: str | None = Field(default=None, min_length=1, max_length=100)
    length_cm: Decimal | None = Field(default=None, gt=Decimal("0"), max_digits=8, decimal_places=2)
    width_cm: Decimal | None = Field(default=None, gt=Decimal("0"), max_digits=8, decimal_places=2)
    height_cm: Decimal | None = Field(default=None, gt=Decimal("0"), max_digits=8, decimal_places=2)
    default_weight_kg: Decimal | None = Field(default=None, gt=Decimal("0"), max_digits=8, decimal_places=2)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        return None if value is None else _strip_required(value)


class ParcelPresetOut(BaseModel):
    """Public parcel preset representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    length_cm: Decimal
    width_cm: Decimal
    height_cm: Decimal
    default_weight_kg: Decimal
    is_active: bool


class RecipientAddressCreate(BaseModel):
    """Payload for saving a recipient address book entry."""

    label: str | None = Field(default=None, max_length=120)
    contact_name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=1, max_length=40)
    email: str | None = Field(default=None, max_length=255)
    address_line1: str = Field(min_length=1, max_length=255)
    address_line2: str | None = Field(default=None, max_length=255)
    city: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    postal_code: str = Field(min_length=1, max_length=30)
    country: str = Field(default="US", min_length=2, max_length=2)

    @field_validator("label", "address_line2")
    @classmethod
    def validate_optional_strings(cls, value: str | None) -> str | None:
        return _strip_optional(value)

    @field_validator("contact_name", "phone", "address_line1", "city", "state", "postal_code")
    @classmethod
    def validate_required_strings(cls, value: str) -> str:
        return _strip_required(value)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str | None) -> str | None:
        return _normalize_optional_email(value)

    @field_validator("country")
    @classmethod
    def validate_country(cls, value: str) -> str:
        return _normalize_country(value)


class RecipientAddressOut(BaseModel):
    """Public recipient address representation."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    label: str | None
    contact_name: str
    phone: str
    email: str | None
    address_line1: str
    address_line2: str | None
    city: str
    state: str
    postal_code: str
    country: str
    created_at: datetime
