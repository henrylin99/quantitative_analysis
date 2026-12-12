"""页面模板合约：六个代表页必须使用新模板组件，不再直接堆 Bootstrap 面板/栅格。

标记：module_frontend_design
"""
import pytest
from pathlib import Path

pytestmark = pytest.mark.module_frontend_design

ROOT = Path(__file__).resolve().parent.parent.parent

REPRESENTATIVE_PAGES = [
    "frontend/src/pages/HomePage.tsx",
    "frontend/src/pages/MarketDashboardPage.tsx",
    "frontend/src/pages/StocksPage.tsx",
    "frontend/src/pages/StockDetailPage.tsx",
    "frontend/src/pages/AnalysisPage.tsx",
    "frontend/src/pages/ScreenPage.tsx",
]

LEGACY_PATTERNS = [
    'className="panel"',
    'className="panel-body',
    "row g-3",
    "col-md-",
]


def test_representative_pages_use_new_template():
    for relative in REPRESENTATIVE_PAGES:
        path = ROOT / relative
        assert path.exists(), f"缺少 {relative}"
        source = path.read_text(encoding="utf-8")
        assert "components/qt" in source, f"{relative} 未使用新模板组件（components/qt）"


def test_representative_pages_drop_legacy_layout_classes():
    for relative in REPRESENTATIVE_PAGES:
        source = (ROOT / relative).read_text(encoding="utf-8")
        for pattern in LEGACY_PATTERNS:
            assert pattern not in source, f"{relative} 仍残留旧版布局类 {pattern}"
