"""P4 收口合约：前端彻底摘除 Bootstrap，迁移期遗留规则必须清理干净。

标记：module_frontend_design
"""
from pathlib import Path

import pytest

pytestmark = pytest.mark.module_frontend_design

ROOT = Path(__file__).resolve().parent.parent.parent
FRONTEND = ROOT / "frontend"
SRC = FRONTEND / "src"
THEME_CSS = FRONTEND / "src/styles/theme.css"

# Bootstrap 专有类名（Tailwind 同名工具类不在此列）
BOOTSTRAP_TOKENS = {
    "btn", "btn-sm", "btn-lg", "btn-primary", "btn-secondary", "btn-success",
    "btn-danger", "btn-warning", "btn-info", "btn-light", "btn-dark",
    "btn-outline-primary", "btn-outline-secondary", "btn-outline-success",
    "btn-outline-danger", "btn-outline-warning", "btn-outline-info",
    "btn-outline-light", "btn-outline-dark", "btn-link", "btn-group",
    "btn-group-sm", "btn-close",
    "form-control", "form-control-sm", "form-control-lg", "form-select",
    "form-select-sm", "form-label", "form-check-input", "form-range",
    "form-text", "invalid-feedback", "input-group",
    "row", "d-flex", "d-block", "d-inline-flex", "d-inline-block", "d-none",
    "flex-column", "flex-fill", "flex-row",
    "text-muted", "text-body", "text-body-secondary", "text-bg-primary",
    "text-bg-secondary", "text-bg-success", "text-bg-danger",
    "text-bg-warning", "text-bg-info", "text-bg-light", "text-bg-dark",
    "bg-primary", "bg-secondary", "bg-success", "bg-danger", "bg-warning",
    "bg-info", "bg-light", "bg-dark", "bg-white", "bg-body",
    "text-danger", "text-warning", "text-success", "text-info", "text-light",
    "text-dark", "border-danger", "border-warning", "border-primary",
    "badge", "card", "card-body", "card-title", "card-header", "card-footer",
    "chip", "panel", "panel-head", "panel-title", "panel-body",
    "stat", "stats", "stat-grid", "stat-value", "stat-label",
    "data-table", "table-container", "side-link",
    "table", "table-sm", "table-striped", "table-hover", "table-responsive",
    "alert", "alert-danger", "alert-warning", "alert-success", "alert-info",
    "alert-primary", "alert-secondary",
    "progress", "progress-bar", "progress-bar-striped", "progress-bar-animated",
    "modal", "modal-dialog", "modal-content", "modal-header", "modal-body",
    "modal-footer", "modal-title", "modal-backdrop", "modal-xl", "modal-lg",
    "modal-dialog-scrollable",
    "navbar", "nav", "nav-tabs", "nav-item", "nav-link", "navbar-brand",
    "pagination", "pagination-sm", "page-item", "page-link",
    "dropdown", "dropdown-menu", "dropdown-item", "dropdown-toggle",
    "list-group", "list-group-item", "list-unstyled",
    "spinner-border", "spinner-border-sm", "spinner-grow", "visually-hidden",
    "no-gutters", "small", "font-monospace", "fixed-top", "sticky-top",
    "position-absolute", "position-relative", "float-start", "float-end",
    "w-100", "h-100", "shadow-none",
}

# theme.css 迁移期保留的旧版类名（落地后应全部 token 化）
LEGACY_TOKENS = {
    "text-up", "text-down", "text-faint",
    "alert-note", "alert-error", "alert-error-msg",
    "side-group-label", "side-panel", "side-group",
    "hero", "spinner-fit", "spinner-border",
    "card", "chip", "stat", "stats",
    "panel", "panel-head", "panel-title", "panel-body",
    "btn", "btn-sm", "btn-lg", "btn-primary", "btn-outline-primary",
    "btn-outline-secondary", "btn-group", "btn-close",
    "form-control", "form-select", "form-label", "form-check-input",
    "input-group", "invalid-feedback", "form-range",
    "table", "table-sm", "pagination", "page-item", "page-link",
    "progress", "progress-bar", "modal", "modal-dialog", "modal-content",
    "modal-header", "modal-body", "modal-footer", "modal-title",
    "nav-tabs", "nav-item", "nav-link",
    "data-table", "table-container", "side-link", "stat-grid",
    "stat-value", "stat-label", "text-muted", "text-bg-secondary",
    "text-bg-info", "bg-warning", "text-dark", "text-danger", "text-warning",
    "small", "spinner", "muted", "pos", "neg",
}


def _strip_exprs(s):
    """把模板表达式占位替换成空格（纯字符串实现，避免正则转义）。"""
    out = []
    i = 0
    n = len(s)
    while i < n:
        if s[i] == chr(36) and i + 1 < n and s[i + 1] == chr(123):
            depth = 1
            i += 2
            while i < n and depth > 0:
                if s[i] == chr(123):
                    depth += 1
                elif s[i] == chr(125):
                    depth -= 1
                i += 1
            out.append(" ")
            continue
        out.append(s[i])
        i += 1
    return "".join(out)


def _class_tokens(text):
    """抽取 className / class 属性里的类名 token。"""
    tokens = set()
    quotes = '"' + chr(39) + chr(96)
    i = 0
    n = len(text)
    while i < n:
        j = text.find("class", i)
        if j < 0:
            break
        i = j + 5
        if j > 0 and (text[j - 1].isalnum() or text[j - 1] in "_-"):
            continue
        k = j + 5
        if text[k:k + 4] == "Name":
            k += 4
        while k < n and text[k] in " \t\r\n":
            k += 1
        if k >= n or text[k] != "=":
            continue
        k += 1
        while k < n and text[k] in " \t\r\n":
            k += 1
        if k >= n or text[k] not in quotes:
            continue
        q = text[k]
        end = text.find(q, k + 1)
        if end < 0:
            end = n
        for t in _strip_exprs(text[k + 1:end]).split():
            tokens.add(t)
        i = end + 1
    return tokens


def _strip_css_comments(css):
    """去掉块注释，避免把注释里的示例类名当成真实选择器。"""
    out = []
    i = 0
    n = len(css)
    while i < n:
        if css.startswith("/*", i):
            j = css.find("*/", i + 2)
            if j < 0:
                j = n
            out.append(" " * (j + 2 - i))
            i = j + 2
            continue
        out.append(css[i])
        i += 1
    return "".join(out)


def _css_selectors(css):
    """取所有 class 选择器名。"""
    css = _strip_css_comments(css)
    names = set()
    i = 0
    n = len(css)
    while i < n:
        if css[i] == ".":
            i += 1
            start = i
            while i < n and (css[i].isalnum() or css[i] in "-_"):
                i += 1
            if i > start:
                names.add(css[start:i])
            continue
        i += 1
    return names


def _important_offenders(css):
    """迁移期遗留的 !important（无障碍降级块除外）。"""
    lines = _strip_css_comments(css).splitlines()
    allowed = set()
    for idx, line in enumerate(lines):
        if "prefers-reduced-motion" in line:
            for j in range(idx, len(lines)):
                allowed.add(j)
                if lines[j].strip() == "}":
                    break
            break
    out = []
    for idx, line in enumerate(lines):
        if "!important" in line and idx not in allowed:
            out.append(str(idx + 1) + ": " + line.strip())
    return out


def _source_files():
    return sorted(list(SRC.rglob("*.tsx")) + list(SRC.rglob("*.jsx")))


def test_frontend_entry_has_no_bootstrap_import():
    """main.tsx 不再 import bootstrap 样式。"""
    main = (SRC / "main.tsx").read_text(encoding="utf-8")
    assert "bootstrap" not in main, "main.tsx 仍在引用 bootstrap"


def test_frontend_package_drops_bootstrap_dependency():
    """package.json / lock 文件不再依赖 bootstrap 包。"""
    pkg = (FRONTEND / "package.json").read_text(encoding="utf-8")
    assert '"bootstrap"' not in pkg, "package.json 仍依赖 bootstrap"
    lock = FRONTEND / "package-lock.json"
    if lock.exists():
        lock_txt = lock.read_text(encoding="utf-8")
        assert '"bootstrap":' not in lock_txt, "package-lock.json 仍锁定 bootstrap"


def test_source_uses_no_bootstrap_class_tokens():
    """前端源码不得再出现 Bootstrap 专有类名。"""
    offenders = {}
    for f in _source_files():
        hit = _class_tokens(f.read_text(encoding="utf-8")) & BOOTSTRAP_TOKENS
        if hit:
            offenders[str(f.relative_to(ROOT))] = sorted(hit)
    assert not offenders, "仍存在 Bootstrap 类名：" + str(offenders)


def test_source_uses_no_legacy_class_tokens():
    """旧版类名（theme.css 迁移期保留段）必须全部 token 化。"""
    offenders = {}
    for f in _source_files():
        hit = _class_tokens(f.read_text(encoding="utf-8")) & LEGACY_TOKENS
        if hit:
            offenders[str(f.relative_to(ROOT))] = sorted(hit)
    assert not offenders, "仍存在旧版类名：" + str(offenders)


def test_theme_css_defines_no_legacy_class_names():
    """theme.css 旧类名段必须清空，只留 qt-* 词汇。"""
    css = THEME_CSS.read_text(encoding="utf-8")
    hit = _css_selectors(css) & LEGACY_TOKENS
    assert not hit, "theme.css 仍定义旧类名：" + str(sorted(hit))


def test_theme_css_has_no_bootstrap_variables():
    """theme.css 不得依赖 Bootstrap 的 --bs-* 变量。"""
    css = THEME_CSS.read_text(encoding="utf-8")
    assert "--bs-" not in css, "theme.css 仍引用 --bs-* 变量"


def test_theme_css_has_no_migration_important_rules():
    """迁移期为压过 Bootstrap 而加的 !important 必须清除。"""
    css = THEME_CSS.read_text(encoding="utf-8")
    offenders = _important_offenders(css)
    assert not offenders, "仍有迁移期 !important：" + str(offenders)


def test_us_tv_scope_uses_tv_prefix():
    """美股终端作用域类统一 tv-* 前缀，不再蹭全局同名类。"""
    css = (SRC / "pages/us/us-tv.css").read_text(encoding="utf-8")
    legacy = _css_selectors(css) & {"card", "chip", "stat", "stats", "spinner", "muted", "pos", "neg"}
    assert not legacy, "us-tv.css 仍使用全局同名类：" + str(sorted(legacy))
