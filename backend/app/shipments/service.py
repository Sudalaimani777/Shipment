import copy
import csv
import io
import secrets
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID
from sqlalchemy.exc import IntegrityError
from app.auth.models import User
from app.carriers.base import ParcelInfo
from app.carriers.mocks import get_carrier_provider
from app.carriers.models import CarrierConfig
from app.carriers.repository import CarrierRepository
from app.core.config import get_settings
from app.core.database import utcnow
from app.core.errors import AppError
from app.documents.storage import remove_shipment_dir
from app.labels.pdf import render_label_pdf
from app.shipments.models import Shipment, ShipmentEvent
from app.shipments.repository import ShipmentRepository
from app.shipments.schemas import (
    AdvanceTrackingRequest,
    BookShipmentRequest,
    NewNumbersOut,
    RateQuoteOut,
    RateQuoteRequest,
    RecipientInput,
    ShipmentCreate,
    ShipmentFilterParams,
    ShipmentListOut,
    ShipmentStatsOut,
    ShipmentSummaryOut,
    ShipmentUpdate,
    StatusUpdateRequest,
)
from app.shipments.state_machine import validate_transition
from app.warehouses.models import RecipientAddress, Warehouse
from app.warehouses.repository import RecipientAddressRepository, WarehouseRepository

_CSV_COLUMNS = (
    "shipment_number",
    "order_reference",
    "status",
    "carrier_code",
    "service_level",
    "tracking_number",
    "rate_amount",
    "currency",
    "origin_code",
    "origin_city",
    "recipient_name",
    "recipient_city",
    "recipient_state",
    "recipient_postal_code",
    "recipient_country",
    "weight_kg",
    "length_cm",
    "width_cm",
    "height_cm",
    "estimated_delivery_at",
    "booked_at",
    "voided_at",
    "created_at",
)


def _snapshot_warehouse(warehouse: Warehouse) -> dict[str, Any]:
    return {
        "id": str(warehouse.id),
        "code": warehouse.code,
        "name": warehouse.name,
        "contact_name": warehouse.contact_name,
        "phone": warehouse.phone,
        "address_line1": warehouse.address_line1,
        "address_line2": warehouse.address_line2,
        "city": warehouse.city,
        "state": warehouse.state,
        "postal_code": warehouse.postal_code,
        "country": warehouse.country,
    }


def _generate_shipment_number() -> str:
    return f"SHP-{utcnow().strftime('%Y%m%d')}-{secrets.token_hex(4).upper()}"


def _generate_tracking_preview() -> str:
    return f"TRK-{utcnow().strftime('%Y%m%d')}-{secrets.token_hex(4).upper()}"


def _format_origin_location(origin_snapshot: dict[str, Any]) -> str | None:
    city = (origin_snapshot.get("city") or "").strip()
    state = (origin_snapshot.get("state") or "").strip()
    location = ", ".join(part for part in (city, state) if part)
    return location or None


def _format_iso(value: datetime | None) -> str:
    return value.isoformat() if value is not None else ""


def _parcel_from_shipment(shipment: Shipment) -> ParcelInfo:
    return ParcelInfo(
        weight_kg=shipment.weight_kg,
        length_cm=shipment.length_cm,
        width_cm=shipment.width_cm,
        height_cm=shipment.height_cm,
    )


class ShipmentService:
    """Business rules, rate shopping, lifecycle transitions, and export for shipments."""

    def __init__(
        self,
        shipment_repo: ShipmentRepository,
        warehouse_repo: WarehouseRepository,
        recipient_repo: RecipientAddressRepository,
        carrier_repo: CarrierRepository,
    ) -> None:
        self.shipment_repo = shipment_repo
        self.warehouse_repo = warehouse_repo
        self.recipient_repo = recipient_repo
        self.carrier_repo = carrier_repo

    def _require_shipment(self, shipment_id: UUID, *, with_events: bool = True) -> Shipment:
        shipment = self.shipment_repo.get_by_id(shipment_id, with_events=with_events)
        if shipment is None:
            raise AppError(404, "NOT_FOUND", "Shipment not found")
        return shipment

    def _require_active_warehouse(self, warehouse_id: UUID) -> Warehouse:
        warehouse = self.warehouse_repo.get_by_id(warehouse_id)
        if warehouse is None:
            raise AppError(404, "NOT_FOUND", "Warehouse not found")
        if not warehouse.is_active:
            raise AppError(409, "WAREHOUSE_INACTIVE", "Origin warehouse is inactive")
        return warehouse

    def _require_enabled_carrier(self, carrier_code: str) -> CarrierConfig:
        normalized = carrier_code.strip().lower()
        get_carrier_provider(normalized)
        config = self.carrier_repo.get_by_code(normalized)
        if config is None:
            raise AppError(404, "CARRIER_NOT_FOUND", f"Unknown carrier code '{carrier_code}'")
        if not config.is_enabled:
            raise AppError(
                409,
                "CARRIER_DISABLED",
                f"Carrier '{config.display_name}' is currently disabled",
            )
        return config

    def _apply_booking(
        self,
        shipment: Shipment,
        *,
        carrier_code: str,
        service_level: str,
        actor: User,
        audit_description: str,
    ) -> None:
        carrier_config = self._require_enabled_carrier(carrier_code)
        provider = get_carrier_provider(carrier_config.code)
        parcel = _parcel_from_shipment(shipment)

        quotes = provider.quote_rates(
            shipment.origin_snapshot,
            shipment.recipient_snapshot,
            parcel,
            carrier_config.rate_multiplier,
        )
        matched_quote = next((q for q in quotes if q.service_level == service_level), None)
        if matched_quote is None:
            raise AppError(
                422,
                "INVALID_SERVICE_LEVEL",
                f"Unsupported service level '{service_level}' for {carrier_config.display_name}",
            )

        booking = provider.book_shipment(
            shipment.origin_snapshot,
            shipment.recipient_snapshot,
            parcel,
            matched_quote.service_level,
        )
        now = utcnow()
        shipment.carrier_code = carrier_config.code
        shipment.service_level = matched_quote.service_level
        shipment.rate_amount = matched_quote.rate_amount
        shipment.currency = matched_quote.currency
        shipment.tracking_number = booking.tracking_number
        shipment.estimated_delivery_at = booking.estimated_delivery_at
        shipment.booked_at = now
        shipment.status = "label_created"

        shipment.events.append(
            ShipmentEvent(
                category="audit",
                status="label_created",
                description=f"{audit_description} ({carrier_config.display_name} - {matched_quote.service_level})",
                actor_user_id=actor.id,
                occurred_at=now,
            )
        )
        shipment.events.append(
            ShipmentEvent(
                category="tracking",
                status="label_created",
                location=_format_origin_location(shipment.origin_snapshot),
                description=f"Shipping label created. Tracking #{booking.tracking_number}",
                actor_user_id=actor.id,
                occurred_at=now + timedelta(microseconds=1),
            )
        )

    def _save_shipment(self, shipment: Shipment) -> Shipment:
        try:
            return self.shipment_repo.save(shipment)
        except IntegrityError as exc:
            self.shipment_repo.rollback()
            raise AppError(409, "CONFLICT", "Shipment conflicts with an existing record") from exc

    @staticmethod
    def _save_recipient_snapshot(repo: RecipientAddressRepository, recipient: RecipientInput) -> None:
        address = RecipientAddress(
            label=recipient.label,
            contact_name=recipient.contact_name,
            phone=recipient.phone,
            email=recipient.email,
            address_line1=recipient.address_line1,
            address_line2=recipient.address_line2,
            city=recipient.city,
            state=recipient.state,
            postal_code=recipient.postal_code,
            country=recipient.country,
        )
        repo.save(address)

    def quote_rates(self, payload: RateQuoteRequest) -> list[RateQuoteOut]:
        """Compute and sort rate quotes across all enabled carriers."""
        warehouse = self._require_active_warehouse(payload.origin_warehouse_id)
        origin = _snapshot_warehouse(warehouse)
        recipient = payload.recipient.model_dump()
        parcel = ParcelInfo(
            weight_kg=payload.parcel.weight_kg,
            length_cm=payload.parcel.length_cm,
            width_cm=payload.parcel.width_cm,
            height_cm=payload.parcel.height_cm,
        )

        enabled_carriers = [c for c in self.carrier_repo.list_carriers() if c.is_enabled]
        quotes = []
        for carrier in enabled_carriers:
            provider = get_carrier_provider(carrier.code)
            quotes.extend(provider.quote_rates(origin, recipient, parcel, carrier.rate_multiplier))

        quotes.sort(
            key=lambda q: (q.rate_amount, q.estimated_days, q.carrier_code, q.service_level)
        )
        return [
            RateQuoteOut(
                carrier_code=q.carrier_code,
                carrier_name=q.carrier_name,
                service_level=q.service_level,
                rate_amount=q.rate_amount,
                currency=q.currency,
                estimated_days=q.estimated_days,
                estimated_delivery_at=q.estimated_delivery_at,
            )
            for q in quotes
        ]

    def list_shipments(
        self,
        filters: ShipmentFilterParams,
        *,
        page: int,
        page_size: int,
    ) -> ShipmentListOut:
        """List paginated shipments matching search/filter criteria with status counts."""
        items, total, counts_by_status = self.shipment_repo.list_shipments(
            filters, page=page, page_size=page_size
        )
        return ShipmentListOut(
            items=[ShipmentSummaryOut.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
            counts_by_status=counts_by_status,
        )

    def export_shipments_csv(self, filters: ShipmentFilterParams) -> str:
        """Export filtered shipments as a formatted UTF-8 CSV document."""
        shipments = self.shipment_repo.list_for_export(filters)
        buffer = io.StringIO(newline="")
        writer = csv.writer(buffer)
        writer.writerow(_CSV_COLUMNS)

        for shp in shipments:
            origin = shp.origin_snapshot or {}
            recipient = shp.recipient_snapshot or {}
            writer.writerow(
                [
                    shp.shipment_number,
                    shp.order_reference or "",
                    shp.status,
                    shp.carrier_code or "",
                    shp.service_level or "",
                    shp.tracking_number or "",
                    str(shp.rate_amount) if shp.rate_amount is not None else "",
                    shp.currency,
                    origin.get("code") or "",
                    origin.get("city") or "",
                    recipient.get("contact_name") or "",
                    recipient.get("city") or "",
                    recipient.get("state") or "",
                    recipient.get("postal_code") or "",
                    recipient.get("country") or "",
                    str(shp.weight_kg),
                    str(shp.length_cm),
                    str(shp.width_cm),
                    str(shp.height_cm),
                    _format_iso(shp.estimated_delivery_at),
                    _format_iso(shp.booked_at),
                    _format_iso(shp.voided_at),
                    _format_iso(shp.created_at),
                ]
            )

        return buffer.getvalue()

    def get_stats(self) -> ShipmentStatsOut:
        """Return dashboard KPI totals across all shipments."""
        total_shipments, counts_by_status, total_charges = self.shipment_repo.get_stats()
        return ShipmentStatsOut(
            total_shipments=total_shipments,
            counts_by_status=counts_by_status,
            total_charges=total_charges,
            currency="USD",
        )

    def preview_new_numbers(self) -> NewNumbersOut:
        """Generate preview shipment and tracking number strings for the create form."""
        return NewNumbersOut(
            shipment_number=_generate_shipment_number(),
            tracking_number=_generate_tracking_preview(),
        )

    def track_by_number(self, tracking_number: str) -> Shipment:
        """Look up a shipment and its timeline by tracking number or raise 404."""
        shipment = self.shipment_repo.get_by_tracking_number(tracking_number, with_events=True)
        if shipment is None:
            raise AppError(404, "NOT_FOUND", "Shipment not found")
        return shipment

    def get_shipment(self, shipment_id: UUID) -> Shipment:
        """Fetch a shipment with its full chronological audit and tracking timeline."""
        return self._require_shipment(shipment_id, with_events=True)

    def create_shipment(self, payload: ShipmentCreate, actor: User) -> Shipment:
        """Create a draft shipment or immediately book into label_created."""
        warehouse = self._require_active_warehouse(payload.origin_warehouse_id)
        shipment = Shipment(
            shipment_number=_generate_shipment_number(),
            order_reference=payload.order_reference,
            status="draft",
            origin_warehouse_id=warehouse.id,
            origin_snapshot=_snapshot_warehouse(warehouse),
            recipient_snapshot=payload.recipient.model_dump(),
            weight_kg=payload.weight_kg,
            length_cm=payload.length_cm,
            width_cm=payload.width_cm,
            height_cm=payload.height_cm,
            shipment_type=payload.shipment_type,
            mode=payload.mode,
            priority=payload.priority,
            packages_count=payload.packages_count,
            driver_name=payload.driver_name,
            driver_phone=payload.driver_phone,
            shipment_date=payload.shipment_date,
            delivery_date=payload.delivery_date,
            base_charge=payload.base_charge,
            fuel_surcharge=payload.fuel_surcharge,
            insurance_fee=payload.insurance_fee,
            tax_amount=payload.tax_amount,
            currency="USD",
            created_by=actor.id,
        )

        if payload.book_now:
            self._apply_booking(
                shipment,
                carrier_code=payload.carrier_code or "",
                service_level=payload.service_level or "",
                actor=actor,
                audit_description="Shipment created and booked",
            )
        else:
            shipment.events.append(
                ShipmentEvent(
                    category="audit",
                    status="draft",
                    description="Shipment draft created",
                    actor_user_id=actor.id,
                    occurred_at=utcnow(),
                )
            )

        shipment.recompute()
        saved = self._save_shipment(shipment)
        if payload.save_recipient:
            self._save_recipient_snapshot(self.recipient_repo, payload.recipient)
        return saved

    def update_shipment(self, shipment_id: UUID, payload: ShipmentUpdate, actor: User) -> Shipment:
        """Update mutable fields on a draft shipment and refresh origin snapshot if warehouse changed."""
        shipment = self._require_shipment(shipment_id, with_events=True)
        if shipment.status != "draft":
            raise AppError(409, "INVALID_STATE_TRANSITION", "Only draft shipments can be updated")

        effective_shipment_date = (
            payload.shipment_date
            if "shipment_date" in payload.model_fields_set
            else shipment.shipment_date
        )
        effective_delivery_date = (
            payload.delivery_date
            if "delivery_date" in payload.model_fields_set
            else shipment.delivery_date
        )
        if (
            effective_shipment_date is not None
            and effective_delivery_date is not None
            and effective_delivery_date < effective_shipment_date
        ):
            raise AppError(
                422,
                "VALIDATION_ERROR",
                "delivery_date must be on or after shipment_date",
            )

        if (
            payload.origin_warehouse_id is not None
            and payload.origin_warehouse_id != shipment.origin_warehouse_id
        ):
            warehouse = self._require_active_warehouse(payload.origin_warehouse_id)
            shipment.origin_warehouse_id = warehouse.id
            shipment.origin_snapshot = _snapshot_warehouse(warehouse)

        for nullable_field in (
            "order_reference",
            "driver_name",
            "driver_phone",
            "shipment_date",
            "delivery_date",
        ):
            if nullable_field in payload.model_fields_set:
                setattr(shipment, nullable_field, getattr(payload, nullable_field))

        if payload.recipient is not None:
            shipment.recipient_snapshot = payload.recipient.model_dump()

        for field_name in (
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
        ):
            value = getattr(payload, field_name)
            if value is not None:
                setattr(shipment, field_name, value)

        shipment.recompute()
        shipment.events.append(
            ShipmentEvent(
                category="audit",
                status="draft",
                description="Shipment draft updated",
                actor_user_id=actor.id,
                occurred_at=utcnow(),
            )
        )
        return self._save_shipment(shipment)

    def book_shipment(
        self,
        shipment_id: UUID,
        payload: BookShipmentRequest,
        actor: User,
    ) -> Shipment:
        """Book a draft shipment with an enabled carrier and issue a tracking number."""
        shipment = self._require_shipment(shipment_id, with_events=True)
        validate_transition(shipment.status, "label_created")

        self._apply_booking(
            shipment,
            carrier_code=payload.carrier_code,
            service_level=payload.service_level,
            actor=actor,
            audit_description="Shipment booked",
        )
        shipment.recompute()
        return self._save_shipment(shipment)

    def update_status(
        self,
        shipment_id: UUID,
        payload: StatusUpdateRequest,
        actor: User,
    ) -> Shipment:
        """Transition a shipment directly to a valid next status and append a tracking event."""
        shipment = self._require_shipment(shipment_id, with_events=True)
        previous_status = shipment.status
        target_status = payload.status
        validate_transition(previous_status, target_status)

        now = utcnow()
        shipment.status = target_status
        if target_status == "cancelled" and shipment.voided_at is None:
            shipment.voided_at = now

        description = (
            payload.description
            or f"Status updated from '{previous_status}' to '{target_status}'"
        )
        shipment.events.append(
            ShipmentEvent(
                category="tracking",
                status=target_status,
                location=payload.location,
                description=description,
                actor_user_id=actor.id,
                occurred_at=now,
            )
        )
        return self._save_shipment(shipment)

    def delete_shipment(self, shipment_id: UUID) -> None:
        """Delete a shipment and its cascaded events/documents or raise 404 when missing."""
        shipment = self._require_shipment(shipment_id, with_events=False)
        self.shipment_repo.delete(shipment)
        remove_shipment_dir(shipment_id, Path(get_settings().upload_dir))

    def void_shipment(self, shipment_id: UUID, actor: User) -> Shipment:
        """Void a draft or pre-pickup booked shipment and mark it cancelled."""
        shipment = self._require_shipment(shipment_id, with_events=True)
        validate_transition(shipment.status, "cancelled")

        if shipment.status == "label_created":
            provider = get_carrier_provider(shipment.carrier_code or "")
            if not provider.void_shipment(shipment.tracking_number or ""):
                raise AppError(409, "VOID_FAILED", "Carrier rejected label cancellation")

        now = utcnow()
        shipment.status = "cancelled"
        shipment.voided_at = now
        shipment.events.append(
            ShipmentEvent(
                category="audit",
                status="cancelled",
                description="Shipment voided and cancelled",
                actor_user_id=actor.id,
                occurred_at=now,
            )
        )
        return self._save_shipment(shipment)

    def clone_shipment(self, shipment_id: UUID, actor: User) -> Shipment:
        """Clone an existing shipment into a new draft with a fresh shipment number."""
        source = self._require_shipment(shipment_id, with_events=False)
        warehouse = self.warehouse_repo.get_by_id(source.origin_warehouse_id)
        if warehouse is not None and warehouse.is_active:
            origin_snapshot = _snapshot_warehouse(warehouse)
        else:
            origin_snapshot = copy.deepcopy(source.origin_snapshot)

        cloned = Shipment(
            shipment_number=_generate_shipment_number(),
            order_reference=source.order_reference,
            status="draft",
            origin_warehouse_id=source.origin_warehouse_id,
            origin_snapshot=origin_snapshot,
            recipient_snapshot=copy.deepcopy(source.recipient_snapshot),
            weight_kg=source.weight_kg,
            length_cm=source.length_cm,
            width_cm=source.width_cm,
            height_cm=source.height_cm,
            shipment_type=source.shipment_type,
            mode=source.mode,
            priority=source.priority,
            packages_count=source.packages_count,
            driver_name=source.driver_name,
            driver_phone=source.driver_phone,
            shipment_date=source.shipment_date,
            delivery_date=source.delivery_date,
            base_charge=source.base_charge,
            fuel_surcharge=source.fuel_surcharge,
            insurance_fee=source.insurance_fee,
            tax_amount=source.tax_amount,
            currency=source.currency,
            created_by=actor.id,
        )
        cloned.recompute()
        cloned.events.append(
            ShipmentEvent(
                category="audit",
                status="draft",
                description=f"Shipment cloned from {source.shipment_number}",
                actor_user_id=actor.id,
                occurred_at=utcnow(),
            )
        )
        return self._save_shipment(cloned)

    def advance_tracking(
        self,
        shipment_id: UUID,
        payload: AdvanceTrackingRequest,
        actor: User,
    ) -> Shipment:
        """Advance simulated carrier tracking by one milestone and append a tracking event."""
        shipment = self._require_shipment(shipment_id, with_events=True)
        if (
            shipment.status in {"draft", "delivered", "cancelled"}
            or not shipment.carrier_code
            or not shipment.tracking_number
        ):
            raise AppError(
                409,
                "INVALID_STATE_TRANSITION",
                f"Cannot advance tracking from status '{shipment.status}'.",
            )

        provider = get_carrier_provider(shipment.carrier_code)
        step = provider.next_tracking_event(
            shipment.status,
            shipment.tracking_number,
            shipment.recipient_snapshot,
            force_exception=payload.force_exception,
        )
        validate_transition(shipment.status, step.status)

        shipment.status = step.status
        shipment.events.append(
            ShipmentEvent(
                category="tracking",
                status=step.status,
                location=step.location,
                description=step.description,
                actor_user_id=actor.id,
                occurred_at=utcnow(),
            )
        )
        return self._save_shipment(shipment)

    def generate_label_pdf(self, shipment_id: UUID) -> tuple[str, bytes]:
        """Render the 4x6-inch shipping label PDF for a booked shipment."""
        shipment = self._require_shipment(shipment_id, with_events=False)
        if shipment.status in {"draft", "cancelled"}:
            raise AppError(
                409,
                "INVALID_STATE_TRANSITION",
                "Shipping label is not available for draft or cancelled shipments",
            )
        pdf_bytes = render_label_pdf(shipment)
        filename = f"label-{shipment.shipment_number}.pdf"
        return filename, pdf_bytes
