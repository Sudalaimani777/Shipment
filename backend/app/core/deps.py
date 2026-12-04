from collections.abc import Callable
from uuid import UUID
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from app.auth.models import User
from app.auth.repository import UserRepository
from app.core.database import get_db
from app.core.errors import AppError
from app.core.security import decode_access_token

_bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    db: Session = Depends(get_db),
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> User:
    """Resolve and validate the active authenticated user from a Bearer JWT."""
    if credentials is None or credentials.scheme.lower() != "bearer" or not credentials.credentials:
        raise AppError(401, "UNAUTHORIZED", "Authentication required")

    payload = decode_access_token(credentials.credentials)
    try:
        user_id = UUID(str(payload["sub"]))
    except (KeyError, ValueError, TypeError) as exc:
        raise AppError(401, "UNAUTHORIZED", "Invalid authentication token") from exc

    user = UserRepository(db).get_by_id(user_id)
    if user is None or not user.is_active:
        raise AppError(401, "UNAUTHORIZED", "Invalid or inactive user")

    return user


def require_roles(*allowed_roles: str) -> Callable[..., User]:
    """Build a FastAPI dependency enforcing that the current user holds an allowed role."""

    def _require_roles(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise AppError(403, "FORBIDDEN", "Insufficient permissions")
        return current_user

    return _require_roles
