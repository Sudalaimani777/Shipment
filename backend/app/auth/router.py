from uuid import UUID
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session
from app.auth.models import User
from app.auth.repository import UserRepository
from app.auth.schemas import LoginRequest, LoginResponse, UserCreate, UserOut, UserUpdate
from app.auth.service import AuthService
from app.core.database import get_db
from app.core.deps import get_current_user, require_roles

router = APIRouter(tags=["auth"])
auth_router = router


def get_auth_service(db: Session = Depends(get_db)) -> AuthService:
    """Construct the AuthService with a request-scoped UserRepository."""
    return AuthService(UserRepository(db))


@router.post("/auth/login", response_model=LoginResponse)
def login(
    payload: LoginRequest,
    service: AuthService = Depends(get_auth_service),
) -> LoginResponse:
    """Authenticate a portal user and issue a JWT access token."""
    return service.authenticate(payload.email, payload.password)


@router.get("/auth/me", response_model=UserOut)
def read_current_user(current_user: User = Depends(get_current_user)) -> User:
    """Return the currently authenticated user's profile."""
    return current_user


@router.get("/users", response_model=list[UserOut])
def list_users(
    _admin: User = Depends(require_roles("admin")),
    service: AuthService = Depends(get_auth_service),
) -> list[User]:
    """List all portal user accounts (admin only)."""
    return service.list_users()


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    _admin: User = Depends(require_roles("admin")),
    service: AuthService = Depends(get_auth_service),
) -> User:
    """Create a new portal user account (admin only)."""
    return service.create_user(payload)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: UUID,
    payload: UserUpdate,
    _admin: User = Depends(require_roles("admin")),
    service: AuthService = Depends(get_auth_service),
) -> User:
    """Update a portal user's name, role, or active status (admin only)."""
    return service.update_user(user_id, payload)
