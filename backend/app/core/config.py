from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/shipment_portal"
    test_database_url: str = "postgresql+psycopg://postgres:postgres@localhost:5432/shipment_portal_test"
    jwt_secret: str = "dev-secret-key-change-before-production-32bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    cors_origins: str = "http://localhost:5173"
    upload_dir: str = str(Path(__file__).resolve().parents[2] / "uploads")

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()
