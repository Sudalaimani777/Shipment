from app.core.errors import AppError

ALL_STATUSES: tuple[str, ...] = (
    "draft",
    "label_created",
    "picked_up",
    "in_transit",
    "out_for_delivery",
    "exception",
    "delivered",
    "cancelled",
)

TERMINAL_STATUSES: frozenset[str] = frozenset({"delivered", "cancelled"})

ALLOWED_TRANSITIONS: dict[str, frozenset[str]] = {
    "draft": frozenset({"label_created", "cancelled"}),
    "label_created": frozenset({"picked_up", "cancelled"}),
    "picked_up": frozenset({"in_transit"}),
    "in_transit": frozenset({"out_for_delivery", "exception"}),
    "out_for_delivery": frozenset({"delivered", "exception"}),
    "exception": frozenset({"in_transit", "delivered"}),
    "delivered": frozenset(),
    "cancelled": frozenset(),
}


def get_allowed_next_statuses(current_status: str) -> list[str]:
    """Return allowed next lifecycle statuses for the given status in canonical order."""
    allowed = ALLOWED_TRANSITIONS.get(current_status, frozenset())
    return [status for status in ALL_STATUSES if status in allowed]


def validate_transition(current_status: str, target_status: str) -> None:
    """Validate that a shipment status transition is permitted by the lifecycle state machine."""
    allowed = ALLOWED_TRANSITIONS.get(current_status)
    if allowed is None:
        raise AppError(
            409,
            "INVALID_STATE_TRANSITION",
            f"Unknown shipment status '{current_status}'.",
        )
    if target_status not in allowed:
        if current_status in TERMINAL_STATUSES:
            message = (
                f"Shipment is in terminal status '{current_status}' "
                f"and cannot transition to '{target_status}'."
            )
        elif target_status == "cancelled":
            message = f"Cannot void a shipment in status '{current_status}'."
        else:
            message = f"Invalid state transition from '{current_status}' to '{target_status}'."
        raise AppError(409, "INVALID_STATE_TRANSITION", message)
