from uuid import UUID
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.auth.models import Role, User


class RoleRepository:
    """Data access repository for RBAC role records."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def list_roles(self) -> list[Role]:
        """Return all roles ordered deterministically by creation time and code."""
        stmt = select(Role).order_by(Role.created_at.asc(), Role.code.asc())
        return list(self.db.scalars(stmt).all())

    def get_role_by_code(self, code: str) -> Role | None:
        """Fetch a role by its unique uppercase code."""
        stmt = select(Role).where(Role.code == code)
        return self.db.scalar(stmt)


class UserRepository:
    """Data access repository for portal user records."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(self, user_id: UUID) -> User | None:
        """Fetch a user by primary key UUID."""
        return self.db.get(User, user_id)

    def get_by_email(self, email: str) -> User | None:
        """Fetch a user by case-insensitive normalized email."""
        normalized = email.strip().lower()
        stmt = select(User).where(func.lower(User.email) == normalized)
        return self.db.scalar(stmt)

    def list_users(self) -> list[User]:
        """Return all users ordered deterministically by creation time and email."""
        stmt = select(User).order_by(User.created_at.asc(), User.email.asc())
        return list(self.db.scalars(stmt).all())

    def create_user(
        self,
        *,
        email: str,
        full_name: str,
        password_hash: str,
        role: str,
        is_active: bool = True,
    ) -> User:
        """Persist a new user record."""
        user = User(
            email=email,
            full_name=full_name,
            password_hash=password_hash,
            role=role,
            is_active=is_active,
        )
        return self.save(user)

    def save(self, user: User) -> User:
        """Commit changes to a user record and refresh its database state and role relationship."""
        self.db.add(user)
        self.db.commit()
        self.db.expire(user)
        self.db.refresh(user)
        return user
