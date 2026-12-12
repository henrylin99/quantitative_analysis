"""前端骨架 v2 合约：导航 6 组、路由不丢、命令面板覆盖、旧隐藏组清空。

标记：module_frontend_design
"""
import pytest
import re
from pathlib import Path

pytestmark = pytest.mark.module_frontend_design

ROOT = Path(__file__).resolve().parent.parent.parent
APP_TSX = ROOT / "frontend/src/App.tsx"
NAV_TS = ROOT / "frontend/src/nav/navigation.ts"
PALETTE = ROOT / "frontend/src/components/qt/CommandPalette.tsx"

EXPECTED_GROUPS = 6
EXPECTED_ENTRIES = 62


def nav_source() -> str:
    assert NAV_TS.exists(), f"缺少 {NAV_TS}（导航定义应独立成模块）"
    return NAV_TS.read_text(encoding="utf-8")


def nav_paths() -> list:
    return re.findall(r"to:\s*'([^']+)'", nav_source())


def route_paths() -> list:
    source = APP_TSX.read_text(encoding="utf-8")
    return re.findall(r'path="([^"]+)"', source)


def test_navigation_has_six_groups():
    source = nav_source()
    groups = re.findall(r"items:\s*\[", source)
    assert len(groups) == EXPECTED_GROUPS, f"导航分组应为 {EXPECTED_GROUPS} 组，实际 {len(groups)}"


def test_navigation_entry_count():
    paths = nav_paths()
    assert len(paths) == EXPECTED_ENTRIES, f"导航入口应为 {EXPECTED_ENTRIES} 个，实际 {len(paths)}"
    assert len(set(paths)) == len(paths), "导航存在重复入口"


def test_every_navigation_entry_has_a_route():
    routes = set(route_paths())
    missing = [path for path in nav_paths() if path not in routes]
    assert not missing, f"导航入口缺少对应路由：{missing}"


def test_hidden_nav_groups_removed():
    source = APP_TSX.read_text(encoding="utf-8")
    assert "HIDDEN_NAV_GROUPS" not in source, "导航重构后不应再有隐藏分组常量"


def test_command_palette_covers_navigation():
    assert PALETTE.exists(), f"缺少 {PALETTE}"
    source = PALETTE.read_text(encoding="utf-8")
    assert "nav/navigation" in source, "命令面板必须复用同一份导航定义"
