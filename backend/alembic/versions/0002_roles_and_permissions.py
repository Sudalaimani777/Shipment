"""roles and permissions

Revision ID: 0002_roles_and_permissions
Revises: 0001_initial_schema
Create Date: 2026-12-05 00:00:00.000000

"""
from datetime import datetime, timezone
import json
from typing import Sequence, Union
import uuid

from alembic import context, op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0002_roles_and_permissions"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_JSON_TYPE = sa.JSON().with_variant(postgresql.JSONB(), "postgresql")

_DEFAULT_ROLE_ROWS = (
    ("ADMIN", "Administrator", ["*"]),
    (
        "MANAGER",
        "Operations Manager",
        [
            "shipments:read",
            "shipments:write",
            "shipments:delete",
            "documents:write",
            "users:read",
            "roles:read",
        ],
    ),
    (
        "DISPATCHER",
        "Dispatcher",
        ["shipments:read", "shipments:write", "documents:write"],
    ),
    ("DRIVER", "Driver", ["shipments:read", "shipments:status"]),
    ("VIEWER", "Viewer", ["shipments:read"]),
)

_UPGRADE_ROLE_MAP = (
    ("admin", "ADMIN"),
    ("operator", "DISPATCHER"),
    ("viewer", "VIEWER"),
)

_DOWNGRADE_ROLE_MAP = (
    ("ADMIN", "admin"),
    ("DISPATCHER", "operator"),
    ("VIEWER", "viewer"),
)


def upgrade() -> None:
    op.create_table(
        "roles",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("permissions", _JSON_TYPE, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_roles_code", "roles", ["code"], unique=True)

    now = datetime.now(timezone.utc)
    if context.is_offline_mode():
        roles_sql_table = sa.table(
            "roles",
            sa.column("id", sa.String()),
            sa.column("code", sa.String()),
            sa.column("name", sa.String()),
            sa.column("permissions", sa.String()),
            sa.column("created_at", sa.String()),
        )
        for code, name, permissions in _DEFAULT_ROLE_ROWS:
            role_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"shipmentportal.role.{code}"))
            op.execute(
                roles_sql_table.insert().values(
                    id=role_id,
                    code=code,
                    name=name,
                    permissions=json.dumps(permissions),
                    created_at=now.isoformat(),
                )
            )
    else:
        roles_table = sa.table(
            "roles",
            sa.column("id", sa.Uuid(as_uuid=True)),
            sa.column("code", sa.String(length=32)),
            sa.column("name", sa.String(length=80)),
            sa.column("permissions", _JSON_TYPE),
            sa.column("created_at", sa.DateTime(timezone=True)),
        )
        op.bulk_insert(
            roles_table,
            [
                {
                    "id": uuid.uuid5(uuid.NAMESPACE_DNS, f"shipmentportal.role.{code}"),
                    "code": code,
                    "name": name,
                    "permissions": permissions,
                    "created_at": now,
                }
                for code, name, permissions in _DEFAULT_ROLE_ROWS
            ],
        )

    users_table = sa.table("users", sa.column("role", sa.String(length=32)))
    for old_role, new_role in _UPGRADE_ROLE_MAP:
        op.execute(
            users_table.update()
            .where(users_table.c.role == old_role)
            .values(role=new_role)
        )

    with op.batch_alter_table("users") as batch_op:
        batch_op.alter_column(
            "role",
            existing_type=sa.String(length=20),
            type_=sa.String(length=32),
            existing_nullable=False,
        )
        batch_op.create_foreign_key(
            "fk_users_role_roles",
            "roles",
            ["role"],
            ["code"],
        )


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_constraint("fk_users_role_roles", type_="foreignkey")
        batch_op.alter_column(
            "role",
            existing_type=sa.String(length=32),
            type_=sa.String(length=20),
            existing_nullable=False,
        )

    users_table = sa.table("users", sa.column("role", sa.String(length=20)))
    for new_role, old_role in _DOWNGRADE_ROLE_MAP:
        op.execute(
            users_table.update()
            .where(users_table.c.role == new_role)
            .values(role=old_role)
        )

    op.drop_index("ix_roles_code", table_name="roles")
    op.drop_table("roles")
