import uuid
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import TYPE_CHECKING
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Integer, JSON, Numeric, String, Text, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.core.database import Base, utcnow

if TYPE_CHECKING:
    from app.documents.models import ShipmentDocument

JSONType = JSON().with_variant(JSONB(), "postgresql")


class Shipment(Base):
    """Shipment record capturing immutable address snapshots, parcel specs, and booking state."""

    __tablename__ = "shipments"
    __table_args__ = (
        CheckConstraint("weight_kg > 0", name="ck_shipments_weight_positive"),
        CheckConstraint("length_cm > 0", name="ck_shipments_length_positive"),
        CheckConstraint("width_cm > 0", name="ck_shipments_width_positive"),
        CheckConstraint("height_cm > 0", name="ck_shipments_height_positive"),
        CheckConstraint("packages_count >= 1", name="ck_shipments_packages_positive"),
        CheckConstraint("volumetric_weight_kg >= 0", name="ck_shipments_volumetric_nonneg"),
        CheckConstraint("base_charge >= 0", name="ck_shipments_base_charge_nonneg"),
        CheckConstraint("fuel_surcharge >= 0", name="ck_shipments_fuel_surcharge_nonneg"),
        CheckConstraint("insurance_fee >= 0", name="ck_shipments_insurance_fee_nonneg"),
        CheckConstraint("tax_amount >= 0", name="ck_shipments_tax_amount_nonneg"),
        CheckConstraint("subtotal_charges >= 0", name="ck_shipments_subtotal_nonneg"),
        CheckConstraint("total_charges >= 0", name="ck_shipments_total_nonneg"),
        CheckConstraint(
            "delivery_date IS NULL OR shipment_date IS NULL OR delivery_date >= shipment_date",
            name="ck_shipments_delivery_after_ship_date",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shipment_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    order_reference: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="draft", index=True)
    origin_warehouse_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("warehouses.id"),
        nullable=False,
        index=True,
    )
    origin_snapshot: Mapped[dict] = mapped_column(JSONType, nullable=False)
    recipient_snapshot: Mapped[dict] = mapped_column(JSONType, nullable=False)
    weight_kg: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    length_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    width_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    height_cm: Mapped[Decimal] = mapped_column(Numeric(8, 2), nullable=False)
    shipment_type: Mapped[str] = mapped_column(String(32), nullable=False, default="PARCEL", server_default="PARCEL")
    mode: Mapped[str] = mapped_column(String(32), nullable=False, default="ROAD", server_default="ROAD")
    priority: Mapped[str] = mapped_column(String(20), nullable=False, default="STANDARD", server_default="STANDARD")
    packages_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    volumetric_weight_kg: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    driver_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    driver_phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    shipment_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    delivery_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    base_charge: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    fuel_surcharge: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    insurance_fee: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    tax_amount: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    subtotal_charges: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    total_charges: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=Decimal("0.00"), server_default="0.00"
    )
    carrier_code: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    service_level: Mapped[str | None] = mapped_column(String(64), nullable=True)
    rate_amount: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), nullable=False, default="USD")
    tracking_number: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True, index=True)
    estimated_delivery_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id"),
        nullable=False,
    )
    booked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    voided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        index=True,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )

    events: Mapped[list["ShipmentEvent"]] = relationship(
        back_populates="shipment",
        cascade="all, delete-orphan",
        order_by="ShipmentEvent.occurred_at.asc()",
    )
    documents: Mapped[list["ShipmentDocument"]] = relationship(
        back_populates="shipment",
        cascade="all, delete-orphan",
        order_by="ShipmentDocument.created_at.asc()",
    )

    def recompute(self) -> None:
        """Recalculate volumetric weight, charge subtotal, and total charges."""
        self.volumetric_weight_kg = (
            (
                (Decimal(self.length_cm) * Decimal(self.width_cm) * Decimal(self.height_cm))
                / Decimal("5000")
            )
            * Decimal(self.packages_count or 1)
        ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        self.subtotal_charges = (
            Decimal(self.base_charge or 0)
            + Decimal(self.fuel_surcharge or 0)
            + Decimal(self.insurance_fee or 0)
        ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        tax = Decimal(self.tax_amount or 0)
        if self.subtotal_charges > 0 or tax > 0:
            self.total_charges = (self.subtotal_charges + tax).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        elif self.rate_amount is not None and Decimal(self.rate_amount) > 0:
            self.total_charges = Decimal(self.rate_amount).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
        else:
            self.total_charges = Decimal("0.00")


class ShipmentEvent(Base):
    """Audit or carrier tracking event associated with a shipment."""

    __tablename__ = "shipment_events"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    shipment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("shipments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    category: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    location: Mapped[str | None] = mapped_column(String(120), nullable=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id"),
        nullable=True,
    )
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        index=True,
    )

    shipment: Mapped[Shipment] = relationship(back_populates="events")


import app.documents.models  # noqa: E402, F401
