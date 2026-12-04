# 补救设计：module_trial CI 门禁补登 + A2 降级比例回归 spec

日期：2026-12-04
基线：master @ `bf7f6d0`（PR #31 已合并）
上游：`docs/plans/2026-12-04-reliability-and-semantic-layer-fixes-design.md`（A2 设计）、`docs/plans/2026-12-04-semantic-layer-schema-remediation-design.md`（§未做清单）

## 1. 背景与范围

PR #31 的双轴审查指出 2 项遗留问题，均已在 PR 描述的"未做"清单中登记，本 PR 收口：

| 编号 | 问题 | 归属 |
|---|---|---|
| G1 | `module_trial` 未进 CI module-gates 矩阵——pytest.ini 已注册、acceptance/trial.md 已建档、测试已打 marker，但 CI 不跑该模块门禁 | master 存量缺口（非 PR #31 引入） |
| G2 | A2 寻优降级比例当前 IS 75% / OOS 25%，偏离设计文档 60/40 | PR #31 引入（A2 实现偏差） |

**范围内**：仅 G1 + G2。
**范围外**：A2 降级比例以外的寻优口径（评估指标、T+1 开盘、链式超额、robust 评分）一律不动；
`module_trial` 门禁只补 CI 矩阵项，不改 trial 业务逻辑。

## 2. 根因

### G1：CI 矩阵与 pytest.ini 脱钩

`pytest.ini` 的 `markers` 段已含 `module_trial`，`acceptance/trial.md` 已登记合约
（`tests/api/test_trial_api_contract.py`），但 `.github/workflows/test.yml` 的
`module-gates.matrix.module` 列表缺少该 marker。CI 只跑全量 `pytest -q`，
trial 合约测试虽在全量里被跑到，但**没有独立的模块门禁 job**——
一旦该模块测试被误删或误改 marker，全量 pytest 不会暴露"这个模块没有门禁"。

### G2：降级比例写死 75/25

`app/services/signal_optimizer_service.py` 的降级分支：

```python
oos_n = max(1, avail // 4)      # ← 25%
is_n = max(1, avail - oos_n)    # ← 75%
```

设计文档 §A2 第 1 条要求"IS≈60%、OOS≈40%"。`avail // 4` 是整除截断，
在小样本下甚至可能退化成 87.5/12.5（avail=8 → oos=2, is=6）。

## 3. 设计

### G1：CI 矩阵补 `module_trial`

- `.github/workflows/test.yml` 的 `module-gates.matrix.module` 追加 `module_trial`。
- 同步登记到 `acceptance/trial.md` 的验收状态（结构性门禁 → CI 有 job）。

**防复发**：新增 CI 矩阵一致性契约测试——解析 `pytest.ini` 的 `markers`
与 `.github/workflows/test.yml` 的矩阵，断言"pytest.ini 注册的 module_* marker
⊆ CI 矩阵"。这样以后新增 marker 却忘记加 CI job 会直接红灯，
而不是像 G1 一样靠人工发现。

> **marker 归属**：该契约横跨所有模块，归属任一业务模块都不准确，
> 因此新建专用门禁 `module_ci_gates`（对应 `acceptance/ci_gates.md`），
> 走完整登记：pytest.ini markers + CI 矩阵 + acceptance 建档 + 测试文件 `pytestmark`。
> 不留无 marker 测试——CLAUDE.md「marker 必打」是无条件要求。

### G2：降级比例改为 60/40

按设计的"IS≈60%、OOS≈40%"实现，且**各 ≥1**：

```python
oos_n = max(1, round(avail * 0.4))
is_n = max(1, avail - oos_n)
```

- 比例按可用锚点数分配，`is_n + oos_n == avail`（保持"至少 1 个窗口"的既有保证）。
- 各段均 ≥1（`max(1, ...)`），与设计一致。
- 降级仍显式标注 `degraded`/`warning`/`is_anchor_count`/`oos_anchor_count`（不改）。

**为什么用 `round` 而不是整除**：整除截断在小 avail 下误差大
（avail=7 → 4//4=1 → 85.7/14.3；round(2.8)=3 → 57.1/42.9，明显更接近 60/40）。

## 4. 验收标准

### 4.1 结构性合约（硬门禁，测试文件 + marker）

| 合约 | 测试文件 | Marker |
|---|---|---|
| CI 矩阵覆盖 pytest.ini 全部 module_* marker | tests/test_ci_module_gate_matrix_contract.py | module_ci_gates |
| A2 降级比例 60/40 + 各段≥1 | tests/services/test_signal_optimizer_service.py | module_signal_optimizer |

**marker 必打**：新增/修改的测试打对应模块 marker（A2 归 `module_signal_optimizer`，
CI 矩阵一致性归新建的 `module_ci_gates`）。
**模块顺序**：G1（CI 矩阵）测试先红后绿，再动 G2 实现。
**注册一致**：本 PR 新增 marker `module_ci_gates`，同步落到 pytest.ini markers、
CI 矩阵、`acceptance/ci_gates.md` 建档三处；CI 矩阵与 pytest.ini 由契约测试双向锁定。

### 4.2 数值软目标（记录到 `acceptance/milestones.md` M7）

| 指标 | 目标 |
|---|---|
| CI module-gates job 数 | 11 → **13**（新增 module_trial、module_ci_gates） |
| pytest.ini 注册的 module_* marker 数 | 12 → **13**，CI 矩阵**全覆盖**（覆盖率 100%，且两者数量相等） |
| A2 降级 OOS 锚点数 | **离 avail×40% 最近的整数**（\|oos_n − avail×0.4\| ≤ 0.5，整数约束下最紧表达）；各段 ≥1 |
| A2 降级 IS+OOS | == 可用锚点数 avail（保证至少 1 个窗口） |
| A2 降级窗口数 | 仍 ≥1（降级后不静默清零） |
| 全量 pytest | 1234 → **≥1234 passed / 1 skipped / 0 failed**（本 PR 只增不减） |

> **为什么不用比例带卡容差**：锚点数是整数，"40%" 只能近似。比例带（如 0.35~0.45）
> 会把合法解也判违规——avail=3/4/6 时离 40% 最近的整数占比分别是 33%/50%/33%，
> 本就在带外。契约改为断言"取离 40% 最近的整数"，对任意 avail ≥ 3 恒可满足，
> 且仍能卡住旧的 `avail // 4` 实现。

### 4.3 验收命令

```bash
pytest -m module_signal_optimizer -q                    # G2 门禁
pytest -m module_trial -q                               # G1 门禁
pytest -m module_ci_gates -q                            # CI 矩阵一致性门禁
pytest tests/test_ci_module_gate_matrix_contract.py -q # 同上（单文件）
pytest -q                                              # 全量
pytest -m "module_text2sql or module_data_jobs or module_signal_optimizer or module_event_archive or module_data_health" -q
```
