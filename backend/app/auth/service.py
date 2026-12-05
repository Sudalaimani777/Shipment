from uuid import UUID
from app.auth.models import Role, User
from app.auth.repository import RoleRepository, UserRepository
from app.auth.schemas import LoginResponse, UserCreate, UserOut, UserUpdate
from app.core.errors import AppError
from app.core.security import create_access_token, hash_password, verify_password


class AuthService:
    """Business logic for authentication, roles, and administrative user management."""

    def __init__(self, repo: UserRepository, role_repo: RoleRepository | None = None) -> None:
        self.repo = repo
        self.role_repo = role_repo or RoleRepository(repo.db)

    def _ensure_valid_role(self, role_code: str) -> None:
        """Verify that the target role code exists in the roles table."""
        if self.role_repo.get_role_by_code(role_code) is None:
            raise AppError(422, "VALIDATION_ERROR", f"Invalid role: {role_code}")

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

    def list_roles(self) -> list[Role]:
        """Return all RBAC roles and their granted permission sets."""
        return self.role_repo.list_roles()

    def list_users(self) -> list[User]:
        """Return all portal users."""
        return self.repo.list_users()

    def create_user(self, payload: UserCreate) -> User:
        """Create a new portal user after validating role existence and email uniqueness."""
        existing = self.repo.get_by_email(payload.email)
        if existing is not None:
            raise AppError(409, "DUPLICATE_EMAIL", "A user with this email already exists")

        self._ensure_valid_role(payload.role)
        return self.repo.create_user(
            email=payload.email,
            full_name=payload.full_name,
            password_hash=hash_password(payload.password),
            role=payload.role,
        )

    def update_user(self, user_id: UUID, payload: UserUpdate) -> User:
        """Apply partial updates to an existing user after validating any role change."""
        user = self.repo.get_by_id(user_id)
        if user is None:
            raise AppError(404, "NOT_FOUND", "User not found")

        updates = payload.model_dump(exclude_unset=True, exclude_none=True)
        if "role" in updates:
            self._ensure_valid_role(updates["role"])

        for field, value in updates.items():
            setattr(user, field, value)

        return self.repo.save(user)
