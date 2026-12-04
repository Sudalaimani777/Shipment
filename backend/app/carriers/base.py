from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from pydantic import BaseModel


class AddressInfo(BaseModel):
    """Normalized address structure used by carrier provider adapters."""

    contact_name: str
    phone: str
    address_line1: str
    address_line2: str | None = None
    city: str
    state: str
    postal_code: str
    country: str = "US"


@dataclass(frozen=True)
class ParcelInfo:
    """Physical parcel weight and outer box dimensions in metric units."""

    weight_kg: Decimal
    length_cm: Decimal
    width_cm: Decimal
    height_cm: Decimal


@dataclass(frozen=True)
class RateQuote:
    """Single carrier rate quote option for a requested shipment."""

    carrier_code: str
    carrier_name: str
    service_level: str
    rate_amount: Decimal
    currency: str
    estimated_days: int
    estimated_delivery_at: datetime


@dataclass(frozen=True)
class BookingResult:
    """Carrier booking confirmation containing tracking number and ETA."""

    tracking_number: str
    estimated_delivery_at: datetime


@dataclass(frozen=True)
class TrackingStep:
    """Simulated or fetched carrier tracking milestone event."""

    status: str
    location: str
    description: str


class CarrierProvider(ABC):
    """Abstract interface isolating carrier rate, booking, void, and tracking APIs."""

    @abstractmethod
    def quote_rates(
        self,
        origin: dict,
        recipient: dict,
        parcel: ParcelInfo,
        rate_multiplier: Decimal,
    ) -> list[RateQuote]:
        """Return available rate quotes sorted deterministically."""

    @abstractmethod
    def book_shipment(
        self,
        origin: dict,
        recipient: dict,
        parcel: ParcelInfo,
        service_level: str,
    ) -> BookingResult:
        """Book a shipment for the requested service level and issue a tracking number."""

    @abstractmethod
    def void_shipment(self, tracking_number: str) -> bool:
        """Void/cancel a booked shipment label before carrier pickup."""

    @abstractmethod
    def next_tracking_event(
        self,
        current_status: str,
        tracking_number: str,
        recipient: dict,
        force_exception: bool = False,
    ) -> TrackingStep:
        """Advance shipment tracking to the next carrier milestone."""
