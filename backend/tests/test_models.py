from datetime import date, datetime, timezone
from decimal import Decimal
import uuid
import bcrypt
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from app import main as app_main
from app.auth.models import Role, User
from app.carriers.models import CarrierConfig
from app.core.config import get_settings
from app.core.database import Base
from app.documents.models import ShipmentDocument
from app.seed import seed_defaults
from app.shipments.models import Shipment, ShipmentEvent
from app.warehouses.models import ParcelPreset, Warehouse
from tests.conftest import BACKEND_ROOT


def test_seed_defaults_is_idempotent(db_session):
    seed_defaults(db_session)
    seed_defaults(db_session)

    roles = db_session.query(Role).all()
    assert len(roles) == 5
    assert {r.code for r in roles} == {"ADMIN", "MANAGER", "DISPATCHER", "DRIVER", "VIEWER"}

    users = db_session.query(User).all()
    assert len(users) == 5
    assert {u.role for u in users} == {"ADMIN", "MANAGER", "DISPATCHER", "DRIVER", "VIEWER"}
    assert {u.email for u in users} == {
        "admin@shipmentportal.local",
        "manager@shipmentportal.local",
        "dispatcher@shipmentportal.local",
        "driver@shipmentportal.local",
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


def test_seed_defaults_creates_five_roles_and_users(db_session):
    seed_defaults(db_session)

    roles_by_code = {r.code: r for r in db_session.query(Role).all()}
    assert set(roles_by_code.keys()) == {"ADMIN", "MANAGER", "DISPATCHER", "DRIVER", "VIEWER"}
    assert roles_by_code["ADMIN"].name == "Administrator"
    assert roles_by_code["ADMIN"].permissions == ["*"]
    assert roles_by_code["MANAGER"].name == "Operations Manager"
    assert roles_by_code["MANAGER"].permissions == [
        "shipments:read",
        "shipments:write",
        "shipments:delete",
        "documents:write",
        "users:read",
        "roles:read",
    ]
    assert roles_by_code["DISPATCHER"].name == "Dispatcher"
    assert roles_by_code["DISPATCHER"].permissions == [
        "shipments:read",
        "shipments:write",
        "documents:write",
    ]
    assert roles_by_code["DRIVER"].name == "Driver"
    assert roles_by_code["DRIVER"].permissions == ["shipments:read", "shipments:status"]
    assert roles_by_code["VIEWER"].name == "Viewer"
    assert roles_by_code["VIEWER"].permissions == ["shipments:read"]

    users_by_email = {u.email: u for u in db_session.query(User).all()}
    assert set(users_by_email.keys()) == {
        "admin@shipmentportal.local",
        "manager@shipmentportal.local",
        "dispatcher@shipmentportal.local",
        "driver@shipmentportal.local",
        "viewer@shipmentportal.local",
    }
    expected_users = {
        "admin@shipmentportal.local": ("ADMIN", b"Admin@123"),
        "manager@shipmentportal.local": ("MANAGER", b"Manager@123"),
        "dispatcher@shipmentportal.local": ("DISPATCHER", b"Dispatcher@123"),
        "driver@shipmentportal.local": ("DRIVER", b"Driver@123"),
        "viewer@shipmentportal.local": ("VIEWER", b"Viewer@123"),
    }
    for email, (expected_role, plain_pw) in expected_users.items():
        user = users_by_email[email]
        assert user.role == expected_role
        assert user.role_obj is not None
        assert user.role_obj.code == expected_role
        assert user.permissions == roles_by_code[expected_role].permissions
        assert bcrypt.checkpw(plain_pw, user.password_hash.encode("utf-8"))


def test_alembic_upgrade_creates_all_seven_tables(tmp_path):
    db_file = tmp_path / "alembic_check.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "head")

    engine = create_engine(db_url)
    try:
        inspector = inspect(engine)
        table_names = set(inspector.get_table_names())
        fks = inspector.get_foreign_keys("users")
        assert any(
            fk["referred_table"] == "roles" and fk["referred_columns"] == ["code"]
            for fk in fks
        )
        with engine.connect() as conn:
            role_codes = {row[0] for row in conn.execute(text("SELECT code FROM roles")).fetchall()}
        assert role_codes == {"ADMIN", "MANAGER", "DISPATCHER", "DRIVER", "VIEWER"}
    finally:
        engine.dispose()

    expected_tables = {
        "roles",
        "users",
        "warehouses",
        "recipient_addresses",
        "parcel_presets",
        "carrier_configs",
        "shipments",
        "shipment_events",
        "shipment_documents",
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
            "roles",
            "users",
            "warehouses",
            "recipient_addresses",
            "parcel_presets",
            "carrier_configs",
            "shipments",
            "shipment_events",
            "shipment_documents",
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
        assert "CREATE TABLE roles" in captured.out
        assert "CREATE TABLE shipment_documents" in captured.out
    finally:
        get_settings.cache_clear()


def test_shipment_and_events_cascade_delete(db_session):
    seed_defaults(db_session)
    admin = db_session.query(User).filter_by(role="ADMIN").one()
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


def test_user_permissions_returns_empty_list_when_role_obj_missing():
    transient = User(email="x@y.com", full_name="X", password_hash="h", role="VIEWER")
    assert transient.permissions == []


def test_alembic_0002_migrates_legacy_roles_and_supports_downgrade(tmp_path):
    db_file = tmp_path / "alembic_0002_cycle.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "0001_initial_schema")

    engine = create_engine(db_url)
    try:
        now = datetime.now(timezone.utc)
        with engine.begin() as conn:
            for idx, (email, role) in enumerate(
                [
                    ("a@test.local", "admin"),
                    ("o@test.local", "operator"),
                    ("v@test.local", "viewer"),
                ],
                start=1,
            ):
                conn.execute(
                    text(
                        "INSERT INTO users (id, email, full_name, password_hash, role, is_active, created_at, updated_at) "
                        "VALUES (:id, :email, :full_name, :pw, :role, :active, :created, :updated)"
                    ),
                    {
                        "id": uuid.UUID(int=idx).hex,
                        "email": email,
                        "full_name": role.title(),
                        "pw": "hash",
                        "role": role,
                        "active": True,
                        "created": now.isoformat(),
                        "updated": now.isoformat(),
                    },
                )

        command.upgrade(cfg, "head")
        with engine.connect() as conn:
            upgraded = dict(conn.execute(text("SELECT email, role FROM users")).fetchall())
        assert upgraded == {
            "a@test.local": "ADMIN",
            "o@test.local": "DISPATCHER",
            "v@test.local": "VIEWER",
        }

        command.downgrade(cfg, "0001_initial_schema")
        inspector = inspect(engine)
        assert "roles" not in inspector.get_table_names()
        with engine.connect() as conn:
            downgraded = dict(conn.execute(text("SELECT email, role FROM users")).fetchall())
        assert downgraded == {
            "a@test.local": "admin",
            "o@test.local": "operator",
            "v@test.local": "viewer",
        }
    finally:
        engine.dispose()


def test_lifespan_seeds_only_when_roles_table_exists(tmp_path, monkeypatch):
    db_file = tmp_path / "lifespan.db"
    test_eng = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    TestSession = sessionmaker(bind=test_eng, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(app_main, "engine", test_eng)
    monkeypatch.setattr(app_main, "SessionLocal", TestSession)

    try:
        with TestClient(app_main.create_app()) as tc:
            assert tc.get("/api/v1/health").status_code == 200

        Base.metadata.create_all(bind=test_eng)
        with TestClient(app_main.create_app()) as tc:
            assert tc.get("/api/v1/health").status_code == 200

        with TestSession() as session:
            assert session.query(Role).count() == 5
            assert session.query(User).count() == 5
    finally:
        test_eng.dispose()


def test_lifespan_handles_unreachable_database_gracefully(monkeypatch):
    bad_engine = create_engine(
        "postgresql+psycopg://postgres:bad@127.0.0.1:59999/bad",
        connect_args={"connect_timeout": 1},
    )
    bad_session = sessionmaker(bind=bad_engine, autoflush=False, autocommit=False, expire_on_commit=False)
    monkeypatch.setattr(app_main, "engine", bad_engine)
    monkeypatch.setattr(app_main, "SessionLocal", bad_session)

    try:
        with TestClient(app_main.create_app()) as tc:
            response = tc.get("/api/v1/health")
            assert response.status_code == 200
            assert response.json() == {"status": "ok"}
    finally:
        bad_engine.dispose()


def test_lifespan_rolls_back_and_closes_session_on_seed_error(tmp_path, monkeypatch):
    db_file = tmp_path / "lifespan_seed_err.db"
    test_eng = create_engine(
        f"sqlite:///{db_file.as_posix()}",
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(bind=test_eng)
    TestSession = sessionmaker(bind=test_eng, autoflush=False, autocommit=False, expire_on_commit=False)

    events: list[str] = []

    class TrackingSession:
        def __init__(self):
            self._inner = TestSession()

        def rollback(self):
            events.append("rollback")
            self._inner.rollback()

        def close(self):
            events.append("close")
            self._inner.close()

    def failing_seed(_db):
        raise SQLAlchemyError("simulated seed failure")

    monkeypatch.setattr(app_main, "engine", test_eng)
    monkeypatch.setattr(app_main, "SessionLocal", TrackingSession)
    monkeypatch.setattr(app_main, "seed_defaults", failing_seed)

    try:
        with TestClient(app_main.create_app()) as tc:
            response = tc.get("/api/v1/health")
            assert response.status_code == 200
            assert response.json() == {"status": "ok"}
        assert events == ["rollback", "close"]
    finally:
        test_eng.dispose()


def _make_shipment(admin_id: uuid.UUID, warehouse_id: uuid.UUID, **overrides) -> Shipment:
    defaults = dict(
        shipment_number=f"SHP-20261205-{uuid.uuid4().hex[:6].upper()}",
        order_reference="ORD-2001",
        status="draft",
        origin_warehouse_id=warehouse_id,
        origin_snapshot={"code": "WH-MAIN", "city": "Chicago"},
        recipient_snapshot={"contact_name": "Jane Doe", "city": "Austin"},
        weight_kg=Decimal("2.50"),
        length_cm=Decimal("50.00"),
        width_cm=Decimal("40.00"),
        height_cm=Decimal("30.00"),
        created_by=admin_id,
    )
    defaults.update(overrides)
    return Shipment(**defaults)


def test_shipment_recompute_calculates_volumetric_and_charges():
    admin_id = uuid.uuid4()
    warehouse_id = uuid.uuid4()

    # Volumetric = (50 * 40 * 30 / 5000) * 2 = 12 * 2 = 24.00
    # Subtotal = 100.00 + 15.50 + 4.50 = 120.00; total = 120.00 + 12.00 = 132.00
    s1 = _make_shipment(
        admin_id,
        warehouse_id,
        packages_count=2,
        base_charge=Decimal("100.00"),
        fuel_surcharge=Decimal("15.50"),
        insurance_fee=Decimal("4.50"),
        tax_amount=Decimal("12.00"),
        rate_amount=Decimal("99.00"),
    )
    s1.recompute()
    assert s1.volumetric_weight_kg == Decimal("24.00")
    assert s1.subtotal_charges == Decimal("120.00")
    assert s1.total_charges == Decimal("132.00")

    # Fallback to rate_amount when itemized charges and tax are zero
    s2 = _make_shipment(
        admin_id,
        warehouse_id,
        length_cm=Decimal("30.00"),
        width_cm=Decimal("20.00"),
        height_cm=Decimal("15.00"),
        packages_count=1,
        base_charge=Decimal("0.00"),
        fuel_surcharge=Decimal("0.00"),
        insurance_fee=Decimal("0.00"),
        tax_amount=Decimal("0.00"),
        rate_amount=Decimal("45.25"),
    )
    s2.recompute()
    assert s2.volumetric_weight_kg == Decimal("1.80")
    assert s2.subtotal_charges == Decimal("0.00")
    assert s2.total_charges == Decimal("45.25")

    # Zero total when neither itemized charges nor rate_amount are positive
    s3 = _make_shipment(
        admin_id,
        warehouse_id,
        base_charge=Decimal("0.00"),
        fuel_surcharge=Decimal("0.00"),
        insurance_fee=Decimal("0.00"),
        tax_amount=Decimal("0.00"),
        rate_amount=None,
    )
    s3.recompute()
    assert s3.total_charges == Decimal("0.00")


def test_shipment_check_constraints_reject_invalid_values(db_session):
    import pytest

    seed_defaults(db_session)
    admin = db_session.query(User).filter_by(role="ADMIN").one()
    warehouse = db_session.query(Warehouse).filter_by(is_default=True).one()

    # 1. packages_count = 0 violates ck_shipments_packages_positive
    bad_packages = _make_shipment(admin.id, warehouse.id, packages_count=0)
    db_session.add(bad_packages)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # 2. base_charge < 0 violates ck_shipments_base_charge_nonneg
    bad_charge = _make_shipment(admin.id, warehouse.id, base_charge=Decimal("-1.00"))
    db_session.add(bad_charge)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # 3. delivery_date < shipment_date violates ck_shipments_delivery_after_ship_date
    bad_dates = _make_shipment(
        admin.id,
        warehouse.id,
        shipment_date=date(2026, 12, 10),
        delivery_date=date(2026, 12, 5),
    )
    db_session.add(bad_dates)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_alembic_0003_adds_shipment_columns_and_constraints(tmp_path):
    db_file = tmp_path / "alembic_0003_cycle.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "0002_roles_and_permissions")
    command.upgrade(cfg, "head")

    expected_new_cols = {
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
    }
    expected_checks = {
        "ck_shipments_weight_positive",
        "ck_shipments_length_positive",
        "ck_shipments_width_positive",
        "ck_shipments_height_positive",
        "ck_shipments_packages_positive",
        "ck_shipments_volumetric_nonneg",
        "ck_shipments_base_charge_nonneg",
        "ck_shipments_fuel_surcharge_nonneg",
        "ck_shipments_insurance_fee_nonneg",
        "ck_shipments_tax_amount_nonneg",
        "ck_shipments_subtotal_nonneg",
        "ck_shipments_total_nonneg",
        "ck_shipments_delivery_after_ship_date",
    }

    engine = create_engine(db_url)
    try:
        inspector = inspect(engine)
        cols = {c["name"] for c in inspector.get_columns("shipments")}
        assert expected_new_cols.issubset(cols)
        checks = {ck["name"] for ck in inspector.get_check_constraints("shipments")}
        assert expected_checks.issubset(checks)

        command.downgrade(cfg, "0002_roles_and_permissions")
        inspector = inspect(engine)
        cols_after_down = {c["name"] for c in inspector.get_columns("shipments")}
        assert expected_new_cols.isdisjoint(cols_after_down)
        checks_after_down = {ck["name"] for ck in inspector.get_check_constraints("shipments")}
        assert expected_checks.isdisjoint(checks_after_down)

        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        cols_reup = {c["name"] for c in inspector.get_columns("shipments")}
        assert expected_new_cols.issubset(cols_reup)
    finally:
        engine.dispose()


def test_shipment_document_cascade_delete_and_size_constraint(db_session):
    import pytest

    seed_defaults(db_session)
    admin = db_session.query(User).filter_by(role="ADMIN").one()
    warehouse = db_session.query(Warehouse).filter_by(is_default=True).one()

    shipment = _make_shipment(admin.id, warehouse.id)
    shipment.documents.append(
        ShipmentDocument(
            document_type="BOL",
            file_name="bol.pdf",
            content_type="application/pdf",
            size_bytes=512,
            storage_path=f"{uuid.uuid4()}/bol.pdf",
            uploaded_by=admin.id,
        )
    )
    db_session.add(shipment)
    db_session.commit()

    assert db_session.query(ShipmentDocument).count() == 1

    bad_doc = ShipmentDocument(
        shipment_id=shipment.id,
        document_type="OTHER",
        file_name="empty.pdf",
        content_type="application/pdf",
        size_bytes=0,
        storage_path=f"{shipment.id}/empty.pdf",
        uploaded_by=admin.id,
    )
    db_session.add(bad_doc)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    loaded = db_session.query(Shipment).filter_by(id=shipment.id).one()
    db_session.delete(loaded)
    db_session.commit()
    assert db_session.query(ShipmentDocument).count() == 0


def test_alembic_0004_creates_shipment_documents_and_supports_downgrade(tmp_path):
    db_file = tmp_path / "alembic_0004_cycle.db"
    db_url = f"sqlite:///{db_file.as_posix()}"

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "0003_shipment_enhancements")
    engine = create_engine(db_url)
    try:
        assert "shipment_documents" not in inspect(engine).get_table_names()

        command.upgrade(cfg, "head")
        inspector = inspect(engine)
        assert "shipment_documents" in inspector.get_table_names()
        cols = {c["name"] for c in inspector.get_columns("shipment_documents")}
        assert {
            "id",
            "shipment_id",
            "document_type",
            "file_name",
            "content_type",
            "size_bytes",
            "storage_path",
            "uploaded_by",
            "created_at",
        }.issubset(cols)
        checks = {ck["name"] for ck in inspector.get_check_constraints("shipment_documents")}
        assert "ck_shipment_documents_size_positive" in checks
        fks = inspector.get_foreign_keys("shipment_documents")
        assert any(fk["referred_table"] == "shipments" for fk in fks)
        assert any(fk["referred_table"] == "users" for fk in fks)

        command.downgrade(cfg, "0003_shipment_enhancements")
        assert "shipment_documents" not in inspect(engine).get_table_names()

        command.upgrade(cfg, "head")
        assert "shipment_documents" in inspect(engine).get_table_names()
    finally:
        engine.dispose()
