from decimal import Decimal
import re
from types import SimpleNamespace
import pytest
from app.carriers.base import AddressInfo, BookingResult, CarrierProvider, ParcelInfo, RateQuote, TrackingStep
from app.carriers.mocks import DHLMock, FedExMock, UPSMock, get_carrier_provider
from app.core.errors import AppError
from app.labels.pdf import render_label_pdf
from app.shipments.models import Shipment

_ORIGIN = {
    "contact_name": "Warehouse Operations",
    "phone": "+1-555-0100",
    "address_line1": "100 Logistics Way",
    "address_line2": "Suite 200",
    "city": "Austin",
    "state": "TX",
    "postal_code": "78701",
    "country": "US",
}

_RECIPIENT = {
    "contact_name": "Jane Doe",
    "phone": "+1-555-0199",
    "address_line1": "742 Evergreen Terrace",
    "address_line2": None,
    "city": "Springfield",
    "state": "IL",
    "postal_code": "62704",
    "country": "US",
}


def test_address_info_model_constructs():
    addr = AddressInfo(
        contact_name="Jane Doe",
        phone="+1-555-0199",
        address_line1="742 Evergreen Terrace",
        address_line2=None,
        city="Springfield",
        state="IL",
        postal_code="62704",
        country="US",
    )
    assert addr.contact_name == "Jane Doe"
    assert addr.country == "US"


@pytest.mark.parametrize(
    ("code", "expected_cls", "expected_name"),
    [
        ("fedex", FedExMock, "FedEx"),
        ("ups", UPSMock, "UPS"),
        ("dhl", DHLMock, "DHL Express"),
    ],
)
def test_get_carrier_provider_and_deterministic_quotes(code, expected_cls, expected_name):
    provider = get_carrier_provider(code)
    assert isinstance(provider, CarrierProvider)
    assert isinstance(provider, expected_cls)

    parcel = ParcelInfo(
        weight_kg=Decimal("2.50"),
        length_cm=Decimal("20.00"),
        width_cm=Decimal("15.00"),
        height_cm=Decimal("10.00"),
    )

    quotes_first = provider.quote_rates(_ORIGIN, _RECIPIENT, parcel, Decimal("1.00"))
    quotes_second = provider.quote_rates(_ORIGIN, _RECIPIENT, parcel, Decimal("1.00"))

    assert len(quotes_first) >= 2
    assert all(isinstance(q, RateQuote) for q in quotes_first)
    assert all(q.carrier_code == code for q in quotes_first)
    assert all(q.carrier_name == expected_name for q in quotes_first)
    assert all(q.currency == "USD" for q in quotes_first)
    assert [q.rate_amount for q in quotes_first] == sorted(q.rate_amount for q in quotes_first)

    # Deterministic pricing across repeated calls
    assert [(q.service_level, q.rate_amount, q.estimated_days) for q in quotes_first] == [
        (q.service_level, q.rate_amount, q.estimated_days) for q in quotes_second
    ]


@pytest.mark.parametrize("code", ["fedex", "ups", "dhl"])
def test_rate_multiplier_scales_rate_amount_accurately(code):
    provider = get_carrier_provider(code)
    parcel = ParcelInfo(
        weight_kg=Decimal("4.00"),
        length_cm=Decimal("20.00"),
        width_cm=Decimal("20.00"),
        height_cm=Decimal("10.00"),
    )

    base_quotes = provider.quote_rates(_ORIGIN, _RECIPIENT, parcel, Decimal("1.00"))
    scaled_quotes = provider.quote_rates(_ORIGIN, _RECIPIENT, parcel, Decimal("1.50"))

    for base_q, scaled_q in zip(base_quotes, scaled_quotes):
        expected = (base_q.rate_amount * Decimal("1.50")).quantize(Decimal("0.01"))
        assert abs(scaled_q.rate_amount - expected) <= Decimal("0.01")
        assert scaled_q.rate_amount > base_q.rate_amount


@pytest.mark.parametrize("code", ["fedex", "ups", "dhl"])
def test_volumetric_weight_overrides_small_actual_weight(code):
    provider = get_carrier_provider(code)

    small_parcel = ParcelInfo(
        weight_kg=Decimal("1.00"),
        length_cm=Decimal("10.00"),
        width_cm=Decimal("10.00"),
        height_cm=Decimal("10.00"),
    )
    # Volumetric weight: (50 * 40 * 30) / 5000 = 12.00 kg > 1.00 kg actual
    bulky_light_parcel = ParcelInfo(
        weight_kg=Decimal("1.00"),
        length_cm=Decimal("50.00"),
        width_cm=Decimal("40.00"),
        height_cm=Decimal("30.00"),
    )
    dense_equivalent_parcel = ParcelInfo(
        weight_kg=Decimal("12.00"),
        length_cm=Decimal("10.00"),
        width_cm=Decimal("10.00"),
        height_cm=Decimal("10.00"),
    )

    small_quotes = provider.quote_rates(_ORIGIN, _RECIPIENT, small_parcel, Decimal("1.00"))
    bulky_quotes = provider.quote_rates(_ORIGIN, _RECIPIENT, bulky_light_parcel, Decimal("1.00"))
    dense_quotes = provider.quote_rates(_ORIGIN, _RECIPIENT, dense_equivalent_parcel, Decimal("1.00"))

    assert all(b.rate_amount > s.rate_amount for b, s in zip(bulky_quotes, small_quotes))
    assert [b.rate_amount for b in bulky_quotes] == [d.rate_amount for d in dense_quotes]


@pytest.mark.parametrize(
    ("code", "tracking_pattern"),
    [
        ("fedex", r"^FDX-[0-9A-F]{12}$"),
        ("ups", r"^1Z[0-9A-Z]{16}$"),
        ("dhl", r"^DHL-[0-9A-F]{10}$"),
    ],
)
def test_book_and_void_shipment_and_reject_unknown_service_level(code, tracking_pattern):
    provider = get_carrier_provider(code)
    parcel = ParcelInfo(
        weight_kg=Decimal("2.00"),
        length_cm=Decimal("20.00"),
        width_cm=Decimal("15.00"),
        height_cm=Decimal("10.00"),
    )
    quotes = provider.quote_rates(_ORIGIN, _RECIPIENT, parcel, Decimal("1.00"))
    chosen_service = quotes[0].service_level

    booking = provider.book_shipment(_ORIGIN, _RECIPIENT, parcel, chosen_service)
    assert isinstance(booking, BookingResult)
    assert re.match(tracking_pattern, booking.tracking_number)
    assert booking.estimated_delivery_at.tzinfo is not None

    assert provider.void_shipment(booking.tracking_number) is True

    with pytest.raises(AppError) as exc_info:
        provider.book_shipment(_ORIGIN, _RECIPIENT, parcel, "NonExistent Service")
    assert exc_info.value.status_code in (400, 422)


def test_get_carrier_provider_unknown_raises_404():
    assert isinstance(get_carrier_provider("  FEDEX "), FedExMock)

    for bad_code in ("unknown", ""):
        with pytest.raises(AppError) as exc_info:
            get_carrier_provider(bad_code)
        assert exc_info.value.status_code == 404
        assert exc_info.value.code == "CARRIER_NOT_FOUND"


def test_void_shipment_rejects_empty_tracking_number():
    provider = get_carrier_provider("dhl")
    assert provider.void_shipment("") is False
    assert provider.void_shipment("   ") is False


def test_next_tracking_event_happy_path_and_exception_recovery():
    provider = get_carrier_provider("fedex")
    tracking = "FDX-1234567890AB"

    step1 = provider.next_tracking_event("label_created", tracking, _RECIPIENT)
    assert isinstance(step1, TrackingStep)
    assert step1.status == "picked_up"
    assert step1.location
    assert step1.description

    step2 = provider.next_tracking_event(step1.status, tracking, _RECIPIENT)
    assert step2.status == "in_transit"

    exc_step = provider.next_tracking_event(step2.status, tracking, _RECIPIENT, force_exception=True)
    assert exc_step.status == "exception"

    recovered_step = provider.next_tracking_event(exc_step.status, tracking, _RECIPIENT)
    assert recovered_step.status == "in_transit"

    step3 = provider.next_tracking_event(recovered_step.status, tracking, _RECIPIENT)
    assert step3.status == "out_for_delivery"

    exc_step_2 = provider.next_tracking_event(step3.status, tracking, _RECIPIENT, force_exception=True)
    assert exc_step_2.status == "exception"

    step4 = provider.next_tracking_event("out_for_delivery", tracking, _RECIPIENT)
    assert step4.status == "delivered"
    assert "Springfield" in step4.location


@pytest.mark.parametrize(
    ("status", "force_exception"),
    [
        ("draft", False),
        ("delivered", False),
        ("cancelled", False),
        ("label_created", True),
        ("picked_up", True),
        ("exception", True),
    ],
)
def test_next_tracking_event_invalid_transitions_raise_409(status, force_exception):
    provider = get_carrier_provider("ups")
    with pytest.raises(AppError) as exc_info:
        provider.next_tracking_event(status, "1Z1234567890ABCDEF", _RECIPIENT, force_exception=force_exception)
    assert exc_info.value.status_code == 409
    assert exc_info.value.code == "INVALID_STATE_TRANSITION"


def test_render_label_pdf_contains_valid_pdf_structure_and_shipment_fields():
    shipment = SimpleNamespace(
        shipment_number="SHP-20261204-0001",
        order_reference="ORD-9912",
        carrier_code="fedex",
        service_level="FedEx 2Day",
        tracking_number="FDX-A1B2C3D4E5F6",
        origin_snapshot=_ORIGIN,
        recipient_snapshot=_RECIPIENT,
        weight_kg=Decimal("3.50"),
        length_cm=Decimal("30.00"),
        width_cm=Decimal("20.00"),
        height_cm=Decimal("15.00"),
    )

    pdf_bytes = render_label_pdf(shipment)

    assert isinstance(pdf_bytes, bytes)
    assert len(pdf_bytes) > 500
    assert pdf_bytes.startswith(b"%PDF-")
    assert pdf_bytes.rstrip().endswith(b"%%EOF")

    # Ensure uncompressed PDF text is directly verifiable
    assert b"FROM:" in pdf_bytes
    assert b"TO:" in pdf_bytes
    assert b"Warehouse Operations" in pdf_bytes
    assert b"100 Logistics Way" in pdf_bytes
    assert b"Jane Doe" in pdf_bytes
    assert b"742 Evergreen Terrace" in pdf_bytes
    assert b"SHP-20261204-0001" in pdf_bytes
    assert b"FDX-A1B2C3D4E5F6" in pdf_bytes
    assert b"FedEx 2Day" in pdf_bytes
    assert b"3.50" in pdf_bytes
    assert b"30.00 x 20.00 x 15.00 cm" in pdf_bytes


def test_render_label_pdf_works_with_shipment_model_and_long_tracking_without_optional_fields():
    shipment = Shipment(
        shipment_number="SHP-20261204-0002",
        order_reference=None,
        status="label_created",
        carrier_code="ups",
        service_level="UPS Ground",
        tracking_number="1Z999AA10123456784",
        origin_snapshot={k: v for k, v in _ORIGIN.items() if k != "address_line2"},
        recipient_snapshot=_RECIPIENT,
        weight_kg=Decimal("5.00"),
        length_cm=Decimal("40.00"),
        width_cm=Decimal("30.00"),
        height_cm=Decimal("25.00"),
    )

    pdf_bytes = render_label_pdf(shipment)

    assert pdf_bytes.startswith(b"%PDF-")
    assert pdf_bytes.rstrip().endswith(b"%%EOF")
    assert b"SHP-20261204-0002" in pdf_bytes
    assert b"1Z999AA10123456784" in pdf_bytes
    assert b"UPS Ground" in pdf_bytes
    assert b"REF:" not in pdf_bytes
