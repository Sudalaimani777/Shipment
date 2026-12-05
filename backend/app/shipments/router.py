from datetime import date, datetime
from uuid import UUID
from fastapi import APIRouter, Body, Depends, Query, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.auth.models import User
from app.carriers.repository import CarrierRepository
from app.core.database import get_db
from app.core.deps import require_permissions
from app.shipments.models import Shipment
from app.shipments.repository import ShipmentRepository
from app.shipments.schemas import (
    AdvanceTrackingRequest,
    BookShipmentRequest,
    NewNumbersOut,
    RateQuoteOut,
    RateQuoteRequest,
    ShipmentCreate,
    ShipmentDetailOut,
    ShipmentFilterParams,
    ShipmentListOut,
    ShipmentStatsOut,
    ShipmentUpdate,
    SortDirection,
    SortField,
    StatusUpdateRequest,
)
from app.shipments.service import ShipmentService
from app.warehouses.repository import RecipientAddressRepository, WarehouseRepository

router = APIRouter(tags=["shipments"])
shipments_router = router


def get_shipment_service(db: Session = Depends(get_db)) -> ShipmentService:
    """Construct the ShipmentService with request-scoped repositories."""
    return ShipmentService(
        shipment_repo=ShipmentRepository(db),
        warehouse_repo=WarehouseRepository(db),
        recipient_repo=RecipientAddressRepository(db),
        carrier_repo=CarrierRepository(db),
    )


def get_shipment_filters(
    q: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    carrier_code: str | None = Query(default=None),
    warehouse_id: UUID | None = Query(default=None),
    date_from: date | datetime | None = Query(default=None),
    date_to: date | datetime | None = Query(default=None),
    sort_by: SortField = Query(default="created_at"),
    sort_dir: SortDirection = Query(default="desc"),
) -> ShipmentFilterParams:
    """Parse and normalize listing and export query filter parameters."""
    return ShipmentFilterParams(
        q=q,
        status=status_filter,
        carrier_code=carrier_code,
        warehouse_id=warehouse_id,
        date_from=date_from,
        date_to=date_to,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )


@router.post("/shipments/rates", response_model=list[RateQuoteOut])
def quote_rates(
    payload: RateQuoteRequest,
    _user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> list[RateQuoteOut]:
    """Quote and sort shipping rates across enabled carriers (shipments:write permission)."""
    return service.quote_rates(payload)


@router.get("/shipments", response_model=ShipmentListOut)
def list_shipments(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    filters: ShipmentFilterParams = Depends(get_shipment_filters),
    _user: User = Depends(require_permissions("shipments:read")),
    service: ShipmentService = Depends(get_shipment_service),
) -> ShipmentListOut:
    """Search, filter, sort, and paginate shipments (shipments:read permission)."""
    return service.list_shipments(filters, page=page, page_size=page_size)


@router.get("/shipments/export")
def export_shipments(
    filters: ShipmentFilterParams = Depends(get_shipment_filters),
    _user: User = Depends(require_permissions("shipments:read")),
    service: ShipmentService = Depends(get_shipment_service),
) -> StreamingResponse:
    """Stream filtered shipments as a downloadable CSV file (shipments:read permission)."""
    csv_text = service.export_shipments_csv(filters)
    return StreamingResponse(
        iter([csv_text.encode("utf-8")]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="shipments.csv"'},
    )


@router.post("/shipments", response_model=ShipmentDetailOut, status_code=status.HTTP_201_CREATED)
def create_shipment(
    payload: ShipmentCreate,
    current_user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Create a draft shipment or immediately book a label (shipments:write permission)."""
    return service.create_shipment(payload, current_user)


@router.get("/shipments/stats", response_model=ShipmentStatsOut)
def get_shipment_stats(
    _user: User = Depends(require_permissions("shipments:read")),
    service: ShipmentService = Depends(get_shipment_service),
) -> ShipmentStatsOut:
    """Return aggregate shipment counts and total charges for dashboard KPIs (shipments:read)."""
    return service.get_stats()


@router.get("/shipments/new-numbers", response_model=NewNumbersOut)
def preview_new_numbers(
    _user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> NewNumbersOut:
    """Generate preview shipment and tracking number strings (shipments:write)."""
    return service.preview_new_numbers()


@router.get("/shipments/track/{tracking_number}", response_model=ShipmentDetailOut)
def track_shipment_by_number(
    tracking_number: str,
    _user: User = Depends(require_permissions("shipments:read")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Look up a shipment and its tracking timeline by tracking number (shipments:read)."""
    return service.track_by_number(tracking_number)


@router.get("/shipments/{shipment_id}", response_model=ShipmentDetailOut)
def get_shipment(
    shipment_id: UUID,
    _user: User = Depends(require_permissions("shipments:read")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Retrieve shipment details and chronological event timeline (shipments:read permission)."""
    return service.get_shipment(shipment_id)


@router.patch("/shipments/{shipment_id}", response_model=ShipmentDetailOut)
def update_shipment(
    shipment_id: UUID,
    payload: ShipmentUpdate,
    current_user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Update a draft shipment (shipments:write permission)."""
    return service.update_shipment(shipment_id, payload, current_user)


@router.patch("/shipments/{shipment_id}/status", response_model=ShipmentDetailOut)
def update_shipment_status(
    shipment_id: UUID,
    payload: StatusUpdateRequest,
    current_user: User = Depends(
        require_permissions(any_of=("shipments:status", "shipments:write"))
    ),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Transition a shipment directly to a valid next status (shipments:status or shipments:write)."""
    return service.update_status(shipment_id, payload, current_user)


@router.delete("/shipments/{shipment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_shipment(
    shipment_id: UUID,
    _user: User = Depends(require_permissions("shipments:delete")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Response:
    """Delete a shipment and its cascaded events (shipments:delete permission)."""
    service.delete_shipment(shipment_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/shipments/{shipment_id}/book", response_model=ShipmentDetailOut)
def book_shipment(
    shipment_id: UUID,
    payload: BookShipmentRequest,
    current_user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Book a draft shipment with a selected carrier and service level (shipments:write permission)."""
    return service.book_shipment(shipment_id, payload, current_user)


@router.post("/shipments/{shipment_id}/void", response_model=ShipmentDetailOut)
def void_shipment(
    shipment_id: UUID,
    current_user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Void a draft or pre-pickup shipment and cancel it (shipments:write permission)."""
    return service.void_shipment(shipment_id, current_user)


@router.post(
    "/shipments/{shipment_id}/clone",
    response_model=ShipmentDetailOut,
    status_code=status.HTTP_201_CREATED,
)
def clone_shipment(
    shipment_id: UUID,
    current_user: User = Depends(require_permissions("shipments:write")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Clone an existing shipment into a new draft (shipments:write permission)."""
    return service.clone_shipment(shipment_id, current_user)


@router.post("/shipments/{shipment_id}/advance-tracking", response_model=ShipmentDetailOut)
def advance_tracking(
    shipment_id: UUID,
    payload: AdvanceTrackingRequest = Body(default_factory=AdvanceTrackingRequest),
    current_user: User = Depends(
        require_permissions(any_of=("shipments:status", "shipments:write"))
    ),
    service: ShipmentService = Depends(get_shipment_service),
) -> Shipment:
    """Advance simulated carrier tracking by one step (shipments:status or shipments:write)."""
    return service.advance_tracking(shipment_id, payload, current_user)


@router.get("/shipments/{shipment_id}/label.pdf")
def download_label_pdf(
    shipment_id: UUID,
    _user: User = Depends(require_permissions("shipments:read")),
    service: ShipmentService = Depends(get_shipment_service),
) -> Response:
    """Generate and return the 4x6-inch shipping label PDF (shipments:read permission)."""
    filename, pdf_bytes = service.generate_label_pdf(shipment_id)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
