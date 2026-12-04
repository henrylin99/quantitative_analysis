import re
from pathlib import Path

import pytest

pytestmark = pytest.mark.module_ci_gates


def _pytest_registered_module_markers() -> set:
    """从 pytest.ini 的 markers 段解析出全部 module_* marker。"""
    ini = Path("pytest.ini").read_text(encoding="utf-8")
    return set(re.findall(r"^\s*(module_[a-z0-9_]+)\s*:", ini, re.M))


def _ci_module_gate_matrix() -> set:
    """从 CI workflow 的 module-gates 矩阵里解析出参与门禁的 marker。"""
    wf = Path(".github/workflows/test.yml").read_text(encoding="utf-8")
    block = re.search(
        r"module-gates:.*?matrix:\s*module:\s*(.*?)(?:\n\s*steps:)",
        wf, re.S,
    )
    assert block, "CI workflow 里找不到 module-gates 矩阵定义"
    return set(re.findall(r"^\s*-\s*(module_[a-z0-9_]+)\s*$", block.group(1), re.M))


def test_ci_matrix_covers_all_registered_module_markers():
    """pytest.ini 注册的每个 module_* marker 都必须在 CI module-gates 矩阵里。

    背景：module_trial 曾出现"pytest.ini 已注册 + acceptance 已建档 + 测试已打
    marker，但 CI 矩阵没有对应 job"的缺口——该模块失去独立门禁，
    全量 pytest 也不会暴露"这个模块没有门禁"。此契约把两边锁死。
    """
    registered = _pytest_registered_module_markers()
    assert registered, "pytest.ini 里应至少注册一个 module_* marker"
    in_matrix = _ci_module_gate_matrix()
    missing = sorted(registered - in_matrix)
    assert not missing, (
        f"这些 module marker 已在 pytest.ini 注册但 CI 矩阵没有对应门禁 job：{missing}；"
        f"请在 .github/workflows/test.yml 的 module-gates.matrix.module 里补上"
    )
