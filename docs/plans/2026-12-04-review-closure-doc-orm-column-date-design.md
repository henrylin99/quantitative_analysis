# 设计：PR #31 双轴审查遗留项收口（第一组：#9 / #11 / A1 / A4 / A3）

日期：2026-12-04
基线：master @ `d57102d`（PR #31 `bf7f6d0`、PR #32 `d57102d` 均已合并）
上游文档：PR #31 双轴审查报告（Standards 11 项 / Spec 12 项）

## 1. 目标与范围

PR #31 的双轴审查共报 23 项。已收口：3 处硬违规 + 3 项语义层偏差（PR #31）、
A2 降级比例 + `module_trial` CI 门禁（PR #32）。

本设计处理**剩余项中改动面小、可在本轮独立验收**的 5 项：

| 编号 | 来源 | 问题摘要 | 所属模块 | 改动面 |
|---|---|---|---|---|
| #9 | Standards judgement call | `data_health_api` docstring 写「写入」，实际只有只读 GET 端点 | module_data_health | 1 处 docstring |
| #11 | Standards judgement call | `text2sql_semantics` 用 `Model.query.get()`（SQLAlchemy 2.0 弃用告警） | module_text2sql | 4 处调用 |
| A1 | Spec (a)-3 | 空表列不齐：`financial_items_to_frame` 空响应不建 `ann_date` 列 | module_data_jobs | 归一化层 1 处 |
| A4 | Spec (a)-4 | 股票搜索契约 monkeypatch 掉 parquet 读取路径，未用真实临时 parquet | module_data_jobs | 1 个测试文件 |
| A3 | Spec (c)-3 | 龙虎榜期次按原始 `date` 字符串比较，格式不符时静默恒空 | module_event_archive | `compute_and_save` 日期分支 |

不在本轮：#6 / #8 / #10（需重构或需单独评估）、A2 之外的语义层扩展、前端 UI。
见 §6。

## 2. 逐项设计

### 2.1 #9 误导性文案（Mysterious Name）

`app/api/data_health_api.py:6` 写着「写入受全局 API_AUTH_TOKEN 门禁保护」，
但该 blueprint 只有两个 GET 只读端点，没有写入路径——读代码的人会误以为
存在写操作与独立的写门禁。

改法：docstring 改为「两个端点都是只读 GET，不写任何数据；读取同样受全局
API_AUTH_TOKEN 门禁保护」。

**不写测试**：CLAUDE.md 禁止源码字符串断言型测试，文案正确性靠人工核对，
不引入只断言 docstring 文本的伪契约。

### 2.2 #11 SQLAlchemy 2.0 弃用 API

`app/services/text2sql_semantics.py` 有 4 处 `Model.query.get()`：

- `seed_metadata()`：`TableMetadata.query.get(table_name)`、
  `FieldMetadata.query.get((table_name, field_name))`（复合主键）、
  `QueryTemplate.query.get(template_id)`
- `load_queryable_table_hints()`：`TableMetadata.query.get(table)`

SQLAlchemy 2.0 把 `Query.get()` 标为 legacy（`LegacyAPIWarning`），要求改用
`Session.get(Model, pk)`。本仓 `requirements.txt` 写的是 `SQLAlchemy>=2.0.0`
（实装 2.0.50），因此这些调用每次都产生弃用告警。

改法：`Model.query.get(pk)` → `db.session.get(Model, pk)`。
复合主键 `FieldMetadata(table_name, field_name)` 用元组主键形式，
`Session.get()` 原生支持。非空表语义、幂等性、created/updated 统计口径不变。

**范围界定**：全仓仍有 14 处 `.query.get()`，集中在 `assistant_service`、
`ai_assistant_api`、`models/risk_alert.py`、`models/realtime_report.py`、
`models/portfolio_position.py`、`models/text2sql_metadata.py`——都是
PR #31 之前的历史代码。本轮只改 PR #31 新写的 `text2sql_semantics.py`，
历史代码另案（§6）。

守护方式：**行为契约**（不是源码字符串断言）——用
`warnings.catch_warnings(record=True)` 捕获 `sqlalchemy.exc.LegacyAPIWarning`，
跑一遍 seed + 读提示词路径，断言一条都不出现。

### 2.3 A1 空表列齐全

`app/utils/data_sources/fuyao_normalize.py:financial_items_to_frame` 对空响应
只补 `ts_code` / `end_date` 两列，`ann_date` 不建列，违反 spec §2 A1
「列齐全空表（ts_code/end_date/ann_date）」。

改法：**只在整表为空时**补 `ann_date` 空列（dtype=object）。

为什么限定在空表：
- 唯一生产调用方 `financial_fuyao._sync_table` 遇到 `frame.empty` 直接跳过，
  空表从不落盘，改动只影响内存中的 schema 一致性；
- 非空表若补 `ann_date` 列，后续 `astype(str)` 会把缺失公告日写成
  `"nan"` / `"None"` 文本，正是该函数原注释要避免的（PIT 打点路径上
  `fundamental_pit_service` / `factor_engine._point_in_time_stamp` 依赖
  公告日语义）。**本轮不动非空表的字符串化语义**，另案评估。

守护方式：契约测试同时锁定两条——
1. 空表必须含 `ts_code` / `end_date` / `ann_date` 三列且无 `"nan"` 文本；
2. 非空表行为不变（源数据无披露日 → 仍无 `ann_date` 列）。

### 2.4 A4 用真实 parquet 断言过滤行为

spec §2 A4 要求「对 `ParquetDataReader.get_stock_basic_list` 用**真实临时
parquet** 断言过滤行为」，但 `tests/services/test_stock_service_search_contract.py`
用 `monkeypatch.setattr(reader, "get_stock_basic", ...)` 返回内存 DataFrame，
parquet 读取路径（含 mtime 缓存、列类型）根本没跑到。

改法：把 `stock_basic.parquet` 真实写进 `tmp_path`，用
`ParquetDataReader(data_dir=str(tmp_path))` 读，过滤断言不变
（按名称命中、按代码命中、默认剔除退市股、`include_delisted=True` 保留）。

本项**不涉及实现变更**，是测试质量升级：写完即为绿（红绿反转验证通过
"故意改坏读取路径 → 用例变红"）。

### 2.5 A3 龙虎榜期次日期格式守卫

`app/services/event_archive_service.py:compute_and_save` 取「最近一期龙虎榜」：

```python
parsed = pd.to_datetime(dragon_all["date"], format="%Y%m%d", errors="coerce")
past = dragon_all[parsed <= target]
if not past.empty:
    latest_dt = parsed[past.index].max()
    latest = latest_dt.strftime("%Y%m%d")
    dragon = past[past["date"].astype(str) == latest]   # ← 拿原始字符串比
```

三个问题：

1. **格式不符静默恒空**：`date` 列不是 `%Y%m%d` 时 `errors="coerce"` 全部
   变 NaT → `past` 为空 → 龙虎榜因子恒为 0，没有任何信号（这正是 A3 想根治的
   症状，只是换了个触发条件）。
2. **期次与数据可能不一致**：期次由解析后的 `latest_dt` 决定，取数却按原始
   字符串比较；两者只要不完全同步，就会出现「陈旧度可见而数据为空」。
3. **无诊断**：解析失败的行数既不计数也不上报。

改法：

- 新增模块内私有函数 `_parse_archive_dates(raw)`：先按 `%Y%m%d` 解析，
  再用 `%Y-%m-%d` 兜底（两种格式都认），其余置 NaT；输入统一 `astype(str).str.strip()`。
- 期次选择一律按**解析后的**日期比较（`parsed == latest_dt`），
  不再拿原始字符串比——期次与取数必然同源。
- **格式守卫**：解析失败的行数计入 `dragon_tiger_date_parse_errors` 并
  `logger.warning` 显式上报；一个都解析不出来时**不谎报期次**
  （`dragon_tiger_date` 保持 `None`）。

不改变的部分：目标日之后的前视守卫（`parsed <= target`）、`%Y%m%d` 输出格式、
`dragon_tiger_stale_days` 滞后天数口径。

## 3. 验收标准

### 3.1 结构性合约（自动，硬门禁）

| 合约 | 测试文件 | Marker |
|---|---|---|
| 语义层落库/读路径不触发 SQLAlchemy 2.0 弃用告警 | tests/services/test_text2sql_metadata_seed.py | module_text2sql |
| 财务归一化空表列齐全 + 非空表语义不变 | tests/data_jobs/test_financial_fuyao_contract.py | module_data_jobs |
| 股票搜索过滤走真实 parquet 读取路径 | tests/services/test_stock_service_search_contract.py | module_data_jobs |
| 龙虎榜期次日期格式守卫 + 期次与数据一致 | tests/services/test_event_archive_service.py | module_event_archive |

新增契约全部落在**已有 marker** 的既有测试文件里，不引入新 marker，
因此 CI 矩阵无需改动（`module_ci_gates` 的矩阵一致性契约仍应全绿）。

### 3.2 数值软目标

- #11：`pytest -m module_text2sql` 全程 `LegacyAPIWarning` 计数 = **0**
- A1：空表输出列数 = 3（ts_code/end_date/ann_date），`ann_date` 文本值中
  `"nan"` / `"None"` 出现次数 = **0**
- A3：合法格式期次 `dragon_tiger_date` = `YYYYMMDD` 且 `dragon_tiger` > 0；
  非法格式 `dragon_tiger_date` = `None` 且
  `dragon_tiger_date_parse_errors` > 0
- 全量 `pytest -q`：**0 failed**（基线 1237 passed / 1 skipped，本轮新增 4 条契约）

### 3.3 模块顺序

按 CLAUDE.md「模块 marker 测试全绿前，不得开始下一模块的实现」：

1. `module_data_health`（#9，纯文案）→ `pytest -m module_data_health` 绿
2. `module_text2sql`（#11）→ `pytest -m module_text2sql` 绿
3. `module_data_jobs`（A1 + A4）→ `pytest -m module_data_jobs` 绿
4. `module_event_archive`（A3）→ `pytest -m module_event_archive` 绿

## 4. 风险与回滚

| 风险 | 缓解 |
|---|---|
| `db.session.get()` 与 `Query.get()` 语义差异（复合主键 / 无 app context） | 契约测试覆盖复合主键 upsert 与幂等；`load_queryable_table_hints` 原有 try/except 兜底保留 |
| 非空表 `ann_date` 语义被顺手改掉 | A1 只在空表补列；契约测试锁定非空表行为不变 |
| A3 放宽日期格式后误取未来期次 | 仍以 `parsed <= target` 做前视守卫，既有前视契约 `test_compute_ignores_future_dragon_tiger_period` 继续守护 |
| 解析失败行被静默丢弃 | 计入 `dragon_tiger_date_parse_errors` 并 warning 上报，不再静默 |

回滚：本轮为纯增量（1 个新返回键 + 4 处 ORM 调用替换 + 1 处列补齐 + 1 个测试重写），
`git revert` 即可，无数据迁移。

## 5. 本轮不做

- #6（`data_health_service` 引入 dataclass/enum）、#8（`_ok/_error` 统一）、
  #10（`data_health_service` 直读作业状态）：改动面大，需连带回归门禁，另案。
- 历史代码里的 14 处 `.query.get()`：不属 PR #31 产物，另案。
- 非空表 `ann_date` 的 `"nan"` 文本问题：PIT 路径语义变更需单独验证，另案。
- `docs/` 与 `.github/` 仍被 `.gitignore` 忽略，本轮新增文档需 `git add -f`。

## 6. 提交历史

按 M6/M7 的做法：marker 注册与实现同提交（避免"注册滞后"重演）。
本轮不新增 marker，因此无注册提交；每条提交自带 acceptance 注册表条目。
