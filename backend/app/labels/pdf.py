from io import BytesIO
from typing import Any
from reportlab.graphics.barcode.code128 import Code128
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas

_PAGE_WIDTH = 4 * inch
_PAGE_HEIGHT = 6 * inch
_MARGIN = 0.2 * inch
_CONTENT_LEFT = _MARGIN + 8
_CONTENT_RIGHT = _PAGE_WIDTH - _MARGIN - 8
_CONTENT_WIDTH = _CONTENT_RIGHT - _CONTENT_LEFT

_CARRIER_DISPLAY_NAMES = {
    "fedex": "FEDEX",
    "ups": "UPS",
    "dhl": "DHL EXPRESS",
}


def _format_address_lines(snapshot: dict[str, Any] | None) -> list[str]:
    addr = snapshot or {}
    lines: list[str] = []
    contact = (addr.get("contact_name") or "").strip()
    if contact:
        lines.append(contact)

    line1 = (addr.get("address_line1") or "").strip()
    if line1:
        lines.append(line1)

    line2 = (addr.get("address_line2") or "").strip()
    if line2:
        lines.append(line2)

    city = (addr.get("city") or "").strip()
    state = (addr.get("state") or "").strip()
    postal = (addr.get("postal_code") or "").strip()
    city_state = ", ".join(part for part in (city, state) if part)
    city_line = " ".join(part for part in (city_state, postal) if part)
    if city_line:
        lines.append(city_line)

    country = (addr.get("country") or "").strip()
    phone = (addr.get("phone") or "").strip()
    footer = "  |  ".join(part for part in (country, f"Tel: {phone}" if phone else "") if part)
    if footer:
        lines.append(footer)

    return lines


def _build_fitted_barcode(value: str) -> Code128:
    bar_width = 0.9
    barcode = Code128(value, barHeight=0.65 * inch, barWidth=bar_width, quiet=False)
    if barcode.width > _CONTENT_WIDTH and barcode.width > 0:
        adjusted_width = bar_width * (_CONTENT_WIDTH / barcode.width)
        barcode = Code128(value, barHeight=0.65 * inch, barWidth=adjusted_width, quiet=False)
    return barcode


def render_label_pdf(shipment: Any) -> bytes:
    """Render a stateless 4x6-inch shipping label PDF for a booked shipment."""
    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=(_PAGE_WIDTH, _PAGE_HEIGHT), pageCompression=0)

    carrier_code = (getattr(shipment, "carrier_code", None) or "").strip().lower()
    carrier_title = _CARRIER_DISPLAY_NAMES.get(carrier_code, carrier_code.upper() or "CARRIER")
    service_level = (getattr(shipment, "service_level", None) or "STANDARD").strip()
    shipment_number = (getattr(shipment, "shipment_number", None) or "").strip()
    order_reference = (getattr(shipment, "order_reference", None) or "").strip()
    tracking_number = (getattr(shipment, "tracking_number", None) or shipment_number or "PENDING").strip()

    weight_kg = getattr(shipment, "weight_kg", "")
    length_cm = getattr(shipment, "length_cm", "")
    width_cm = getattr(shipment, "width_cm", "")
    height_cm = getattr(shipment, "height_cm", "")

    pdf.setTitle(f"Shipping Label - {shipment_number or tracking_number}")

    # Outer border
    pdf.setLineWidth(1.2)
    pdf.rect(_MARGIN, _MARGIN, _PAGE_WIDTH - 2 * _MARGIN, _PAGE_HEIGHT - 2 * _MARGIN)

    # Header band: carrier + service level
    pdf.setFont("Helvetica-Bold", 15)
    pdf.drawString(_CONTENT_LEFT, _PAGE_HEIGHT - _MARGIN - 24, carrier_title)
    pdf.setFont("Helvetica-Bold", 9.5)
    pdf.drawRightString(_CONTENT_RIGHT, _PAGE_HEIGHT - _MARGIN - 22, service_level)

    header_bottom = _PAGE_HEIGHT - _MARGIN - 36
    pdf.setLineWidth(0.8)
    pdf.line(_MARGIN, header_bottom, _PAGE_WIDTH - _MARGIN, header_bottom)

    # Shipment metadata & dimensions row
    pdf.setFont("Helvetica-Bold", 8)
    pdf.drawString(_CONTENT_LEFT, header_bottom - 13, f"SHIPMENT: {shipment_number}")
    if order_reference:
        pdf.setFont("Helvetica", 8)
        pdf.drawRightString(_CONTENT_RIGHT, header_bottom - 13, f"REF: {order_reference}")

    pdf.setFont("Helvetica", 8)
    pdf.drawString(
        _CONTENT_LEFT,
        header_bottom - 26,
        f"WT: {weight_kg} kg   |   DIM: {length_cm} x {width_cm} x {height_cm} cm",
    )

    meta_bottom = header_bottom - 34
    pdf.line(_MARGIN, meta_bottom, _PAGE_WIDTH - _MARGIN, meta_bottom)

    # FROM section (origin_snapshot)
    pdf.setFont("Helvetica-Bold", 8)
    pdf.drawString(_CONTENT_LEFT, meta_bottom - 13, "FROM:")
    pdf.setFont("Helvetica", 8.5)
    y = meta_bottom - 25
    for line in _format_address_lines(getattr(shipment, "origin_snapshot", None)):
        pdf.drawString(_CONTENT_LEFT, y, line)
        y -= 11

    from_bottom = meta_bottom - 84
    pdf.line(_MARGIN, from_bottom, _PAGE_WIDTH - _MARGIN, from_bottom)

    # TO section (recipient_snapshot)
    pdf.setFont("Helvetica-Bold", 9)
    pdf.drawString(_CONTENT_LEFT, from_bottom - 15, "TO:")
    to_lines = _format_address_lines(getattr(shipment, "recipient_snapshot", None))
    y = from_bottom - 30
    for idx, line in enumerate(to_lines):
        pdf.setFont("Helvetica-Bold" if idx == 0 else "Helvetica", 11 if idx == 0 else 9.5)
        pdf.drawString(_CONTENT_LEFT, y, line)
        y -= 13

    barcode_top = _MARGIN + 116
    pdf.line(_MARGIN, barcode_top, _PAGE_WIDTH - _MARGIN, barcode_top)

    # Code128 Barcode + human-readable tracking number
    pdf.setFont("Helvetica-Bold", 8)
    pdf.drawString(_CONTENT_LEFT, barcode_top - 14, "TRACKING #:")

    barcode = _build_fitted_barcode(tracking_number)
    barcode_x = (_PAGE_WIDTH - barcode.width) / 2
    barcode.drawOn(pdf, barcode_x, _MARGIN + 30)

    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawCentredString(_PAGE_WIDTH / 2, _MARGIN + 12, tracking_number)

    pdf.showPage()
    pdf.save()
    return buffer.getvalue()
