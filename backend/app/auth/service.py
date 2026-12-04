from uuid import UUID
from app.auth.models import User
from app.auth.repository import UserRepository
from app.auth.schemas import LoginResponse, UserCreate, UserOut, UserUpdate
from app.core.errors import AppError
from app.core.security import create_access_token, hash_password, verify_password


class AuthService:
    """Business logic for authentication and administrative user management."""

    def __init__(self, repo: UserRepository) -> None:
        self.repo = repo

    def authenticate(self, email: str, password: str) -> LoginResponse:
        """Validate user credentials and issue a Bearer access token."""
        user = self.repo.get_by_email(email)
        if user is None or not user.is_active or not verify_password(password, user.password_hash):
            raise AppError(401, "INVALID_CREDENTIALS", "Invalid email or password")

        token = create_access_token(user.id, user.role)
        return LoginResponse(
            access_token=token,
            token_type="bearer",
            user=UserOut.model_validate(user),
        )

    def list_users(self) -> list[User]:
        """Return all portal users."""
        return self.repo.list_users()

    def create_user(self, payload: UserCreate) -> User:
        """Create a new portal user after checking email uniqueness."""
        existing = self.repo.get_by_email(payload.email)
        if existing is not None:
            raise AppError(409, "DUPLICATE_EMAIL", "A user with this email already exists")

        return self.repo.create_user(
            email=payload.email,
            full_name=payload.full_name,
            password_hash=hash_password(payload.password),
            role=payload.role,
        )

    def update_user(self, user_id: UUID, payload: UserUpdate) -> User:
        """Apply partial updates to an existing user."""
        user = self.repo.get_by_id(user_id)
        if user is None:
            raise AppError(404, "NOT_FOUND", "User not found")

        updates = payload.model_dump(exclude_unset=True, exclude_none=True)
        for field, value in updates.items():
            setattr(user, field, value)

        return self.repo.save(user)
