from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_tender_workflow_is_read_only_and_tenant_scoped():
    route = (ROOT / "app/routers/workflow.py").read_text(encoding="utf-8")
    app = (ROOT / "app/main.py").read_text(encoding="utf-8")
    assert '@router.get("/tenders/{tender_id}")' in route
    assert "Tender.company_id == company_id" in route
    assert "SupplierRFQLine.company_id == company_id" in route
    assert "SupplierOfferLine.rfq_line_id.in_(tender_rfq_line_ids)" in route
    assert "ProcurementOrder.company_id == company_id" in route
    assert '"read_only": True' in route
    assert '"document_linking_supported": False' in route
    assert "Role.TENDER_SPECIALIST" not in route
    assert "can_view_finance = actor.role in (Role.DIRECTOR.value, Role.ACCOUNTING.value)" in route
    assert "app.include_router(workflow.router)" in app


def test_tender_workflow_is_rendered_from_tender_detail_and_e2e_checked():
    frontend = (ROOT / "frontend/src/TenderWorkflowCard.tsx").read_text(encoding="utf-8")
    app = (ROOT / "frontend/src/App.tsx").read_text(encoding="utf-8")
    e2e = (ROOT / "tests/e2e/test_release_gate_browser.py").read_text(encoding="utf-8")
    assert "/api/v1/workflow/tenders/" in frontend
    assert "<TenderWorkflowCard tenderId={selectedTender.id}" in app
    assert "Открыть карточку сделки" in app
    assert '"/api/v1/workflow/tenders/{tender[\'id\']}"' in e2e
    assert "selected_offer_id" in e2e
    assert "Документы пока не связаны с карточкой сделки" in e2e
    assert "Финансовые суммы доступны только директору и бухгалтеру" in frontend
    assert "предыдущая версия" in frontend
    assert "распределение по тендерам в системе не хранится" in frontend
