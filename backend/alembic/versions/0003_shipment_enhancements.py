"""shipment enhancements

Revision ID: 0003_shipment_enhancements
Revises: 0002_roles_and_permissions
Create Date: 2026-12-05 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0003_shipment_enhancements"
down_revision: Union[str, None] = "0002_roles_and_permissions"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECK_CONSTRAINTS: tuple[tuple[str, str], ...] = (
    ("ck_shipments_weight_positive", "weight_kg > 0"),
    ("ck_shipments_length_positive", "length_cm > 0"),
    ("ck_shipments_width_positive", "width_cm > 0"),
    ("ck_shipments_height_positive", "height_cm > 0"),
    ("ck_shipments_packages_positive", "packages_count >= 1"),
    ("ck_shipments_volumetric_nonneg", "volumetric_weight_kg >= 0"),
    ("ck_shipments_base_charge_nonneg", "base_charge >= 0"),
    ("ck_shipments_fuel_surcharge_nonneg", "fuel_surcharge >= 0"),
    ("ck_shipments_insurance_fee_nonneg", "insurance_fee >= 0"),
    ("ck_shipments_tax_amount_nonneg", "tax_amount >= 0"),
    ("ck_shipments_subtotal_nonneg", "subtotal_charges >= 0"),
    ("ck_shipments_total_nonneg", "total_charges >= 0"),
    (
        "ck_shipments_delivery_after_ship_date",
        "delivery_date IS NULL OR shipment_date IS NULL OR delivery_date >= shipment_date",
    ),
)

_NEW_COLUMN_NAMES: tuple[str, ...] = (
    "shipment_type",
    "mode",
    "priority",
    "packages_count",
    "volumetric_weight_kg",
    "driver_name",
    "driver_phone",
    "shipment_date",
    "delivery_date",
    "base_charge",
    "fuel_surcharge",
    "insurance_fee",
    "tax_amount",
    "subtotal_charges",
    "total_charges",
)


def _build_new_columns() -> tuple[sa.Column, ...]:
    return (
        sa.Column("shipment_type", sa.String(length=32), nullable=False, server_default="PARCEL"),
        sa.Column("mode", sa.String(length=32), nullable=False, server_default="ROAD"),
        sa.Column("priority", sa.String(length=20), nullable=False, server_default="STANDARD"),
        sa.Column("packages_count", sa.Integer(), nullable=False, server_default="1"),
        sa.Column(
            "volumetric_weight_kg",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column("driver_name", sa.String(length=120), nullable=True),
        sa.Column("driver_phone", sa.String(length=40), nullable=True),
        sa.Column("shipment_date", sa.Date(), nullable=True),
        sa.Column("delivery_date", sa.Date(), nullable=True),
        sa.Column(
            "base_charge",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column(
            "fuel_surcharge",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column(
            "insurance_fee",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column(
            "tax_amount",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column(
            "subtotal_charges",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
        sa.Column(
            "total_charges",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default="0.00",
        ),
    )


def upgrade() -> None:
    with op.batch_alter_table("shipments") as batch_op:
        for column in _build_new_columns():
            batch_op.add_column(column)
        for name, condition in _CHECK_CONSTRAINTS:
            batch_op.create_check_constraint(name, condition)


def downgrade() -> None:
    with op.batch_alter_table("shipments") as batch_op:
        for name, _ in reversed(_CHECK_CONSTRAINTS):
            batch_op.drop_constraint(name, type_="check")
        for col_name in reversed(_NEW_COLUMN_NAMES):
            batch_op.drop_column(col_name)
