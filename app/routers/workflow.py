"""Read-only, tenant-scoped workflow view for a tender and its linked records."""
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    DeliveryEstimate, FinanceMovement, FinanceObligation, Membership, ProcurementOrder,
    ProcurementOrderLine, StockBatch, StockReservation, StockReservationLine, Supplier,
    SupplierOffer, SupplierOfferLine, SupplierRFQ, SupplierRFQLine, SupplierRFQSelection,
    Tender, TenderPosition, WarehouseReceipt, WarehouseReceiptLine, WarehouseShipment,
    WarehouseShipmentLine,
)
from app.permissions import Role, require_roles

router = APIRouter(prefix="/api/v1/workflow", tags=["Карточка сделки"])
READ_ROLES = (Role.DIRECTOR, Role.PROCUREMENT_MANAGER, Role.ACCOUNTING)


def _decimal(value) -> Decimal:
    return Decimal(str(value if value is not None else "0"))


def _money(value: Decimal) -> str:
    return str(value.quantize(Decimal("0.01")))


@router.get("/tenders/{tender_id}")
def tender_workflow(
    tender_id: UUID,
    actor: Membership = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_db),
):
    """Assemble linked workflow records; reading this view never advances a stage."""
    company_id = actor.company_id
    tender = db.query(Tender).filter(Tender.id == tender_id, Tender.company_id == company_id).first()
    if tender is None:
        raise HTTPException(status_code=404, detail="Тендер не найден")

    positions = db.query(TenderPosition).filter(
        TenderPosition.company_id == company_id, TenderPosition.tender_id == tender.id
    ).order_by(TenderPosition.line_number).all()
    position_ids = [row.id for row in positions]
    rfq_lines = db.query(SupplierRFQLine).filter(
        SupplierRFQLine.company_id == company_id,
        SupplierRFQLine.tender_id == tender.id,
        SupplierRFQLine.tender_position_id.in_(position_ids) if position_ids else False,
    ).order_by(SupplierRFQLine.line_number).all()
    rfq_ids = list({row.rfq_id for row in rfq_lines})
    rfqs = db.query(SupplierRFQ).filter(
        SupplierRFQ.company_id == company_id, SupplierRFQ.id.in_(rfq_ids)
    ).order_by(SupplierRFQ.created_at).all() if rfq_ids else []
    rfq_lines_by_id = {row.id: row for row in rfq_lines}
    rfq_lines_by_rfq: dict[UUID, list] = {}
    for row in rfq_lines:
        rfq_lines_by_rfq.setdefault(row.rfq_id, []).append(row)

    tender_rfq_line_ids = [row.id for row in rfq_lines]
    offer_lines = db.query(SupplierOfferLine).filter(
        SupplierOfferLine.company_id == company_id,
        SupplierOfferLine.rfq_line_id.in_(tender_rfq_line_ids) if tender_rfq_line_ids else False,
    ).all() if tender_rfq_line_ids else []
    relevant_offer_ids = list({row.offer_id for row in offer_lines})
    offers = db.query(SupplierOffer).filter(
        SupplierOffer.company_id == company_id,
        SupplierOffer.rfq_id.in_(rfq_ids),
        SupplierOffer.id.in_(relevant_offer_ids),
    ).order_by(SupplierOffer.created_at).all() if rfq_ids and relevant_offer_ids else []
    offer_lines_by_offer: dict[UUID, list] = {}
    for row in offer_lines:
        offer_lines_by_offer.setdefault(row.offer_id, []).append(row)
    supplier_ids = list({row.supplier_id for row in offers})
    suppliers = db.query(Supplier).filter(
        Supplier.company_id == company_id, Supplier.id.in_(supplier_ids)
    ).all() if supplier_ids else []
    supplier_names = {row.id: row.name for row in suppliers}
    selections = db.query(SupplierRFQSelection).filter(
        SupplierRFQSelection.company_id == company_id, SupplierRFQSelection.rfq_id.in_(rfq_ids)
    ).all() if rfq_ids else []
    selected_offer_by_line = {row.rfq_line_id: row.offer_id for row in selections}

    orders = db.query(ProcurementOrder).filter(
        ProcurementOrder.company_id == company_id, ProcurementOrder.source_rfq_id.in_(rfq_ids)
    ).order_by(ProcurementOrder.created_at).all() if rfq_ids else []
    order_ids = [row.id for row in orders]
    order_lines = db.query(ProcurementOrderLine).filter(
        ProcurementOrderLine.company_id == company_id, ProcurementOrderLine.procurement_order_id.in_(order_ids)
    ).order_by(ProcurementOrderLine.line_number).all() if order_ids else []
    order_lines_by_order: dict[UUID, list] = {}
    for row in order_lines:
        order_lines_by_order.setdefault(row.procurement_order_id, []).append(row)

    receipts = db.query(WarehouseReceipt).filter(
        WarehouseReceipt.company_id == company_id, WarehouseReceipt.procurement_order_id.in_(order_ids)
    ).order_by(WarehouseReceipt.received_at).all() if order_ids else []
    receipt_ids = [row.id for row in receipts]
    receipt_lines = db.query(WarehouseReceiptLine).filter(
        WarehouseReceiptLine.company_id == company_id, WarehouseReceiptLine.receipt_id.in_(receipt_ids)
    ).all() if receipt_ids else []
    receipt_lines_by_id = {row.id: row for row in receipt_lines}
    receipt_lines_by_order_line: dict[UUID, list] = {}
    for row in receipt_lines:
        receipt_lines_by_order_line.setdefault(row.procurement_order_line_id, []).append(row)
    batches = db.query(StockBatch).filter(
        StockBatch.company_id == company_id,
        StockBatch.receipt_line_id.in_(list(receipt_lines_by_id)) if receipt_lines_by_id else False,
    ).all()
    batches_by_receipt_line = {row.receipt_line_id: row for row in batches}
    batch_ids = [row.id for row in batches]

    reservations = db.query(StockReservation).join(
        StockReservationLine,
        (StockReservationLine.reservation_id == StockReservation.id)
        & (StockReservationLine.company_id == StockReservation.company_id),
    ).filter(
        StockReservation.company_id == company_id,
        StockReservationLine.stock_batch_id.in_(batch_ids) if batch_ids else False,
    ).distinct().order_by(StockReservation.created_at).all()
    reservation_ids = [row.id for row in reservations]
    reservation_lines = db.query(StockReservationLine).filter(
        StockReservationLine.company_id == company_id,
        StockReservationLine.reservation_id.in_(reservation_ids),
    ).all() if reservation_ids else []
    reservation_lines_by_id = {row.id: row for row in reservation_lines}
    reservation_lines_by_reservation: dict[UUID, list] = {}
    for row in reservation_lines:
        reservation_lines_by_reservation.setdefault(row.reservation_id, []).append(row)
    shipment_lines = db.query(WarehouseShipmentLine).filter(
        WarehouseShipmentLine.company_id == company_id,
        WarehouseShipmentLine.reservation_line_id.in_(list(reservation_lines_by_id)) if reservation_lines_by_id else False,
    ).all() if reservation_lines_by_id else []
    shipment_ids = list({row.shipment_id for row in shipment_lines})
    shipments = db.query(WarehouseShipment).filter(
        WarehouseShipment.company_id == company_id, WarehouseShipment.id.in_(shipment_ids)
    ).order_by(WarehouseShipment.shipped_at).all() if shipment_ids else []
    shipment_lines_by_shipment: dict[UUID, list] = {}
    for row in shipment_lines:
        shipment_lines_by_shipment.setdefault(row.shipment_id, []).append(row)
    estimate_ids = [row.delivery_estimate_id for row in shipments if row.delivery_estimate_id]
    estimates = db.query(DeliveryEstimate).filter(
        DeliveryEstimate.company_id == company_id, DeliveryEstimate.id.in_(estimate_ids)
    ).all() if estimate_ids else []
    estimates_by_id = {row.id: row for row in estimates}

    can_view_finance = actor.role in (Role.DIRECTOR.value, Role.ACCOUNTING.value)
    movements = db.query(FinanceMovement).filter(
        FinanceMovement.company_id == company_id, FinanceMovement.procurement_order_id.in_(order_ids)
    ).order_by(FinanceMovement.movement_date).all() if order_ids and can_view_finance else []
    obligations = db.query(FinanceObligation).filter(
        FinanceObligation.company_id == company_id, FinanceObligation.procurement_order_id.in_(order_ids)
    ).order_by(FinanceObligation.due_date).all() if order_ids and can_view_finance else []

    sourcing = []
    for rfq in rfqs:
        lines = rfq_lines_by_rfq.get(rfq.id, [])
        line_payloads = []
        for line in lines:
            selected_id = selected_offer_by_line.get(line.id)
            line_payloads.append({
                "id": str(line.id), "line_number": line.line_number,
                "tender_position_id": str(line.tender_position_id), "item_name": line.item_name,
                "quantity": str(line.quantity), "unit": line.unit,
                "selected_offer_id": str(selected_id) if selected_id else None,
            })
        rfq_offers = []
        for offer in offers:
            if offer.rfq_id != rfq.id:
                continue
            lines_for_offer = [row for row in offer_lines_by_offer.get(offer.id, [])
                               if row.rfq_line_id in {line.id for line in lines}]
            goods_total = sum((_decimal(row.quantity) * _decimal(row.unit_price) for row in lines_for_offer), Decimal("0"))
            declared_vat = _decimal(offer.vat_amount)
            total = goods_total + _decimal(offer.delivery_cost) + declared_vat
            rfq_offers.append({
                "id": str(offer.id), "supplier_name": supplier_names.get(offer.supplier_id, "Поставщик"),
                "review_status": offer.review_status, "is_current": offer.is_current,
                "version_no": offer.version_no, "goods_total": _money(goods_total),
                "delivery_cost": _money(_decimal(offer.delivery_cost)),
                "declared_vat": _money(declared_vat) if offer.vat_amount is not None else None,
                "total_with_declared_delivery_and_vat": _money(total),
                "vat_is_fully_known": offer.vat_amount is not None or offer.vat_treatment == "no_vat",
                "lines": [{"rfq_line_id": str(row.rfq_line_id), "item_name": row.offered_item_name,
                           "quantity": str(row.quantity), "unit": row.unit, "unit_price": str(row.unit_price),
                           "specification_match": row.specification_match} for row in lines_for_offer],
            })
        sourcing.append({
            "id": str(rfq.id), "rfq_number": rfq.rfq_number, "title": rfq.title,
            "status": rfq.status, "created_at": rfq.created_at.isoformat(), "lines": line_payloads,
            "offers": rfq_offers,
        })

    procurement = []
    for order in orders:
        line_payloads = []
        for line in order_lines_by_order.get(order.id, []):
            received_rows = receipt_lines_by_order_line.get(line.id, [])
            line_payloads.append({
                "id": str(line.id), "item_name": line.item_name, "quantity": str(line.quantity),
                "unit": line.unit, "unit_price": str(line.unit_price), "line_total": str(line.line_total),
                "received_quantity": str(sum((_decimal(row.received_quantity) for row in received_rows), Decimal("0"))),
                "accepted_quantity": str(sum((_decimal(row.accepted_quantity) for row in received_rows), Decimal("0"))),
                "defective_quantity": str(sum((_decimal(row.defective_quantity) for row in received_rows), Decimal("0"))),
            })
        procurement.append({
            "id": str(order.id), "order_number": order.order_number,
            "source_rfq_id": str(order.source_rfq_id), "supplier_name": order.supplier_name,
            "status": order.status, "total_amount": str(order.total_amount),
            "created_at": order.created_at.isoformat(), "authorized_at": order.authorized_at.isoformat() if order.authorized_at else None,
            "lines": line_payloads,
        })

    receipt_payloads = []
    for receipt in receipts:
        child_lines = [row for row in receipt_lines if row.receipt_id == receipt.id]
        receipt_payloads.append({
            "id": str(receipt.id), "receipt_number": receipt.receipt_number,
            "procurement_order_id": str(receipt.procurement_order_id), "status": receipt.status,
            "received_at": receipt.received_at.isoformat(),
            "lines": [{
                "item_name": next((line.item_name for line in order_lines if line.id == row.procurement_order_line_id), "Позиция"),
                "received_quantity": str(row.received_quantity), "accepted_quantity": str(row.accepted_quantity),
                "defective_quantity": str(row.defective_quantity),
                "batch_number": batches_by_receipt_line[row.id].batch_number if row.id in batches_by_receipt_line else None,
            } for row in child_lines],
        })

    reservation_payloads = []
    for reservation in reservations:
        reservation_payloads.append({
            "id": str(reservation.id), "reference": reservation.reference,
            "reason": reservation.reason, "status": reservation.status,
            "created_at": reservation.created_at.isoformat(),
            "lines": [{
                "id": str(line.id), "batch_number": next((batch.batch_number for batch in batches if batch.id == line.stock_batch_id), "Партия"),
                "quantity": str(line.quantity), "quantity_shipped": str(line.quantity_shipped),
                "quantity_remaining": str(_decimal(line.quantity) - _decimal(line.quantity_shipped)),
            } for line in reservation_lines_by_reservation.get(reservation.id, [])],
        })

    shipment_payloads = []
    for shipment in shipments:
        estimate = estimates_by_id.get(shipment.delivery_estimate_id)
        shipment_payloads.append({
            "id": str(shipment.id), "shipment_number": shipment.shipment_number,
            "reservation_id": str(shipment.reservation_id), "destination": shipment.destination,
            "carrier": shipment.carrier, "status": shipment.status,
            "shipped_at": shipment.shipped_at.isoformat(),
            "lines": [{"item_name": row.item_name, "batch_number": row.batch_number, "quantity": str(row.quantity)}
                      for row in shipment_lines_by_shipment.get(shipment.id, [])],
            "delivery": ({"origin": estimate.origin, "destination": estimate.destination,
                          "selected_option_index": estimate.selected_option_index,
                          "planned_cost": str(shipment.planned_delivery_cost) if shipment.planned_delivery_cost is not None else None,
                          "actual_cost": str(shipment.actual_delivery_cost) if shipment.actual_delivery_cost is not None else None}
                         if estimate else None),
        })

    confirmed_receipts = sum((_decimal(row.amount) for row in movements if row.kind == "receipt" and row.status == "confirmed"), Decimal("0"))
    confirmed_payments = sum((_decimal(row.amount) for row in movements if row.kind == "payment" and row.status == "confirmed"), Decimal("0"))
    return {
        "tender": {"id": str(tender.id), "platform": tender.platform, "tender_number": tender.tender_number,
                   "customer_name": tender.customer_name, "subject": tender.subject,
                   "initial_price": str(tender.initial_price), "currency": "RUB", "status": tender.status,
                   "deadline": tender.deadline.isoformat()},
        "positions": [{"id": str(row.id), "line_number": row.line_number, "item_name": row.item_name,
                       "specification": row.specification, "quantity": str(row.quantity), "unit": row.unit,
                       "estimated_unit_price": str(row.estimated_unit_price) if row.estimated_unit_price is not None else None}
                      for row in positions],
        "sourcing": sourcing,
        "procurement_orders": procurement,
        "receipts": receipt_payloads,
        "warehouse": {
            "batches": [{"id": str(row.id), "receipt_line_id": str(row.receipt_line_id),
                         "batch_number": row.batch_number, "item_name": row.item_name,
                         "quantity_received": str(row.quantity_received), "quantity_balance": str(row.quantity_balance),
                         "unit": row.unit, "unit_cost": str(row.unit_cost), "location": row.location}
                        for row in batches],
            "reservations": reservation_payloads, "shipments": shipment_payloads,
        },
        "finance": {
            "movements": [{"id": str(row.id), "movement_number": row.movement_number, "kind": row.kind,
                           "status": row.status, "amount": str(row.amount), "counterparty_name": row.counterparty_name,
                           "movement_date": row.movement_date.isoformat()} for row in movements],
            "obligations": [{"id": str(row.id), "obligation_number": row.obligation_number, "side": row.side,
                             "amount": str(row.amount), "due_date": row.due_date.isoformat(),
                             "counterparty_name": row.counterparty_name} for row in obligations],
            "confirmed_receipts": _money(confirmed_receipts), "confirmed_payments": _money(confirmed_payments),
            "available": can_view_finance,
        },
        "milestones": [
            {"key": "tender", "label": "Тендер и позиции", "status": "complete"},
            {"key": "sourcing", "label": "Запросы и предложения", "status": "complete" if sourcing else "not_started"},
            {"key": "procurement", "label": "Закупка", "status": "complete" if any(row.status == "authorized" for row in orders) else "in_progress" if orders else "not_started"},
            {"key": "warehouse", "label": "Поступление и остаток", "status": "complete" if batches else "in_progress" if receipts else "not_started"},
            {"key": "shipment", "label": "Отгрузка и доставка", "status": "complete" if shipments else "not_started"},
            {"key": "finance", "label": "Финансовый учёт", "status": "complete" if movements or obligations else "not_started"},
        ],
        "document_linking_supported": False,
        "lineage_limitations": [
            "Закупочный заказ связан с тендером через запрос поставщику; модель не хранит связь каждой строки заказа с позицией тендера.",
            "Сумма и строки закупки показываются целиком на уровне связанного заказа и могут включать другие позиции того же запроса.",
        ],
        "read_only": True,
    }
