import os
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool
from app.auth.models import User
from app.core.config import get_settings
from app.core.database import Base, get_db
import app.main as app_main
from app.main import create_app
from app.seed import seed_defaults
import app.warehouses.models  # noqa: F401
import app.carriers.models  # noqa: F401
import app.shipments.models  # noqa: F401
import app.documents.models  # noqa: F401

_PLACEHOLDER_MARKERS = ("YOUR_POSTGRES_PASSWORD", "REPLACE_WITH")
BACKEND_ROOT = Path(__file__).resolve().parents[1]


def _is_placeholder_url(url: str | None) -> bool:
    if not url:
        return True
    return any(marker in url for marker in _PLACEHOLDER_MARKERS)


def _create_sqlite_engine(url: str = "sqlite:///:memory:") -> Engine:
    kwargs: dict[str, object] = {"connect_args": {"check_same_thread": False}}
    if url == "sqlite:///:memory:":
        kwargs["poolclass"] = StaticPool
    engine = create_engine(url, **kwargs)

    @event.listens_for(engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def _build_test_engine() -> Engine:
    test_url = os.environ.get("TEST_DATABASE_URL") or get_settings().test_database_url
    if not _is_placeholder_url(test_url):
        if test_url == "sqlite:///:memory:":
            return _create_sqlite_engine(test_url)
        if test_url.startswith("sqlite"):
            candidate = _create_sqlite_engine(test_url)
        else:
            kwargs: dict[str, object] = {"pool_pre_ping": True}
            if test_url.startswith("postgresql"):
                kwargs["connect_args"] = {"connect_timeout": 2}
            candidate = create_engine(test_url, **kwargs)
        try:
            with candidate.connect() as conn:
                conn.execute(text("SELECT 1"))
            return candidate
        except SQLAlchemyError:
            candidate.dispose()

    return _create_sqlite_engine()


@pytest.fixture(scope="session")
def test_engine():
    engine = _build_test_engine()
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield engine
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture()
def db_session(test_engine):
    TestingSession = sessionmaker(
        bind=test_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    session = TestingSession()
    try:
        yield session
    finally:
        session.close()
        with test_engine.begin() as conn:
            if test_engine.dialect.name == "postgresql":
                for table in reversed(Base.metadata.sorted_tables):
                    conn.execute(text(f'TRUNCATE TABLE "{table.name}" RESTART IDENTITY CASCADE'))
            else:
                for table in reversed(Base.metadata.sorted_tables):
                    conn.execute(text(f'DELETE FROM "{table.name}"'))


@pytest.fixture(autouse=True)
def upload_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Provide an isolated temporary upload directory for each test."""
    target = tmp_path / "uploads"
    target.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("UPLOAD_DIR", str(target))
    get_settings.cache_clear()
    yield target
    get_settings.cache_clear()


@pytest.fixture()
def client(db_session, test_engine, monkeypatch):
    testing_session = sessionmaker(
        bind=test_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )
    monkeypatch.setattr(app_main, "engine", test_engine)
    monkeypatch.setattr(app_main, "SessionLocal", testing_session)
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(app) as tc:
        yield tc


@pytest.fixture()
def seed_users(db_session):
    """Seed default roles and users and return a role -> User mapping for all 5 roles."""
    seed_defaults(db_session)
    users = db_session.query(User).all()
    assert len(users) == 5
    return {user.role: user for user in users}


def auth_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    """Authenticate via the login endpoint and return Bearer auth headers."""
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert response.status_code == 200, f"Login failed for {email}: {response.text}"
    token = response.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
