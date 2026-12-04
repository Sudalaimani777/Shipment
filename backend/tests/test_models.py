from decimal import Decimal
import bcrypt
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect
from app.auth.models import User
from app.carriers.models import CarrierConfig
from app.core.config import get_settings
from app.seed import seed_defaults
from app.shipments.models import Shipment, ShipmentEvent
from app.warehouses.models import ParcelPreset, Warehouse
from tests.conftest import BACKEND_ROOT


def test_seed_defaults_is_idempotent(db_session):
    seed_defaults(db_session)
    seed_defaults(db_session)

    users = db_session.query(User).all()
    assert len(users) == 3
    assert {u.role for u in users} == {"admin", "operator", "viewer"}
    assert {u.email for u in users} == {
        "admin@shipmentportal.local",
        "operator@shipmentportal.local",
        "viewer@shipmentportal.local",
    }
    admin = db_session.query(User).filter_by(email="admin@shipmentportal.local").one()
    assert admin.is_active is True
    assert admin.password_hash.startswith("$2")
    assert bcrypt.checkpw(b"Admin@123", admin.password_hash.encode("utf-8"))

    assert db_session.query(CarrierConfig).count() == 3
    assert {c.code for c in db_session.query(CarrierConfig).all()} == {"fedex", "ups", "dhl"}
    fedex = db_session.query(CarrierConfig).filter_by(code="fedex").one()
    assert fedex.rate_multiplier == Decimal("1.00")

    assert db_session.query(Warehouse).filter_by(is_default=True).count() == 1
    wh = db_session.query(Warehouse).filter_by(code="WH-MAIN").one()
    assert wh.country == "US"
    assert wh.is_default is True

    assert db_session.query(ParcelPreset).count() >= 3


def test_alembic_upgrade_creates_all_seven_tables(tmp_path):
    db_file = tmp_path / "alembic_check.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")

    engine = create_engine(db_url)
    try:
        table_names = set(inspect(engine).get_table_names())
    finally:
        engine.dispose()

    expected_tables = {
        "users",
        "warehouses",
        "recipient_addresses",
        "parcel_presets",
        "carrier_configs",
        "shipments",
        "shipment_events",
    }
    assert expected_tables.issubset(table_names)


def test_alembic_upgrade_handles_percent_encoded_database_url(tmp_path, monkeypatch, capsys):
    db_url = f"sqlite:///{(tmp_path / 'test%40db.sqlite').as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)
    get_settings.cache_clear()
    try:
        cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
        cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

        command.upgrade(cfg, "head")

        engine = create_engine(db_url)
        try:
            table_names = set(inspect(engine).get_table_names())
        finally:
            engine.dispose()

        assert {
            "users",
            "warehouses",
            "recipient_addresses",
            "parcel_presets",
            "carrier_configs",
            "shipments",
            "shipment_events",
        }.issubset(table_names)

        # Also verify offline SQL generation with percent-encoded PostgreSQL credentials (%40, %21, %25)
        monkeypatch.setenv(
            "DATABASE_URL",
            "postgresql+psycopg://user:p%40ss%21w%25rd@localhost:5432/shipment_portal",
        )
        get_settings.cache_clear()
        cfg_offline = Config(str(BACKEND_ROOT / "alembic.ini"))
        cfg_offline.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
        command.upgrade(cfg_offline, "head", sql=True)
        captured = capsys.readouterr()
        assert "CREATE TABLE shipments" in captured.out
    finally:
        get_settings.cache_clear()


def test_shipment_and_events_cascade_delete(db_session):
    seed_defaults(db_session)
    admin = db_session.query(User).filter_by(role="admin").one()
    warehouse = db_session.query(Warehouse).filter_by(is_default=True).one()

    shipment = Shipment(
        shipment_number="SHP-20261204-TEST01",
        order_reference="ORD-1001",
        status="draft",
        origin_warehouse_id=warehouse.id,
        origin_snapshot={"code": warehouse.code, "city": warehouse.city},
        recipient_snapshot={"contact_name": "Jane Doe", "city": "Austin"},
        weight_kg=Decimal("2.50"),
        length_cm=Decimal("30.00"),
        width_cm=Decimal("20.00"),
        height_cm=Decimal("15.00"),
        created_by=admin.id,
    )
    shipment.events.append(
        ShipmentEvent(
            category="audit",
            status="draft",
            description="Shipment draft created",
            actor_user_id=admin.id,
        )
    )
    db_session.add(shipment)
    db_session.commit()

    loaded = db_session.query(Shipment).filter_by(shipment_number="SHP-20261204-TEST01").one()
    assert loaded.origin_snapshot["code"] == "WH-MAIN"
    assert len(loaded.events) == 1

    db_session.delete(loaded)
    db_session.commit()
    assert db_session.query(ShipmentEvent).count() == 0
