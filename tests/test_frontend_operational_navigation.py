from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def test_primary_navigation_items_are_connected_to_sections():
    app = (ROOT / "frontend/src/App.tsx").read_text(encoding="utf-8")
    for section in ("orders", "warehouse", "finance", "counterparties", "documents", "tasks"):
        assert f"setSection('{section}')" in app
    assert "<OperationalSections section=" in app


def test_operational_pages_use_tenant_scoped_api_and_report_unavailable_tasks():
    pages = (ROOT / "frontend/src/OperationalSections.tsx").read_text(encoding="utf-8")
    for endpoint in (
        "/api/v1/procurement/orders",
        "/api/v1/warehouse/availability",
        "/api/v1/warehouse/reservations",
        "/api/v1/finance/movements",
        "/api/v1/counterparties",
        "/api/v1/documents",
    ):
        assert endpoint in pages
    assert "credentials: 'include'" in pages
    assert "csrfHeaders()" in pages
    assert "Раздел задач пока не подключён" in pages
