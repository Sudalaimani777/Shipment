from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
import secrets
import string
from app.carriers.base import BookingResult, CarrierProvider, ParcelInfo, RateQuote, TrackingStep
from app.core.database import utcnow
from app.core.errors import AppError

_VOLUMETRIC_DIVISOR = Decimal("5000")
_CENT = Decimal("0.01")
_HEX_UPPER = "0123456789ABCDEF"
_ALPHANUM_UPPER = string.ascii_uppercase + string.digits


@dataclass(frozen=True)
class _ServiceTier:
    service_level: str
    base_rate: Decimal
    per_kg_rate: Decimal
    estimated_days: int


def _calculate_billable_weight(parcel: ParcelInfo) -> Decimal:
    volumetric = (parcel.length_cm * parcel.width_cm * parcel.height_cm) / _VOLUMETRIC_DIVISOR
    return max(parcel.weight_kg, volumetric)


def _format_destination(recipient: dict) -> str:
    city = (recipient.get("city") or "").strip()
    state = (recipient.get("state") or "").strip()
    country = (recipient.get("country") or "").strip()
    parts = [part for part in (city, state) if part]
    if parts:
        return ", ".join(parts)
    return country or "Destination"


class _BaseMockCarrierProvider(CarrierProvider):
    """Shared deterministic pricing, booking, and tracking state logic for mock carriers."""

    carrier_code: str
    carrier_name: str
    tracking_prefix: str
    token_alphabet: str
    token_length: int
    service_tiers: tuple[_ServiceTier, ...]

    def __init__(self) -> None:
        self._tiers = {tier.service_level: tier for tier in self.service_tiers}

    def quote_rates(
        self,
        origin: dict,
        recipient: dict,
        parcel: ParcelInfo,
        rate_multiplier: Decimal,
    ) -> list[RateQuote]:
        """Compute deterministic rate quotes sorted by ascending price."""
        del origin, recipient
        billable_weight = _calculate_billable_weight(parcel)
        now = utcnow()
        quotes = [
            RateQuote(
                carrier_code=self.carrier_code,
                carrier_name=self.carrier_name,
                service_level=tier.service_level,
                rate_amount=(
                    (tier.base_rate + tier.per_kg_rate * billable_weight) * rate_multiplier
                ).quantize(_CENT, rounding=ROUND_HALF_UP),
                currency="USD",
                estimated_days=tier.estimated_days,
                estimated_delivery_at=now + timedelta(days=tier.estimated_days),
            )
            for tier in self.service_tiers
        ]
        quotes.sort(key=lambda quote: (quote.rate_amount, quote.estimated_days, quote.service_level))
        return quotes

    def book_shipment(
        self,
        origin: dict,
        recipient: dict,
        parcel: ParcelInfo,
        service_level: str,
    ) -> BookingResult:
        """Validate the requested service level and generate a carrier-prefixed tracking number."""
        del origin, recipient, parcel
        tier = self._tiers.get(service_level)
        if tier is None:
            raise AppError(
                422,
                "INVALID_SERVICE_LEVEL",
                f"Unsupported service level '{service_level}' for {self.carrier_name}",
            )
        token = "".join(secrets.choice(self.token_alphabet) for _ in range(self.token_length))
        return BookingResult(
            tracking_number=f"{self.tracking_prefix}{token}",
            estimated_delivery_at=utcnow() + timedelta(days=tier.estimated_days),
        )

    def void_shipment(self, tracking_number: str) -> bool:
        """Confirm mock void for a non-empty tracking number."""
        return bool(tracking_number and tracking_number.strip())

    def next_tracking_event(
        self,
        current_status: str,
        tracking_number: str,
        recipient: dict,
        force_exception: bool = False,
    ) -> TrackingStep:
        """Return the next simulated tracking step or raise 409 on invalid transitions."""
        destination = _format_destination(recipient)

        if force_exception:
            if current_status not in ("in_transit", "out_for_delivery"):
                raise AppError(
                    409,
                    "INVALID_STATE_TRANSITION",
                    f"Cannot trigger tracking exception from status '{current_status}'.",
                )
            return TrackingStep(
                status="exception",
                location=f"{self.carrier_name} Transit Hub",
                description=f"Delivery exception reported for {tracking_number}; awaiting carrier resolution.",
            )

        transitions = {
            "label_created": TrackingStep(
                status="picked_up",
                location=f"{self.carrier_name} Origin Facility",
                description=f"Shipment {tracking_number} picked up by {self.carrier_name}.",
            ),
            "picked_up": TrackingStep(
                status="in_transit",
                location=f"{self.carrier_name} Regional Sort Hub",
                description=f"Package in transit toward {destination}.",
            ),
            "in_transit": TrackingStep(
                status="out_for_delivery",
                location=destination,
                description=f"Out for delivery to recipient in {destination}.",
            ),
            "out_for_delivery": TrackingStep(
                status="delivered",
                location=destination,
                description=f"Delivered to recipient at {destination}.",
            ),
            "exception": TrackingStep(
                status="in_transit",
                location=f"{self.carrier_name} Resolution Hub",
                description=f"Exception resolved; package back in transit toward {destination}.",
            ),
        }

        step = transitions.get(current_status)
        if step is None:
            raise AppError(
                409,
                "INVALID_STATE_TRANSITION",
                f"Cannot advance tracking from status '{current_status}'.",
            )
        return step


class FedExMock(_BaseMockCarrierProvider):
    """Deterministic FedEx mock carrier adapter."""

    carrier_code = "fedex"
    carrier_name = "FedEx"
    tracking_prefix = "FDX-"
    token_alphabet = _HEX_UPPER
    token_length = 12
    service_tiers = (
        _ServiceTier("FedEx Ground", Decimal("8.50"), Decimal("1.40"), 5),
        _ServiceTier("FedEx 2Day", Decimal("16.00"), Decimal("2.30"), 2),
        _ServiceTier("FedEx Priority Overnight", Decimal("28.00"), Decimal("3.60"), 1),
    )


class UPSMock(_BaseMockCarrierProvider):
    """Deterministic UPS mock carrier adapter."""

    carrier_code = "ups"
    carrier_name = "UPS"
    tracking_prefix = "1Z"
    token_alphabet = _ALPHANUM_UPPER
    token_length = 16
    service_tiers = (
        _ServiceTier("UPS Ground", Decimal("8.00"), Decimal("1.45"), 5),
        _ServiceTier("UPS 2nd Day Air", Decimal("15.50"), Decimal("2.40"), 2),
        _ServiceTier("UPS Next Day Air", Decimal("29.50"), Decimal("3.50"), 1),
    )


class DHLMock(_BaseMockCarrierProvider):
    """Deterministic DHL Express mock carrier adapter."""

    carrier_code = "dhl"
    carrier_name = "DHL Express"
    tracking_prefix = "DHL-"
    token_alphabet = string.digits
    token_length = 10
    service_tiers = (
        _ServiceTier("DHL Express Economy", Decimal("11.00"), Decimal("1.90"), 4),
        _ServiceTier("DHL Express Worldwide", Decimal("22.00"), Decimal("2.90"), 2),
        _ServiceTier("DHL Express 9:00", Decimal("34.00"), Decimal("4.10"), 1),
    )


_CARRIER_PROVIDERS: dict[str, type[_BaseMockCarrierProvider]] = {
    "fedex": FedExMock,
    "ups": UPSMock,
    "dhl": DHLMock,
}


def get_carrier_provider(code: str) -> CarrierProvider:
    """Resolve a carrier provider instance by carrier code or raise 404."""
    normalized = (code or "").strip().lower()
    provider_cls = _CARRIER_PROVIDERS.get(normalized)
    if provider_cls is None:
        raise AppError(404, "CARRIER_NOT_FOUND", f"Unknown carrier code '{code}'")
    return provider_cls()
