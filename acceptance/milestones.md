# 里程碑验收清单

## M1：数据基础

**覆盖模块：** data_jobs

### 结构性门禁
- [x] `pytest -m module_data_jobs` 全绿（2026-04-10 验收，13 个测试全绿）

### 数值软目标
- N/A

---

## M2：因子流水线

**覆盖模块：** factor_engine + feature_engineering

### 结构性门禁
- [x] `pytest -m module_factor_engine` 全绿（2026-04-10 验收）
- [x] `pytest -m module_feature_engineering` 全绿（2026-04-10 验收）

### 数值软目标（2026-04-10 第二次实测，新增 10 个因子后，基于 test_factor_ic_ir.py 自动计算）

因子库已从 8 个扩展至 17 个，IC/IR 测量由 `pytest -m module_factor_engine` 自动运行。

| 因子 | IC 均值 | IC_IR | n_dates | IC | IC_IR |
|------|---------|-------|---------|-----|-------|
| momentum_20d | -0.0773 | -0.462 | 61 | ✅ | ❌ |
| momentum_5d | -0.0774 | -0.491 | 61 | ✅ | ❌（最接近目标，差 0.009）|
| price_to_ma20 | -0.0685 | -0.415 | 61 | ✅ | ❌ |
| volatility_20d | -0.0635 | -0.301 | 61 | ✅ | ❌ |
| volume_ratio_20d | -0.0525 | -0.329 | 61 | ✅ | ❌ |
| money_flow_momentum | 0.0120 | 0.126 | 58 | ❌ | ❌ |
| winner_rate_change | -0.0156 | -0.155 | 40 | ❌ | ❌ |
| pe_percentile | — | — | 4 | ⚠️ 数据不足 | ⚠️ |
| pb_percentile | — | — | 4 | ⚠️ 数据不足 | ⚠️ |
| ps_percentile | — | — | 4 | ⚠️ 数据不足 | ⚠️ |
| roe_ttm / roa_ttm / revenue_growth / profit_growth | — | — | 1 | ⚠️ 季频，单点 | ⚠️ |

- [x] |IC| > 0.03（仅代表预测力，不代表方向），实测值：技术面因子 0.053–0.077（5 个全部通过）
  - ⚠️ 方向注意：5 个技术面因子 IC 均为**负值**（反转效应），实际使用必须做多低分位/做空高分位（或对因子取负号），不能按"IC 为正"直接做多高分位
- [ ] IC_IR > 0.5，实测值：最高 |IC_IR| = 0.491（momentum_5d），距目标差 0.009；pe/pb/ps/财务因子因数据不足无法计算
- [x] 无全零或全 NaN 因子列：已确认（所有有效数据因子均通过）
- [x] 因子数量 ≥ 10：已达标（17 个因子入库）

> **备注**：
> - momentum_5d IC_IR 从 -0.301 提升至 -0.491，已非常接近 0.5 目标
> - pe/pb/ps_percentile 数据不足原因：stock_daily_basic 仅有 3 个月历史（59 天），而因子算法需要 252 天滚动窗口
> - 季频财务因子（roe_ttm 等）结构上每次运行只产生 1 个日期点，无法计算 IC_IR；需要设计为"前向填充到交易日"后才可测量
> - IC/IR 自动测量已集成进 pytest，后续每次 `pytest -m module_factor_engine` 自动更新数据

---

## M3：ML 流水线

**覆盖模块：** ml_model + scoring

### 结构性门禁
- [x] `pytest -m module_ml_model` 全绿（2026-04-10 验收）
- [x] `pytest -m module_scoring` 全绿（2026-04-10 验收）

### 数值软目标（2026-04-10 实测）

- [ ] 训练 AUC > 0.55，实测值：**0.5226**（demo_rf_model，2025-05-23 预测 vs 2025-05-26 实际涨跌，n=5117，未达标）
- [x] feature importance 非空：已确认（demo_rf_model 训练时有特征重要性输出）
- [x] 打分覆盖率 > 80%，实测值：**93.2%**（5122/5497 只股票，✅）

> **备注**：AUC=0.5226，略高于随机水平（0.5），但未达 0.55 目标。模型基于历史因子数据训练，预测下一交易日涨跌；当前特征工程较简单，后续可增加更多因子维度或调整模型超参数。

---

## M4：策略回测

**覆盖模块：** backtest + portfolio

### 结构性门禁
- [x] `pytest -m module_backtest` 全绿（2026-04-10 验收）
- [x] `pytest -m module_portfolio` 全绿（2026-04-10 验收）

### 数值软目标（2026-04-10 实测，基于本地 strategy_backtest 表，2024-01-01 ~ 2025-06-30）

| 策略 | Sharpe | 最差单笔收益 | 总收益 | 胜率 | Sharpe ✅/❌ | 回撤 ✅/❌ |
|------|--------|------------|--------|------|------------|---------|
| MovingAverage | 5.92 | -10.67% | +194.9% | 71.8% | ✅ | ⚠️ 无法判定 |
| BollingerBands | 4.39 | -15.16% | +339.5% | 57.9% | ✅ | ⚠️ 无法判定 |
| PctChange | 3.37 | -19.35% | +395.9% | 51.9% | ✅ | ⚠️ 无法判定 |

- [x] Sharpe > 0.8，实测值：3.37 ~ 5.92（3 个策略全部通过）
- [ ] 最大回撤 < 30%：**未验收**。strategy_backtest 表没有组合最大回撤字段，上表"最差单笔收益"是单笔交易口径，不能替代组合净值最大回撤（后者通常显著更大）；需补充逐日净值的回撤统计后再验收
- [ ] 年化收益 > 基准（沪深300），实测值：___ （strategy_backtest 表无基准对比字段，待补充；未填写前本项保持未验收）
- [x] 组合权重之和 = 1.0（误差 < 1e-6）：合约测试已覆盖（pytest -m module_portfolio 全绿）

---

## M5：可靠性修复 + 语义层补齐

**覆盖模块：** data_jobs（增量修复） + signal_optimizer + event_archive + text2sql + data_health
**验收日期：** 2026-12-04
**设计/实施：** docs/plans/2026-12-04-reliability-and-semantic-layer-fixes-{design,implementation}.md
**上游分析：** docs/analysis/2026-12-04-功能分析与优化建议.md

### 结构性门禁
- [x] `pytest -m module_data_jobs` 全绿（260 passed）
- [x] `pytest -m module_signal_optimizer` 全绿（7 passed，新增 marker）
- [x] `pytest -m module_event_archive` 全绿（11 passed，新增 marker）
- [x] `pytest -m module_text2sql` 全绿（28 passed，新增 marker）
- [x] `pytest -m module_data_health` 全绿（6 passed，新增 marker）
- [x] 既有 8 个模块门禁全绿（factor_engine 100 / backtest 53 / portfolio 38 / scoring 21 / ml_model 46 / feature_engineering 18 / trial 7）
- [x] **全量 pytest：1224 passed / 1 skipped / 0 failed**（修复前基线：1200 passed / **5 failed**）

### 本轮修掉的 5 个红灯 / 静默失效
| # | 问题 | 修法 | 守护用例 |
|---|---|---|---|
| 1 | 财务同步遇空响应整体崩溃（KeyError: 'end_date'） | 归一化返回列齐全空表 + 单标的异常隔离 + 分组键兜底 | test_financial_fuyao_contract.py |
| 2 | 空目录被当成"已覆盖"→ 整表跳过真实缺数据 | 覆盖判定只认含 data.parquet 的分区 | test_empty_partition_dir_not_counted_as_covered |
| 3 | 同步后 0 行写入却"看起来成功" | 未覆盖 expected 明确 exit 1 + 打印原因 | test_empty_response_does_not_crash_job |
| 4 | 寻优 walk-forward 窗口为空 → apply 静默不写回 | 锚点不足自动降级并标 degraded/warning；无有效窗口拒绝写回并返回 error | test_signal_optimizer_service.py |
| 5 | 事件归档龙虎榜恒为空（4 天硬窗口） | 取 ≤ 目标日最近一期、全截面同期、暴露期次与滞后天数 | test_event_archive_service.py |

另有 1 项测试治理：`test_stock_service_search_contract.py` 从"源码字符串断言"改为行为契约
（源码断言在实现新增 include_delisted 参数时误报，且诱导改代码迎合字符串）。

### 数值软目标
- [x] 语义层 seed 后 `table_metadata` 15 张表（目标 ≥ 10）
- [x] `field_metadata` 154 个字段（目标 ≥ 100）
- [x] `business_dictionary` 39 条口径（目标 ≥ 30）
- [x] seed 幂等：连续执行两次行数不变（15 / 154 / 39 → 15 / 154 / 39）
- [x] 可查询表与执行器能力一致：4 张虚拟表字段与 `QueryExecutor.TABLE_COLUMNS` 完全一致
      （口径参考表显式标注"不可出现在 FROM"，避免 LLM 生成必然失败的 SQL）
- [x] `/api/data-health` 返回 13 个数据集条目（目标 ≥ 8），每条含 status/as_of/note

> **更正（M6）**：上面 M5 记的 `field_metadata` 154 字段是**手写策展清单口径**，
> 当时已与本地 parquet 漂移（含 21 个本地不存在的列、漏登记 42 个真实列）。
> M6 起字段改为按实测 schema 派生，实际为 **175**。

### 口径说明
- 财务三表按**报告期**判定新鲜度（与"最近已过披露截止日的报告期"比），不与交易日比
- 指数日线按 ts_code 分区、日期在文件列内，取文件内 trade_date 最大值
- 已随同步链下线的数据集（cyq_perf 等）不列入健康度清单，避免永久 missing 误导

---

## M6：语义层 schema 校准 + 硬违规收口

**覆盖模块：** text2sql（主）+ data_jobs（注册表 / marker）
**验收日期：** 2026-12-04
**触发：** PR #31 双轴审查（Standards / Spec）
**设计/实施：** docs/plans/2026-12-04-semantic-layer-schema-remediation-{design,implementation}.md

### 结构性门禁
- [x] `pytest -m module_text2sql` 全绿
- [x] `pytest -m module_data_jobs` 全绿（含新纳入的股票搜索行为契约）
- [x] 全量 pytest：**1234 passed / 1 skipped / 0 failed**

### 本轮修掉的问题
| # | 问题 | 修法 | 守护用例 |
|---|---|---|---|
| 1 | 语义层字段是手写策展清单，与本地数据漂移 | 字段按本地 parquet 实测 schema 派生；无数据时回退策展清单并标注未实测 | test_source_fields_derived_from_parquet_schema |
| 2 | `query_template` 恒为 0 行（四张表非空验收未达成） | 播种 10 条只读查询模板（只用可查询虚拟表与其真实列） | test_seed_populates_all_four_metadata_tables |
| 3 | 词典映射指向本地不存在的列 | 按等价列兜底并在描述留痕，仍无对应则清空映射 | test_dictionary_mapping_falls_back_when_column_absent |
| 4 | 旧 seed 落库的幻影列留在库里继续误导模型 | seed 清理陈旧字段行 | test_seed_removes_columns_absent_from_real_schema |
| 5 | 可查询 / 仅口径参考的隔离只在提示词层 | reference_only 读时派生并暴露给 dictionary API | test_dictionary_api_exposes_reference_only |
| 6 | 股票搜索契约无 marker，CI 门禁覆盖不到 | 纳入 module_data_jobs 并登记 acceptance/data_jobs.md | pytest -m module_data_jobs |
| 7 | 新 marker 注册滞后到第 3 个提交 | 提交历史重排：marker 注册 + CI 矩阵 + acceptance 建档与实现同提交 | 逐提交自检 |

### 数值软目标（以库实际行数为准）
- [x] `table_metadata` 15 张表（目标 ≥ 10）
- [x] `field_metadata` **175** 个字段（目标 ≥ 100；M5 的 154 是策展清单口径，已作废）
- [x] `business_dictionary` 39 条口径（目标 ≥ 30）
- [x] `query_template` **10** 条模板（目标 ≥ 8）
- [x] 幂等：连续两次 seed 行数不变（15 / 175 / 39 / 10 → 15 / 175 / 39 / 10）
- [x] 9 张源表按实测 schema 校准：**0 幻影列**，真实列 100% 收录
- [x] 词典映射 **0 悬空**（mapping_field 全部存在于 field_metadata）
- [x] bundle 内 (表, 字段) 无重复条目

### 口径说明
- 字段校准只对"本地有该表数据"的表生效；`factor_values`、`cyq_perf` 本地无数据，
  回退策展清单并在表描述里标注"未经实测校验"。
- 策展清单与本地 schema 冲突时**以 schema 为准**；口径映射改名走 FIELD_FALLBACKS 兜底表。
- 契约测试不依赖仓库 `data/`（CI 干净 clone 无 parquet），改用 tmp_path fixture parquet 驱动。

## M7：CI 门禁补登 + A2 降级比例回归 spec

日期：2026-12-04
基线：master @ `bf7f6d0`（PR #31 已合并）
设计：`docs/plans/2026-12-04-trial-ci-gate-and-degrade-ratio-design.md`

### 结构性门禁
- [x] `pytest -m module_ci_gates`（新增门禁：CI 矩阵 vs pytest.ini 一致性）
- [x] `pytest -m module_trial`（存量门禁，本次补进 CI 矩阵）
- [x] `pytest -m module_signal_optimizer`（A2 降级比例）

### 本轮修掉的问题
| # | 问题 | 修法 | 守护用例 |
|---|---|---|---|
| 1 | `module_trial` 已在 pytest.ini 注册、acceptance 已建档，但 CI 矩阵无对应 job——该模块实际无独立门禁 | CI 矩阵补 `module_trial` | test_ci_matrix_covers_all_registered_module_markers |
| 2 | 缺防复发机制：新增 marker 漏配 CI job 只能靠人工发现 | 新增 `module_ci_gates` 门禁，断言 pytest.ini 的 module_* marker ⊆ CI 矩阵 | 同上 |
| 3 | A2 降级比例写死 `avail // 4`（IS 75% / OOS 25%），偏离设计文档 60/40 | OOS 取离 avail×40% 最近的整数，IS = avail − OOS | test_chip_threshold_degrade_ratio_matches_spec_60_40 |

### 数值软目标
- [x] CI module-gates job 数 11 → **13**（新增 module_trial、module_ci_gates）
- [x] pytest.ini 注册 module_* marker 数 12 → **13**，CI 矩阵**全覆盖**（数量相等，覆盖率 100%）
- [x] A2 降级：`is_n + oos_n == avail`，各段 ≥1，降级后仍有 ≥1 个窗口
- [x] A2 降级：OOS 锚点数为离 avail×40% 最近的整数（实测 avail=5 → IS=3 / OOS=2）
- [x] 新建 `acceptance/ci_gates.md` 建档

### 口径说明
- "40%" 是整数锚点下的近似目标，契约断言"离 40% 最近的整数"
  （|oos_n − avail×0.4| ≤ 0.5），不用比例带——avail=3/4/6 时最优解占比为
  33%/50%/33%，本就在常见比例带外，带状容差会把合法实现误判为违规。
- CI 矩阵一致性契约归 `module_ci_gates`（横跨所有模块，不属任一业务模块），
  完整登记 pytest.ini + CI 矩阵 + acceptance 建档 + 测试文件 marker 四处。

## M8：审查遗留项收口（第一组：#9 / #11 / A1 / A4 / A3）

日期：2026-12-04
基线：master @ `d57102d`（PR #31 `bf7f6d0`、PR #32 `d57102d` 均已合并）
设计：`docs/plans/2026-12-04-review-closure-doc-orm-column-date-design.md`

### 结构性门禁
- [x] `pytest -m module_data_health`（#9 文案）
- [x] `pytest -m module_text2sql`（#11 ORM API 现代化）
- [x] `pytest -m module_data_jobs`（A1 空表列齐全 + A4 真实 parquet）
- [x] `pytest -m module_event_archive`（A3 日期格式守卫）

### 本轮修掉的问题
| # | 问题 | 修法 | 守护用例 |
|---|---|---|---|
| 1 | #9 data_health API docstring 写「写入」，实际只有只读 GET 端点 | 改为「只读 GET，不写数据；读取同样受 API_AUTH_TOKEN 门禁保护」 | 人工核对（不写源码字符串断言） |
| 2 | #11 语义层用 `Model.query.get()`（SQLAlchemy 2.0 LegacyAPIWarning） | 4 处改 `db.session.get(Model, pk)` | test_semantic_layer_paths_raise_no_legacy_sqlalchemy_warning |
| 3 | A1 空表不建 ann_date 列（spec §2 A1 列齐全空表） | 空表补 ann_date 空列；非空表语义不动 | test_financial_empty_frame_keeps_all_key_columns |
| 4 | A4 股票搜索契约 monkeypatch 掉 parquet 读取路径 | 改用 tmp_path 真实临时 parquet | test_reader_filters_by_code_or_name_and_drops_delisted |
| 5 | A3 龙虎榜期次按原始 date 字符串比较，格式不符静默恒空 | 双格式解析 + 按解析后日期取数 + 解析失败计数上报 | test_compute_finds_period_when_archive_date_uses_dashed_format / test_compute_reports_unparsable_archive_date_format |

### 数值软目标
- [x] 语义层落库与读提示词路径 LegacyAPIWarning 计数 = **0**
- [x] A1 空表输出列 = **3**（ts_code/end_date/ann_date），"nan"/"None" 文本 = **0**
- [x] A3 合法格式期次 → `dragon_tiger_date` 归一化为 YYYYMMDD 且 `dragon_tiger` > 0
- [x] A3 非法格式 → `dragon_tiger_date` = None 且 `dragon_tiger_date_parse_errors` > 0
- [x] 全量 pytest：**1242 passed / 1 skipped / 0 failed**（基线 1237 → +5 条新契约）
- [x] 13 个 module 门禁逐个绿

### 口径说明
- A1 只在**空表**补列：非空表补列会让缺失公告日被 `astype(str)` 写成 "nan"/"None"
  文本，落到 PIT 打点路径（`fundamental_pit_service` / `factor_engine._point_in_time_stamp`），
  属超范围行为变更，另案。
- A3 放宽到 YYYY-MM-DD：历史/手工分区目录名可能带横线，两种格式都认才不会静默恒空；
  前视守卫（`parsed <= target`）不变，未来期次仍不可用。
- 本轮不新增 marker，CI 矩阵无需改动；`module_ci_gates` 矩阵一致性契约仍全绿。
- 历史代码里仍有 14 处 `.query.get()`（assistant_service / models/* 等，PR #31 之前的
  代码），不属本轮范围，另案。

