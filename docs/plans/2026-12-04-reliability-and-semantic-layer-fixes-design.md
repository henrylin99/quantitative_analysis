# 可靠性修复 + 语义层补齐 · 设计文档

日期：2026-12-04
基线：master（干净工作区），全量 pytest **1200 passed / 5 failed / 1 skipped**
上游分析：docs/analysis/2026-12-04-功能分析与优化建议.md

## 1. 目标

把"已实现但会静默失效/崩溃"的主路径修成确定性行为，并补上两处最大的产品闭环缺口：

| 批次 | 目标 | 对应分析条目 |
| --- | --- | --- |
| A | 4 处真实红灯/静默失效修绿 | 1.1 – 1.4 |
| B | Text2SQL 语义层从空壳变为可用；统一数据健康度出口 | 2.1 / 2.2 |

**不在本轮范围**：实盘对接、ML 漂移与自动重训、港美股内核抽取（3.1）、执行模型共享（2.4）——
这三项是跨文件大重构，需要单独排期，见 §7。

## 2. 批次 A：可靠性修复（4 项）

### A1 财务同步空响应整体崩溃（module_data_jobs）

- **现象**：扶摇对某标的返回空 items → financial_items_to_frame 返回**无列空 DataFrame** →
  frame.groupby("end_date") 抛 KeyError: 'end_date'。try/except 只包住 API 调用，
  归一化与分组在保护范围外 → **一个标的空返回即中断整张表**。
- **附带缺陷**：latest_partition_date 只看 day=* 目录是否存在，**空目录也算"已覆盖"**
  → 真实缺数据时作业会整表跳过。
- **附带缺陷**：测试用 20260630 硬编码"已覆盖期"，依赖真实时钟 → 2026-10-31 后必然失效
  （expected 变为 20260930）。
- **设计**
  1. financial_items_to_frame：空输入返回**列齐全**的空表（ts_code/end_date/ann_date）。
  2. _sync_table：空 frame 跳过该标的并计数，不中断。
  3. 新增 _latest_data_partition_date()：**只认含真实 parquet 数据的分区**为"已覆盖"。
  4. 同步后若 written_rows == 0 且本地仍未覆盖 → 明确判定作业失败（exit 1）并打印原因。
- **不做**：不改公共 latest_partition_date 语义（影响面大），覆盖判定收敛在 financial_fuyao 内。

### A2 信号参数寻优 walk-forward 空窗口 → apply 静默失效（module_signal_optimizer，新 marker）

- **现象**：锚点只取 dates[::horizon]（每 horizon 一个），窗口条件
  i + is_n + oos_n <= len(anchors)。面板短时锚点不足 → 窗口数 0 → param_counts 为空 →
  result["applied"] 根本不写入，**页面显示"寻优完成"但参数一个没落盘，且无任何 error/warning**。
- **根因（测试侧）**：测试 stub 用 pd.date_range("2026-01-01", periods=160, freq="B") 硬编码日期，
  6 个月窗口只覆盖到 2026-08-12；随真实时钟推进（今天 2026-12-04），面板从 ~124 天缩到 **52 天**，
  锚点 10 < 需要的 12 → 窗口清零。**时钟漂移型测试腐烂**。
- **设计**
  1. 实现侧：锚点不足时**自动降级** IS/OOS 长度（IS≈60%、OOS≈40%，各 ≥1）保证至少 1 个窗口，
     并在结果里显式标注 degraded、实际 is_n/oos_n、warning。
  2. 锚点极少（< 3）→ 返回明确 error，不做任何寻优。
  3. apply=True 但无有效窗口 → 返回 error 并**拒绝写回**，绝不静默。
  4. 测试侧：stub 改为**相对当前日期**生成数据，消除时钟漂移。
- **不变**：评估口径（T+1 开盘、非重叠锚点、链式超额 vs universe 等权）不动。

### A3 事件归档龙虎榜缺失（module_event_archive，新 marker）

- **现象**：limit_up=2、break=1 正常，唯独 dragon_tiger=0；
  dragon_tiger_net_rate 因子与龙虎榜超额统计长期空样本。
- **根因**：三池归档写 date=datetime.now()，龙虎榜写 date=payload.trade_date（**两个分区日期不同源**）；
  compute_and_save 的回退窗口硬编码"前 4 个自然日" → 龙虎榜期次早于 4 天就整段丢弃。
  节假日（>4 天）或 API 期次落后时**恒为空**。
- **设计**
  1. 回退逻辑改为：取 **≤ 目标日期的最近一期**龙虎榜归档（不做 4 天硬上限），
     全截面取**同一期**（保证截面一致、无前视）。
  2. 结果显式暴露 dragon_tiger_date（所用期次）与 dragon_tiger_stale_days（滞后天数），
     陈旧度可见而非静默降级。
  3. 保留"未来期次不使用"的前视守卫。

### A4 契约测试断言源码字符串（测试治理，无模块 marker）

- **现象**：tests/services/test_stock_service_search_contract.py:9 断言源码里存在
  "def get_stock_list(industry=None, area=None, search=None, page=1, page_size=20):"。
  实现新增 include_delisted（退市股剔除）后字符串不匹配 → 红灯。
- **风险**：源码文本断言不验证行为，且诱导后来者**改代码迎合字符串**。
- **设计**：改为**行为契约**——桩住 data_reader 断言 search/include_delisted 参数透传；
  再对 ParquetDataReader.get_stock_basic_list 用真实临时 parquet 断言过滤行为。

## 3. 批次 B：语义层与数据健康度

### B1 Text2SQL 语义层 seed（module_text2sql，新 marker）

- **事实**：table_metadata / field_metadata / query_template / business_dictionary
  四张表 **0 行**，全仓**没有任何 seed 脚本** → LLM 只能靠物理字段名猜口径。
- **设计**
  1. 新增 scripts/seed_text2sql_metadata.py：
     - 从 parquet 宽表实际 schema 生成表/字段元数据（表名、别名、业务域、字段类型、描述）；
     - 业务词典落 **30+ 高频口径**（归母净利/净利润、TTM/年化、复权/不复权、是否 PIT、
       PE(TTM)/PE(静)、换手率口径等），每条写清取值列、是否 TTM、是否复权、是否 PIT。
  2. 幂等：按主键 upsert，重复执行不产生重复行；支持 --dry-run。
  3. 口径词典同时可被 Text2SQL 与 AI 工作台读取（提供统一读取函数）。
- **验收**：seed 后四张表非空；pytest -m module_text2sql 全绿。

### B2 统一数据健康度出口（module_data_health，新 marker）

- **事实**：巡检散在 wide_table_status、data_governance_service、init_orchestrator、各页面自身，
  **口径不统一** → 用户分不清"没下载/失败/在跑/当天本就没数据"。
- **设计**
  1. 新增 app/services/data_health_service.py：汇总各数据集 as-of 交易日、覆盖率、
     最新任务状态、降级原因；复用既有 wide_table_status 与 governance 逻辑，不重复实现。
  2. 新增 GET /api/data-health（受既有 Token 门禁保护）。
  3. 聚合结果附 generated_at 与逐项 as_of/coverage/note。

## 4. 验收标准（仓库 harness 规则要求前置）

### 4.1 结构性合约（自动，硬门禁）

| 模块 | 合约 | 测试文件 | Marker |
| --- | --- | --- | --- |
| data_jobs | 财务同步空响应不崩溃 + 空分区不算已覆盖 | tests/data_jobs/test_financial_fuyao_contract.py | module_data_jobs |
| signal_optimizer | 寻优窗口降级/拒绝写回契约 | tests/services/test_signal_optimizer_service.py | module_signal_optimizer（新增） |
| event_archive | 龙虎榜最近期次 + 陈旧度可见 | tests/services/test_event_archive_service.py | module_event_archive（新增） |
| text2sql | 语义层 seed 幂等 + 口径词典 | tests/services/test_text2sql_metadata_seed.py | module_text2sql（新增） |
| data_health | 数据健康度聚合 API 合约 | tests/api/test_data_health_api.py | module_data_health（新增） |
| data_jobs | 股票搜索行为契约（替代源码断言） | tests/services/test_stock_service_search_contract.py | module_data_jobs |

新增 marker 需同步：pytest.ini 注册、acceptance/<module>.md 建档、
CI .github/workflows/test.yml 的 module-gates 矩阵。

### 4.2 数值软目标（里程碑人工确认，记录到 acceptance/milestones.md）

- 批次 A：**全量 pytest 0 failed**（当前基线 5 failed）；新增模块 marker 全绿。
- 批次 B1：语义层 seed 后 table_metadata ≥ 10 张表、field_metadata ≥ 100 字段、
  business_dictionary ≥ 30 条口径；重复执行行数不变（幂等）。
- 批次 B2：/api/data-health 返回数据集条目 ≥ 8（覆盖日线/财务/资金流/指数/因子/分钟线等），
  每条含 as_of 或明确的 note。

### 4.3 模块顺序

模块 marker 测试全绿前不进入下一模块实现：
module_data_jobs → module_signal_optimizer → module_event_archive →
module_text2sql → module_data_health；A4（测试治理）随 A3 后执行。

## 5. 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| 财务作业"已覆盖"判定收紧 → 原本跳过的作业开始真拉取 | 仅在**分区无数据文件**时触发；有数据的分区行为不变 |
| 寻优窗口降级 → 统计意义变弱 | 结果标 degraded + warning；UI 可见；锚点 < 3 直接报错 |
| 龙虎榜去掉 4 天上限 → 可能用到较旧期次 | 全截面同期、≤ 目标日期（无前视）、陈旧天数显式暴露 |
| 语义层 seed 覆盖用户自建元数据 | 按主键 upsert 且只写系统字段；--dry-run 可先看 |

## 6. 执行顺序

1. 写/修结构性合约测试（预期红）——先红后绿
2. 按模块顺序实现，每个模块 marker 全绿后再进下一模块
3. 全量 pytest 回归（目标 0 failed）
4. acceptance/milestones.md 记录验收结果；同步 README 能力现状表

## 7. 本轮不做（需单独排期）

- 2.3 ML 漂移阈值告警 + 自动重训（跨 ml_models / 训练作业 / 盘后链）
- 2.4 回测与模拟盘共享 ExecutionModel（重构回测执行假设）
- 3.1 港美股分析内核抽取（约 4600 行近乎逐字重复，回归面大）
- 3.2 ml_factor_api.py 按域拆 blueprint（78 路由）
- 3.3 CI 前端门禁、3.4 请求级可观测性、3.5 verify-ready（工程项，可随时插入）
