# 模块：ci_gates

## 职责
CI 门禁与工程治理契约：确保"pytest.ini 注册的模块 marker"与
"GitHub Actions module-gates 矩阵"始终一一对应，防止新增模块时
只注册 marker 却漏配 CI 门禁 job——那会让该模块失去独立门禁，
而全量 pytest 不会暴露"这个模块根本没有门禁"。

本模块不验证任何业务逻辑，只验证工程基础设施的一致性。

## 结构性合约（自动，硬门禁）
| 合约 | 测试文件 | Marker |
|---|---|---|
| CI 矩阵覆盖 pytest.ini 全部 module_* marker | tests/test_ci_module_gate_matrix_contract.py | module_ci_gates |

## 数值软目标
- pytest.ini 注册的 module_* marker 全部出现在 CI module-gates 矩阵中（覆盖率 100%）
- CI module-gates job 数 == pytest.ini 注册的 module_* marker 数

## 背景
2026-12-04 收口 PR #31 遗留项时发现：`module_trial` 已在 pytest.ini 注册、
`acceptance/trial.md` 已建档、测试文件已打 marker，但 CI 矩阵没有对应 job，
该模块实际处于"无独立门禁"状态。本合约把两边锁死，避免同类缺口复发。

## 上游依赖
- pytest.ini（markers 段）
- .github/workflows/test.yml（module-gates.matrix.module）

## 验收状态
- [x] 结构性合约：pytest -m module_ci_gates
- [x] CI 门禁：`.github/workflows/test.yml` 的 module-gates 矩阵含 `module_ci_gates`
