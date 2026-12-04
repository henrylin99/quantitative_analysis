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

### 口径说明
- 财务三表按**报告期**判定新鲜度（与"最近已过披露截止日的报告期"比），不与交易日比
- 指数日线按 ts_code 分区、日期在文件列内，取文件内 trade_date 最大值
- 已随同步链下线的数据集（cyq_perf 等）不列入健康度清单，避免永久 missing 误导
