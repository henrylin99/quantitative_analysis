"""前端设计系统 v2 合约：token 唯一来源、去渐变、圆角上限、图表色源一致。

标记：module_frontend_design
"""
import pytest
import re
from pathlib import Path

pytestmark = pytest.mark.module_frontend_design

ROOT = Path(__file__).resolve().parent.parent.parent
THEME_CSS = ROOT / "frontend/src/styles/theme.css"
TOKENS_TS = ROOT / "frontend/src/theme/tokens.ts"

# 规范化 token：暗色根 + 浅色各定义一次，禁止第三处覆盖
CANONICAL_TOKENS = [
    "--qt-canvas",
    "--qt-surface",
    "--qt-raised",
    "--qt-overlay",
    "--qt-line",
    "--qt-line-strong",
    "--qt-fg",
    "--qt-fg-2",
    "--qt-fg-3",
    "--qt-accent",
    "--qt-up",
    "--qt-down",
    "--qt-warn",
]


def theme_css() -> str:
    assert THEME_CSS.exists(), f"缺少 {THEME_CSS}"
    return THEME_CSS.read_text(encoding="utf-8")


def rule_block(css: str, selector: str) -> str:
    """取某个选择器的声明块（含嵌套的伪类/媒体查询片段）"""
    match = re.search(rf"{re.escape(selector)}\s*\{{([^}}]*)\}}", css)
    assert match, f"未找到选择器 {selector}"
    return match.group(1)


def test_canonical_tokens_defined_exactly_twice():
    css = theme_css()
    for name in CANONICAL_TOKENS:
        hits = re.findall(rf"^\s*{re.escape(name)}\s*:", css, re.M)
        assert len(hits) == 2, f"{name} 应在暗色/浅色各定义一次，实际 {len(hits)} 次"


def test_theme_css_has_no_gradient():
    css = theme_css()
    assert "linear-gradient" not in css, "theme.css 不应再使用 linear-gradient"
    assert "radial-gradient" not in css, "theme.css 不应再使用 radial-gradient"


def test_radius_tokens_not_above_8px():
    css = theme_css()
    found = re.findall(r"(--qt-radius-[\w-]+)\s*:\s*(\d+)px", css)
    assert found, "未找到 --qt-radius-* 圆角 token"
    for name, value in found:
        assert int(value) <= 8, f"{name} = {value}px 超过终端档上限 8px"


def test_primary_button_uses_accent_and_never_down():
    css = theme_css()
    block = rule_block(css, ".qt-btn.primary")
    assert "var(--qt-accent)" in block, ".qt-btn.primary 必须使用品牌色"
    assert "--qt-down" not in block, "主操作按钮不得使用下跌绿"
    hover = rule_block(css, ".qt-btn.primary:hover:not(:disabled)")
    assert "var(--qt-accent)" in hover, "主操作按钮 hover 必须保持品牌色"


def _hsl_to_rgb(h: float, s: float, l: float) -> tuple:
    c = (1 - abs(2 * l - 1)) * s
    hp = (h % 360) / 60
    x = c * (1 - abs(hp % 2 - 1))
    r, g, b = [(c, x, 0), (x, c, 0), (0, c, x), (0, x, c), (x, 0, c), (c, 0, x)][int(hp) % 6]
    m = l - c / 2
    return (round((r + m) * 255), round((g + m) * 255), round((b + m) * 255))


def _hex_to_rgb(value: str) -> tuple:
    value = value.lstrip('#')
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))


def test_chart_palette_single_source_matches_css():
    """tokens.ts（图表色源）与 theme.css（--qt-*）必须一致（每通道容差 ≤3）"""
    assert TOKENS_TS.exists(), f"缺少 {TOKENS_TS}"
    ts = TOKENS_TS.read_text(encoding="utf-8")
    css = theme_css()
    for key in ("accent", "up", "down", "line", "surface"):
        hexes = re.findall(rf"\b{key}:\s*['\"](#[0-9a-fA-F]{{6}})['\"]", ts)
        assert hexes, f"tokens.ts 未导出 {key} 色值"
        triplets = re.findall(rf"--qt-{key}:\s*([0-9.]+)\s+([0-9.]+)%\s+([0-9.]+)%", css)
        assert triplets, f"theme.css 未定义 --qt-{key}"
        css_rgb = [
            _hsl_to_rgb(float(h), float(s) / 100, float(l) / 100) for h, s, l in triplets
        ]
        for hex_value in hexes:
            target = _hex_to_rgb(hex_value)
            assert any(
                all(abs(a - b) <= 3 for a, b in zip(target, candidate))
                for candidate in css_rgb
            ), f"{key}={hex_value} 与 theme.css 的 --qt-{key} 不一致（{css_rgb}）"


def test_density_mode_is_wired():
    css = theme_css()
    assert "[data-density='dense']" in css or '[data-density="dense"]' in css, "缺少密度模式样式"
    assert "data-density" in css, "缺少密度模式属性"
