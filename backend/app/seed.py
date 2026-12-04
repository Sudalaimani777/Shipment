from decimal import Decimal
import bcrypt
from sqlalchemy.orm import Session
from app.auth.models import User
from app.carriers.models import CarrierConfig
from app.core.database import SessionLocal
from app.warehouses.models import ParcelPreset, Warehouse

_DEFAULT_USERS = (
    ("admin@shipmentportal.local", "Portal Admin", "admin", "Admin@123"),
    ("operator@shipmentportal.local", "Dispatch Operator", "operator", "Operator@123"),
    ("viewer@shipmentportal.local", "Audit Viewer", "viewer", "Viewer@123"),
)

_DEFAULT_PRESETS = (
    ("Small Box", Decimal("20.00"), Decimal("15.00"), Decimal("10.00"), Decimal("1.00")),
    ("Medium Carton", Decimal("40.00"), Decimal("30.00"), Decimal("25.00"), Decimal("5.00")),
    ("Large Freight Box", Decimal("60.00"), Decimal("45.00"), Decimal("40.00"), Decimal("12.00")),
)

_DEFAULT_CARRIERS = (
    ("fedex", "FedEx"),
    ("ups", "UPS"),
    ("dhl", "DHL Express"),
)


def _hash_password(plain_password: str) -> str:
    return bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def seed_defaults(db: Session) -> None:
    """Seed default users, warehouse, parcel presets, and carrier configs idempotently."""
    for email, full_name, role, password in _DEFAULT_USERS:
        if db.query(User).filter_by(email=email).first() is None:
            db.add(
                User(
                    email=email,
                    full_name=full_name,
                    password_hash=_hash_password(password),
                    role=role,
                    is_active=True,
                )
            )

    if db.query(Warehouse).filter_by(code="WH-MAIN").first() is None:
        db.add(
            Warehouse(
                code="WH-MAIN",
                name="Main Fulfillment Center",
                contact_name="Warehouse Operations",
                phone="+1-555-0100",
                address_line1="100 Logistics Way",
                address_line2="Suite 200",
                city="Austin",
                state="TX",
                postal_code="78701",
                country="US",
                is_default=True,
                is_active=True,
            )
        )

    for name, length_cm, width_cm, height_cm, default_weight_kg in _DEFAULT_PRESETS:
        if db.query(ParcelPreset).filter_by(name=name).first() is None:
            db.add(
                ParcelPreset(
                    name=name,
                    length_cm=length_cm,
                    width_cm=width_cm,
                    height_cm=height_cm,
                    default_weight_kg=default_weight_kg,
                    is_active=True,
                )
            )

    for code, display_name in _DEFAULT_CARRIERS:
        if db.query(CarrierConfig).filter_by(code=code).first() is None:
            db.add(
                CarrierConfig(
                    code=code,
                    display_name=display_name,
                    is_enabled=True,
                    rate_multiplier=Decimal("1.00"),
                )
            )

    db.commit()


if __name__ == "__main__":
    with SessionLocal() as session:
        seed_defaults(session)
    print("Seeded default shipment portal data.")
