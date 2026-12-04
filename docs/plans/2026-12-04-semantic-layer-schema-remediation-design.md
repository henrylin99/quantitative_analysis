# 语义层 Schema 修正 + 硬违规收口 · 设计文档

日期：2026-12-04
基线：PR #31 分支 `fix/reliability-and-semantic-layer`（HEAD 345a35a）
触发：PR #31 双轴审查（Standards / Spec）结论
上游设计：docs/plans/2026-12-04-reliability-and-semantic-layer-fixes-design.md

## 1. 目标

只修审查点名的两类问题，不扩范围：

### 1.1 硬违规（Standards 轴，CLAUDE.md 明文规范）

| # | 硬违规 | 修法 |
| --- | --- | --- |
| H1 | `marker 必打`：`tests/services/test_stock_service_search_contract.py` 无任何 marker，不在 CI module-gates 覆盖内 | 打 `module_data_jobs`（该契约验的是 stock_basic 读取路径，属数据入口模块），并在 `acceptance/data_jobs.md` 登记 |
| H2 | `marker 注册滞后`：229ca98/78c2231 已引入新 marker，pytest.ini + CI 矩阵直到 4143924 才补 → 中间提交态 CI 无该模块门禁 job | 重建提交历史：每个引入新 marker 的提交，同步带上 pytest.ini 注册 + CI 矩阵项 + acceptance 建档 |
| H3 | `模块注册表漏登`：`acceptance/data_jobs.md` 缺 `test_financial_fuyao_contract.py`（本批新增 3 合约）与 `test_data_governance.py` | 两项都补进 `acceptance/data_jobs.md` 合约表 |

### 1.2 语义层偏差（Spec 轴，`module_text2sql`）

| # | 偏差 | 修法 |
| --- | --- | --- |
| S1 | `query_template` 从未播种 → 上游设计 §3 B1「验收：seed 后四张表非空」未达成（实测 0 行） | 播种一批只读查询模板（SQLite 方言，只用 4 张可查询虚拟表），按主键 upsert |
| S2 | 元数据是手写策展清单，不是"从 parquet 实际 schema 生成" → 已漂移：income_statement 声明本地不存在的 `total_revenue`/`total_costs`/`diluted_eps`；balance_sheet 的 `total_hldr_eqy_inc_min_int` 实为 `total_hldr_eqy_exc_min_int`；真实存在的 `oper_cost` 未声明 | 字段集改为**从本地 parquet 实测 schema 派生**：剔除本地不存在的列、补全真实存在但未策展的列；无本地数据的表回退策展清单并在描述里标注"未经实测" |
| S3 | "可查询 vs 仅口径参考"隔离只存在于提示词层：`/api/text2sql/dictionary` 直接返回 `to_dict()`，不带 `reference_only` | 隔离改为**读时派生**（对照执行器 `TABLE_COLUMNS`，不落库就不会漂移），并接到 dictionary API |

### 1.3 顺带收口（judgement call，改动面小）

- 词典→提示词渲染器去重：`ai/prompts.py` 与 `llm_service.py` 各写一份同构渲染，改用 `text2sql_semantics` 里的同一份。
- 删除无消费者的 `build_prompt_context()["table_meta"]`。
- `load_business_dictionary()` 接入 dictionary API（消除死代码，同时兑现 S3）。

## 2. 设计

### 2.1 schema 派生（核心）

新增 `_parquet_columns(rel_path, data_root)`：在 `data_root` 下定位该表最新分区的 `data.parquet`，用 pyarrow **只读元数据**取列名与类型（不读数据行，代价可忽略），返回 `{列名: 类型}`；文件不存在返回 `None`。

**data_root 必须可参数化**（`build_metadata(data_root=...)` / `seed_metadata(data_root=...)`）：CI 是干净 clone，`data/` 被 gitignore、没有任何 parquet，契约测试若依赖真实 `data/` 就只能空转或直接失败。因此测试用 `tmp_path` 造 fixture parquet 断言派生行为，真实 `data/` 只用于开发期自检，不进 CI 门禁。

字段集组装（仅对"口径参考表"，即源表）：

1. 有本地数据：**字段集 = (策展 common ∪ 策展 fields ∩ 真实列) ∪ (真实列 − 策展列)**。
   - 策展但本地不存在 → 剔除（消掉幻影列）。
   - 真实但未策展 → 补进元数据，描述写明"本地 parquet 实测存在，暂无策展口径"。
   - 类型：策展类型优先，否则用 parquet 实测类型映射到 TEXT/NUMERIC/DATE。
2. 无本地数据（如 `factor_values`、`cyq_perf`）：回退策展清单，描述追加"本地无该表数据，字段来自策展清单（未经实测校验）"。

"可查询虚拟表"的字段**仍从 `QueryExecutor.TABLE_COLUMNS` 派生**（执行器契约就是真相，宽表里的因子列是否已落盘是运行时数据问题，不是 schema 问题）。

表描述追加 schema 校验状态与实测分区日期，让"这份元数据校没校过"在库里可见。

### 2.1b 契约测试的两层结构（关键）

| 层 | 场景 | 断言 |
| --- | --- | --- |
| 派生层 | `tmp_path` 造 fixture parquet（如 income_statement 只有 revenue/oper_cost，没有 total_revenue） | 幻影列被剔除、真实列被补全、落库字段 100% 属于 fixture schema |
| 回退层 | `tmp_path` 为空（模拟无数据环境，如 `scripts/seed_text2sql_metadata.py` 在干净 clone 上跑） | 回退策展清单；**该层允许出现策展幻影列**，只断言"描述标注未经实测校验" |

回退层单独成条测试并写明它允许幻影列——否则门禁要么空转，要么逼着实现去伪造本地数据。

### 2.2 词典映射校验

对每条口径：若 `mapping_table` 是源表且该表有本地 schema：

- `mapping_field` 存在 → 保留。
- 不存在 → 先查兜底别名表（如 `total_revenue→revenue`、`total_hldr_eqy_inc_min_int→total_hldr_eqy_exc_min_int`），命中则改指并追加说明；未命中则**清空映射**（保留口径文字与公式，不指向不存在的列），追加"本地无该列"说明。

不可静默：改指/清空都要写进 seed 的统计与日志。

### 2.3 query_template 播种

新增 `QUERY_TEMPLATES`（策展）：每条含 `template_id`/`template_name`/`intent_pattern`/`sql_template`/`parameters`。

- SQL 只用 4 张可查询虚拟表的 SQL 列名（`TABLE_COLUMNS` 左值），单条 SELECT，符合 `validate_readonly_sql`。
- 参数用 `{name}` 占位，`parameters` 里声明名称与说明。
- 按主键 `template_id` upsert → 幂等。

### 2.4 隔离读时派生

`load_business_dictionary()` 给每条加 `reference_only = mapping_table 不在可查询表集合`；`/api/text2sql/dictionary` 改用它。不落库的原因：可查询表集合会随执行器演进，落库必然漂移；读时对照 `TABLE_COLUMNS` 永远一致。

### 2.5 marker 与注册表收口

- `test_stock_service_search_contract.py` 加 `pytestmark = pytest.mark.module_data_jobs`。
- `acceptance/data_jobs.md` 合约表补 3 行：`test_financial_fuyao_contract.py`、`test_data_governance.py`、`test_stock_service_search_contract.py`。
- 提交历史重建：见 §6。

## 3. 验收标准（仓库 harness 规则要求前置）

### 3.1 结构性合约（自动，硬门禁）

| 模块 | 合约 | 测试文件 | Marker |
| --- | --- | --- | --- |
| text2sql | 四表非空 + 字段按 schema 派生（fixture parquet 驱动，含无数据回退路径）+ 词典映射指向真实字段 | tests/services/test_text2sql_metadata_seed.py | module_text2sql |
| data_jobs | 股票搜索行为契约纳入门禁 | tests/services/test_stock_service_search_contract.py | module_data_jobs |

### 3.2 数值软目标（记录到 acceptance/milestones.md）

- 语义层规模：table_metadata ≥ 10、field_metadata ≥ 100、business_dictionary ≥ 30、**query_template ≥ 8**
- schema 派生（以 fixture parquet 驱动，不依赖 CI 上的 data/）：**落库字段 100% 是真实 parquet 列**（0 幻影列），且真实列 100% 被收录
- 词典映射：mapping_field **100%** 存在于 field_metadata（0 悬空映射）
- 全量 pytest **0 failed**（基线 1224 passed / 1 skipped / 0 failed）

### 3.3 模块顺序

module_text2sql 门禁全绿 → 再做 module_data_jobs 登记 → 最后全量回归。

## 4. 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| schema 派生后字段数下降（幻影列被剔除） | 数值目标按"真实列"口径记，不再用旧的 154；真实列反而补全，模型看到的字段更接近可取数范围 |
| 本地无数据时回退策展清单 → 仍可能漂移 | 描述里标注"未经实测校验"；有数据后重跑 seed 即自动校正 |
| dictionary 映射被清空 → 口径丢失 | 只清空"指向不存在列"的映射，口径文字与公式保留；兜底别名表覆盖已知改名 |
| 历史重建 force-push | PR 未合并且无 review，重建后逐提交自检（每个提交 marker 注册齐全） |

## 5. 本轮不做（审查里其它发现，另案排期）

- A2 降级比例 75/25 偏离 spec 的 60/40（signal_optimizer）
- A1 空表缺 ann_date 列；A4 未用真实临时 parquet 断言；B2 未复用 governance 分区逻辑
- scope creep 项：`/api/data-health/summary`、`run_system.py` 自动播种
- 上游设计 §7 全部排除项

## 6. 提交历史重建方案

| 新提交 | 内容 | 顺带满足 |
| --- | --- | --- |
| C1 | A 批：财务同步/寻优/事件归档修复 + 其合约测试 + pytest.ini 两个 marker + CI 矩阵两项 + acceptance/{signal_optimizer,event_archive}.md | H2 |
| C2 | B 批：语义层 + 数据健康度 + 其测试 + pytest.ini 两个 marker + CI 矩阵两项 + acceptance/{text2sql,data_health}.md | H2 |
| C3 | 验收文档与设计文档 + acceptance/milestones.md | — |
| C4 | CI 文档契约追踪（11 份文档 + .gitignore 说明） | — |
| C5 | 本轮修复：schema 派生 + 四表非空 + 隔离暴露 + marker/注册表收口 + 设计文档 | H1/H3/S1/S2/S3 |
