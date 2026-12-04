from datetime import date, datetime, time, timezone
from uuid import UUID
from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.orm import Session, selectinload
from app.shipments.models import Shipment
from app.shipments.schemas import ShipmentFilterParams
from app.shipments.state_machine import ALL_STATUSES


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _normalize_date_bound(value: date | datetime, *, is_end: bool) -> datetime:
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)
    bound_time = time.max if is_end else time.min
    return datetime.combine(value, bound_time, tzinfo=timezone.utc)


def _build_filter_conditions(
    filters: ShipmentFilterParams,
    *,
    include_status: bool = True,
) -> list[ColumnElement[bool]]:
    conditions: list[ColumnElement[bool]] = []

    if filters.q:
        pattern = f"%{_escape_like(filters.q)}%"
        conditions.append(
            or_(
                Shipment.shipment_number.ilike(pattern, escape="\\"),
                Shipment.tracking_number.ilike(pattern, escape="\\"),
                Shipment.order_reference.ilike(pattern, escape="\\"),
                Shipment.recipient_snapshot["contact_name"].as_string().ilike(pattern, escape="\\"),
                Shipment.recipient_snapshot["city"].as_string().ilike(pattern, escape="\\"),
            )
        )

    if include_status and filters.status:
        conditions.append(Shipment.status == filters.status)

    if filters.carrier_code:
        conditions.append(func.lower(Shipment.carrier_code) == filters.carrier_code)

    if filters.warehouse_id is not None:
        conditions.append(Shipment.origin_warehouse_id == filters.warehouse_id)

    if filters.date_from is not None:
        conditions.append(Shipment.created_at >= _normalize_date_bound(filters.date_from, is_end=False))

    if filters.date_to is not None:
        conditions.append(Shipment.created_at <= _normalize_date_bound(filters.date_to, is_end=True))

    return conditions


def _build_order_by(sort_by: str, sort_dir: str) -> list[ColumnElement]:
    column_map = {
        "created_at": Shipment.created_at,
        "rate_amount": Shipment.rate_amount,
        "status": Shipment.status,
    }
    target = column_map[sort_by]
    primary = target.asc() if sort_dir == "asc" else target.desc()
    if sort_by == "rate_amount":
        primary = primary.nulls_last()
    return [primary, Shipment.created_at.desc(), Shipment.id.desc()]


class ShipmentRepository:
    """Data access repository for shipments and their lifecycle events."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(self, shipment_id: UUID, *, with_events: bool = False) -> Shipment | None:
        """Fetch a shipment by ID, optionally eager-loading its ordered events."""
        stmt = select(Shipment).where(Shipment.id == shipment_id)
        if with_events:
            stmt = stmt.options(selectinload(Shipment.events))
        return self.db.scalar(stmt)

    def save(self, shipment: Shipment) -> Shipment:
        """Persist a shipment and its events, returning the refreshed record with events."""
        self.db.add(shipment)
        self.db.commit()
        loaded = self.get_by_id(shipment.id, with_events=True)
        return loaded if loaded is not None else shipment

    def rollback(self) -> None:
        """Roll back the active session transaction."""
        self.db.rollback()

    def list_shipments(
        self,
        filters: ShipmentFilterParams,
        *,
        page: int,
        page_size: int,
    ) -> tuple[list[Shipment], int, dict[str, int]]:
        """Return paginated shipments, total count, and non-status-filtered counts by status."""
        base_conditions = _build_filter_conditions(filters, include_status=False)
        counts_stmt = (
            select(Shipment.status, func.count(Shipment.id))
            .where(*base_conditions)
            .group_by(Shipment.status)
        )
        counts_by_status = {status_name: 0 for status_name in ALL_STATUSES}
        for row_status, row_count in self.db.execute(counts_stmt).all():
            if row_status in counts_by_status:
                counts_by_status[row_status] = int(row_count)

        conditions = _build_filter_conditions(filters, include_status=True)
        total = int(self.db.scalar(select(func.count(Shipment.id)).where(*conditions)) or 0)

        stmt = (
            select(Shipment)
            .where(*conditions)
            .order_by(*_build_order_by(filters.sort_by, filters.sort_dir))
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        items = list(self.db.scalars(stmt).all())
        return items, total, counts_by_status

    def list_for_export(self, filters: ShipmentFilterParams) -> list[Shipment]:
        """Return all shipments matching filters in sorted order for CSV export."""
        conditions = _build_filter_conditions(filters, include_status=True)
        stmt = (
            select(Shipment)
            .where(*conditions)
            .order_by(*_build_order_by(filters.sort_by, filters.sort_dir))
        )
        return list(self.db.scalars(stmt).all())
