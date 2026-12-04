from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.core.config import get_settings
from app.core.errors import error_response, register_exception_handlers


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Shipment Portal API", version="0.1.0")

    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    register_exception_handlers(app)

    @app.exception_handler(StarletteHTTPException)
    async def handle_starlette_http(_request, exc: StarletteHTTPException):
        code = "NOT_FOUND" if exc.status_code == 404 else "HTTP_ERROR"
        return error_response(exc.status_code, code, str(exc.detail))

    @app.get("/api/v1/health")
    def health():
        return {"status": "ok"}

    return app


app = create_app()
