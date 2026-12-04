# 可靠性修复 + 语义层补齐 · 实施计划

设计文档：docs/plans/2026-12-04-reliability-and-semantic-layer-fixes-design.md
基线：master，全量 pytest 1200 passed / 5 failed / 1 skipped

## Task 列表

### T0 计划与验收前置
- [x] T0.1 写设计文档（含「验收标准」节：结构性合约 + 数值软目标）
- [x] T0.2 写实施计划
- [x] T0.3 pytest.ini 注册新 marker（module_signal_optimizer / module_event_archive /
      module_text2sql / module_data_health）
- [x] T0.4 acceptance/ 新建 4 份模块文档 + CI module-gates 矩阵补新 marker

### T1 [module_data_jobs] 财务同步空响应崩溃
- [x] T1.1 写契约测试（预期红）：空 items 不抛 KeyError；空分区不算已覆盖；写入 0 行判定失败
- [x] T1.2 实现：financial_items_to_frame 空输入返回列齐全空表
- [x] T1.3 实现：_sync_table 空 frame 跳过标的
- [x] T1.4 实现：新增 _latest_data_partition_date()（只认有数据的分区）
- [x] T1.5 实现：未写入任何数据且未覆盖 expected → exit 1 + 明确原因
- [x] T1.6 修测试时钟漂移：动态用 expected_latest_period(date.today())
- [x] T1.7 验收：pytest -m module_data_jobs 全绿

### T2 [module_signal_optimizer] 寻优窗口降级与 apply 拒绝写回
- [x] T2.1 写契约测试（预期红）：锚点不足走降级并标 degraded；锚点极少返回 error；
      apply 无窗口时拒绝写回
- [x] T2.2 实现：锚点不足自动降级 IS/OOS，输出 degraded + warning + 实际窗口长度
- [x] T2.3 实现：锚点 < 3 返回 error；apply 无有效窗口返回 error
- [x] T2.4 修测试时钟漂移：stub 改为相对当前日期生成
- [x] T2.5 验收：pytest -m module_signal_optimizer 全绿

### T3 [module_event_archive] 龙虎榜最近期次与陈旧度
- [x] T3.1 写契约测试（预期红）：取 ≤ 目标日期最近一期；未来期次不使用；暴露期次与滞后天数
- [x] T3.2 实现：去掉 4 天硬上限，全截面取同一期
- [x] T3.3 实现：结果带 dragon_tiger_date / dragon_tiger_stale_days
- [x] T3.4 验收：pytest -m module_event_archive 全绿

### T4 [测试治理] 股票搜索契约测试去字符串断言
- [x] T4.1 改为行为契约：参数透传 + 真实 parquet 过滤行为
- [x] T4.2 验收：pytest tests/services/test_stock_service_search_contract.py 全绿

### T5 [module_text2sql] 语义层 seed
- [x] T5.1 写合约测试（预期红）：seed 幂等、表/字段/词典数量达标
- [x] T5.2 实现 scripts/seed_text2sql_metadata.py（schema 推导 + 30+ 口径词典 + 幂等 + dry-run）
- [x] T5.3 实现统一读取函数供 Text2SQL / AI 工作台复用
- [x] T5.4 验收：pytest -m module_text2sql 全绿

### T6 [module_data_health] 统一数据健康度
- [x] T6.1 写合约测试（预期红）：聚合条目、as_of/note 字段、Token 门禁
- [x] T6.2 实现 app/services/data_health_service.py
- [x] T6.3 实现 GET /api/data-health
- [x] T6.4 验收：pytest -m module_data_health 全绿

### T7 总验收
- [x] T7.1 全量 pytest：0 failed
- [x] T7.2 acceptance/milestones.md 记录验收结果
- [x] T7.3 README 能力现状表同步（如状态有变）

## 执行结果（2026-12-04）

- 全量 pytest：**1224 passed / 1 skipped / 0 failed**（基线 1200 passed / 5 failed）
- 新增 marker：module_signal_optimizer / module_event_archive / module_text2sql / module_data_health（pytest.ini + CI module-gates 矩阵 + acceptance/ 模块文档）
- 新增文件：app/services/text2sql_semantics.py、app/services/data_health_service.py、app/api/data_health_api.py、scripts/seed_text2sql_metadata.py、tests/services/test_text2sql_metadata_seed.py、tests/api/test_data_health_api.py
- 语义层已播种进项目库：table_metadata 15 / field_metadata 154 / business_dictionary 39（幂等，重复执行行数不变）
- 数据健康度出口：GET /api/data-health、GET /api/data-health/summary（13 个数据集条目，财务三表按报告期口径）
