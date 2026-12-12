"""P3 页面迁移合约：剩余页面必须改用高密度终端词汇（qt-*），不再吃 Bootstrap 布局/控件类。

标记：module_frontend_pages
"""
import re
from pathlib import Path

import pytest

pytestmark = pytest.mark.module_frontend_pages

ROOT = Path(__file__).resolve().parent.parent.parent
PAGES_DIR = ROOT / "frontend/src/pages"
BT = chr(96)

# 六个代表页已在 P2 完成迁移，不参与本合约
DONE_PAGES = {
    "HomePage.tsx",
    "MarketDashboardPage.tsx",
    "StocksPage.tsx",
    "StockDetailPage.tsx",
    "AnalysisPage.tsx",
    "ScreenPage.tsx",
}

# Bootstrap 栅格 / 控件 / 布局类：迁移后不得再出现
BOOTSTRAP_TOKENS = {
    # 栅格
    "row", "g-2", "g-3", "g-4", "g-5",
    "col-1", "col-2", "col-3", "col-4", "col-5", "col-6",
    "col-7", "col-8", "col-9", "col-10", "col-11", "col-12",
    "d-flex", "d-block", "d-inline-flex", "d-inline-block",
    # 按钮
    "btn", "btn-sm", "btn-lg", "btn-primary", "btn-secondary", "btn-success",
    "btn-danger", "btn-warning", "btn-info", "btn-light", "btn-dark",
    "btn-outline-primary", "btn-outline-secondary", "btn-outline-success",
    "btn-outline-danger", "btn-outline-warning", "btn-outline-info",
    "btn-link", "btn-group", "btn-group-sm", "btn-close",
    # 表单
    "form-control", "form-control-sm", "form-control-lg", "form-select",
    "form-select-sm", "form-label", "form-check-input", "form-range",
    "form-text", "invalid-feedback", "input-group",
    # 表格 / 面板 / 统计（旧版自研类，迁移后统一为 qt-*）
    "data-table", "table-container", "panel", "panel-head", "panel-title",
    "panel-body", "stat", "stat-grid", "stat-value", "stat-label",
    # 徽章 / 分段 / 标签
    "chip", "badge", "seg", "seg-item", "nav", "nav-tabs", "nav-item",
    "nav-link", "page-item", "page-link",
    # 反馈 / 弹层 / 进度
    "pagination", "pagination-sm", "progress", "progress-bar",
    "progress-bar-striped", "progress-bar-animated",
    "modal", "modal-dialog", "modal-content", "modal-header", "modal-body",
    "modal-footer", "modal-title", "modal-dialog-scrollable",
    # 文本 / 尺寸（Bootstrap 专有语义）
    "text-muted", "text-body-secondary", "text-bg-primary",
    "text-bg-secondary", "text-bg-success", "text-bg-danger",
    "text-bg-warning", "text-bg-info",
    "h-100", "w-100", "flex-fill", "flex-column",
    "justify-content-between", "justify-content-end",
    "justify-content-center", "justify-content-start",
    "align-items-center", "align-items-end", "align-items-start",
    "align-items-baseline",
}

# JS 页（us/hk）使用 .us-tv 自有作用域样式，只需清除 Bootstrap 依赖；
# 其 .chip / .stat / .card 等是 us-tv.css 内自带的局部类，不在禁用之列
JS_ONLY_TOKENS = {
    "row", "g-2", "g-3", "g-4", "g-5",
    "col-1", "col-2", "col-3", "col-4", "col-5", "col-6",
    "col-7", "col-8", "col-9", "col-10", "col-11", "col-12",
    "d-flex", "d-block", "d-inline-flex", "d-inline-block",
    "btn", "btn-sm", "btn-primary", "btn-outline-secondary",
    "btn-outline-primary", "btn-outline-danger", "btn-close",
    "form-control", "form-select", "form-label", "form-check-input",
    "data-table", "table-container", "panel", "panel-head", "panel-body",
    "badge", "nav", "nav-tabs", "nav-item", "nav-link",
    "pagination", "progress", "progress-bar",
    "modal", "modal-dialog", "modal-content", "modal-header", "modal-body",
    "modal-footer", "modal-title",
    "text-muted", "text-body-secondary", "text-bg-primary",
    "h-100", "w-100", "flex-column", "justify-content-between",
    "align-items-center",
}


def _literals(fragment):
    """抽取片段里的字符串字面量（单引号 / 双引号 / 反引号）。"""
    out = []
    index = 0
    while index < len(fragment):
        char = fragment[index]
        if char in (chr(34), chr(39), BT):
            quote = char
            index += 1
            buffer = []
            while index < len(fragment):
                current = fragment[index]
                if current == chr(92):
                    index += 2
                    continue
                if current == quote:
                    break
                buffer.append(current)
                index += 1
            out.append("".join(buffer))
            index += 1
            continue
        index += 1
    return out


def _class_literals(source):
    """抽取所有 className 属性里的字符串字面量。"""
    results = []
    for match in re.finditer(r"className\s*=", source):
        index = match.end()
        while index < len(source) and source[index] in " \n\t":
            index += 1
        if index >= len(source):
            continue
        if source[index] == chr(34):
            end = source.find(chr(34), index + 1)
            if end == -1:
                continue
            results.append(source[index + 1 : end])
            continue
        if source[index] != "{":
            continue
        depth = 0
        cursor = index
        quote = ""
        while cursor < len(source):
            char = source[cursor]
            if quote:
                if char == chr(92):
                    cursor += 2
                    continue
                if char == quote:
                    quote = ""
                cursor += 1
                continue
            if char in (chr(34), chr(39), BT):
                quote = char
                cursor += 1
                continue
            if char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    cursor += 1
                    break
            cursor += 1
        results.extend(_literals(source[index:cursor]))
    return results


def _tokens(source):
    tokens = set()
    for literal in _class_literals(source):
        for token in literal.split():
            if token:
                tokens.add(token)
    return tokens


def _tsx_pages():
    return sorted(path for path in PAGES_DIR.glob("*.tsx") if path.name not in DONE_PAGES)


def _jsx_pages():
    return sorted(PAGES_DIR.glob("us/*.jsx")) + sorted(PAGES_DIR.glob("hk/*.jsx"))


def test_p3_covers_every_remaining_page():
    """P3 清单必须覆盖除六个代表页以外的全部页面。"""
    tsx = {path.name for path in _tsx_pages()}
    jsx = {path.as_posix() for path in _jsx_pages()}
    assert len(tsx) == 51, f"应剩余 51 个 TSX 页，实际 {len(tsx)}"
    assert len(jsx) == 10, f"应剩余 10 个 JS 页，实际 {len(jsx)}"


@pytest.mark.parametrize("page", _tsx_pages(), ids=lambda path: path.name)
def test_tsx_pages_drop_bootstrap_classes(page):
    tokens = _tokens(page.read_text(encoding="utf-8"))
    leaked = sorted(tokens & BOOTSTRAP_TOKENS)
    assert not leaked, f"{page.name} 仍使用 Bootstrap/旧版类：{leaked}"


@pytest.mark.parametrize("page", _tsx_pages(), ids=lambda path: path.name)
def test_tsx_pages_use_terminal_template(page):
    source = page.read_text(encoding="utf-8")
    assert "components/qt" in source, f"{page.name} 未使用新模板组件（components/qt）"
    assert "<PageShell" in source, f"{page.name} 未使用 PageShell 页面骨架"


@pytest.mark.parametrize("page", _jsx_pages(), ids=lambda path: path.name)
def test_jsx_pages_drop_bootstrap_classes(page):
    tokens = _tokens(page.read_text(encoding="utf-8"))
    leaked = sorted(tokens & JS_ONLY_TOKENS)
    assert not leaked, f"{page.name} 仍使用 Bootstrap 类：{leaked}"


def test_us_tv_stylesheet_consumes_theme_tokens():
    """us/hk 的自有样式必须消费 --qt-* token，不得硬编码色值。"""
    css = (PAGES_DIR / "us/us-tv.css").read_text(encoding="utf-8")
    hexes = re.findall(r"#[0-9a-fA-F]{3,8}\b", css)
    assert not hexes, f"us-tv.css 仍有硬编码色值：{sorted(set(hexes))}"
    assert "--qt-" in css, "us-tv.css 未消费 --qt-* 主题 token"
