"""新旧站点隔离合约：旧版 Jinja 站点不得混入新设计体系标识。

标记：module_frontend_design
"""
import pytest
from pathlib import Path

pytestmark = pytest.mark.module_frontend_design

ROOT = Path(__file__).resolve().parent.parent.parent

LEGACY_DIRS = [
    ROOT / "app/templates",
    ROOT / "app/static/css",
]

NEW_SYSTEM_MARKERS = [
    "--qt-",
    "qa-density",
    "data-density",
    "PageShell",
    "components/qt",
]


def test_legacy_site_has_no_new_system_markers():
    checked = 0
    for directory in LEGACY_DIRS:
        assert directory.exists(), f"旧版站点目录 {directory} 不应被删除"
        for path in directory.rglob("*"):
            if not path.is_file() or path.suffix not in {".html", ".css", ".js"}:
                continue
            checked += 1
            text = path.read_text(encoding="utf-8", errors="ignore")
            for marker in NEW_SYSTEM_MARKERS:
                assert marker not in text, f"{path.relative_to(ROOT)} 混入新设计体系标识 {marker}"
    assert checked > 0, "未检查到任何旧版站点文件"


def test_legacy_stylesheet_still_present():
    legacy_css = ROOT / "app/static/css/financial-theme.css"
    assert legacy_css.exists(), "旧版站点样式表应保持原样"
