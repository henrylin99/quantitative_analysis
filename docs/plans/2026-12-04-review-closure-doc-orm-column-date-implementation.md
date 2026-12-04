# 实施计划：PR #31 双轴审查遗留项收口（第一组：#9 / #11 / A1 / A4 / A3）

日期：2026-12-04
设计：`docs/plans/2026-12-04-review-closure-doc-orm-column-date-design.md`
基线：master @ `d57102d`

## Task 列表

### T0 计划与验收前置
- [x] 设计文档（含「验收标准」节：结构性合约 + 数值软目标）
- [x] 实施计划（本文件）——**首个 task 必须是写结构性合约测试**

### T1 写结构性合约测试（预期红）
- [ ] `tests/services/test_text2sql_metadata_seed.py`：seed + 读提示词路径不得
      触发 `LegacyAPIWarning`（#11）
- [ ] `tests/data_jobs/test_financial_fuyao_contract.py`：空表列齐全 + 非空表
      语义不变（A1）
- [ ] `tests/services/test_event_archive_service.py`：日期格式守卫 + 期次与
      数据一致（A3）
- [ ] 红态确认：#11 / A1 / A3 三条新契约在实现前必须失败（A4 是测试质量升级，
      写完即绿，见 T4 的红绿反转验证）

### T2 [module_data_health] #9 误导性文案
- [ ] `app/api/data_health_api.py` docstring 去掉「写入」措辞
- [ ] `pytest -m module_data_health` 绿

### T3 [module_text2sql] #11 ORM API 现代化
- [ ] 4 处 `Model.query.get()` → `db.session.get(Model, pk)`
- [ ] `pytest -m module_text2sql` 绿（LegacyAPIWarning = 0）

### T4 [module_data_jobs] A1 空表列齐全 + A4 真实 parquet
- [ ] `financial_items_to_frame` 空表补 `ann_date` 空列（非空表不动）
- [ ] `test_stock_service_search_contract.py` 改用 tmp_path 真实 parquet
- [ ] 红绿反转验证：故意改坏 parquet 读取路径 → 用例必须变红 → 还原
- [ ] `pytest -m module_data_jobs` 绿

### T5 [module_event_archive] A3 日期格式守卫
- [ ] `_parse_archive_dates`：`%Y%m%d` + `%Y-%m-%d` 双格式
- [ ] 期次选择改按解析后日期比较
- [ ] 解析失败行数计入 `dragon_tiger_date_parse_errors` 并 warning
- [ ] `pytest -m module_event_archive` 绿

### T6 注册表收口
- [ ] `acceptance/text2sql.md` 登记 #11 契约
- [ ] `acceptance/data_jobs.md` 登记 A1 契约（更新 A4 描述）
- [ ] `acceptance/event_archive.md` 登记 A3 契约
- [ ] `acceptance/milestones.md` 追加 M8 里程碑（数值软目标）

### T7 总验收
- [ ] `pytest -q` 全量 0 failed
- [ ] 13 个 module 门禁逐个绿
- [ ] pytest.ini marker / CI 矩阵 / acceptance 建档三方一致自检

### T8 提交历史
- [ ] 每条提交自带 acceptance 注册表条目（marker 注册与实现同提交）
- [ ] `docs/` 需 `git add -f`

### T9 推送与合并
- [ ] push 分支 → 开 PR → CI 全绿 → squash 合并 → 删除分支
