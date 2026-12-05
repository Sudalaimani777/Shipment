from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from app.auth.router import auth_router
from app.carriers.router import carriers_router
from app.core.config import get_settings
from app.core.database import SessionLocal, engine
from app.core.errors import register_exception_handlers
from app.documents.router import documents_router
from app.seed import seed_defaults
from app.shipments.router import shipments_router
from app.warehouses.router import warehouses_router


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Ensure default RBAC roles and portal seed data exist when tables are present."""
    db: Session | None = None
    try:
        if inspect(engine).has_table("roles"):
            db = SessionLocal()
            seed_defaults(db)
    except SQLAlchemyError:
        if db is not None:
            db.rollback()
    finally:
        if db is not None:
            db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Shipment Portal API", version="0.1.0", lifespan=lifespan)

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)
    app.include_router(auth_router, prefix="/api/v1")
    app.include_router(warehouses_router, prefix="/api/v1")
    app.include_router(carriers_router, prefix="/api/v1")
    app.include_router(shipments_router, prefix="/api/v1")
    app.include_router(documents_router, prefix="/api/v1")

    @app.get("/api/v1/health")
    def health():
        return {"status": "ok"}

    return app


app = create_app()
