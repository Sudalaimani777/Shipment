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


def require_permissions(
    *required: str,
    any_of: tuple[str, ...] = (),
) -> Callable[..., User]:
    """Build a FastAPI dependency enforcing that the current user holds the required permissions."""

    def _require_permissions(current_user: User = Depends(get_current_user)) -> User:
        perms = set(current_user.permissions)
        if "*" in perms:
            return current_user
        has_all = all(perm in perms for perm in required)
        has_any = True if not any_of else any(perm in perms for perm in any_of)
        if not (has_all and has_any):
            raise AppError(403, "FORBIDDEN", "Insufficient permissions")
        return current_user

    return _require_permissions
