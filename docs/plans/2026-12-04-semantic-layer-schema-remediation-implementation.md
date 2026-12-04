# 语义层 Schema 修正 + 硬违规收口 · 实施计划

设计文档：docs/plans/2026-12-04-semantic-layer-schema-remediation-design.md
基线：PR #31 HEAD 345a35a，全量 pytest 1224 passed / 1 skipped / 0 failed

## Task 列表

### T0 计划与验收前置
- [x] T0.1 写设计文档（含「验收标准」节：结构性合约 + 数值软目标）
- [x] T0.2 写实施计划

### T1 [module_text2sql] 契约测试（预期红）
- [x] T1.1 四表非空：table_metadata / field_metadata / query_template / business_dictionary
- [x] T1.2 schema 派生（用 tmp_path fixture parquet，不依赖被 gitignore 的 data/）：
      剔除本地不存在的列 + 补全真实存在的列
- [x] T1.3 无本地数据时回退策展清单（该路径允许策展幻影列，描述须标注未实测）
- [x] T1.4 词典映射无悬空：mapping_field 100% 存在于 field_metadata
- [x] T1.5 隔离暴露：dictionary 读接口带 reference_only
- [x] T1.6 重复 seed 后旧字段被清除（落库与派生结果一致）

### T2 [module_text2sql] 实现
- [x] T2.1 data_root 可参数化（build_metadata/seed_metadata 接受 data_root）
- [x] T2.2 _parquet_columns()：pyarrow 只读元数据取真实列
- [x] T2.3 build_metadata() 字段集改为 schema 派生（剔除幻影列 + 补全真实列 + 类型回退）
- [x] T2.4 表描述标注 schema 校验状态（实测分区 / 未经实测）
- [x] T2.5 词典映射校验 + 兜底别名 + 清空悬空映射
- [x] T2.6 QUERY_TEMPLATES 策展 + 按主键 upsert 播种 query_template
- [x] T2.7 seed 清理陈旧行（字段/表与派生结果保持一致）
- [x] T2.8 验收：pytest -m module_text2sql 全绿

### T3 [module_text2sql] 隔离与去重
- [x] T3.1 load_business_dictionary() 加 reference_only（读时派生）
- [x] T3.2 /api/text2sql/dictionary 改用统一读取函数
- [x] T3.3 词典→提示词渲染器合一份（prompts.py / llm_service.py）
- [x] T3.4 删除无消费者的 table_meta

### T4 [module_data_jobs] marker 与注册表收口
- [x] T4.1 test_stock_service_search_contract.py 打 module_data_jobs marker
- [x] T4.2 acceptance/data_jobs.md 补登记 3 个合约
- [x] T4.3 验收：pytest -m module_data_jobs 全绿

### T5 总验收
- [x] T5.1 全量 pytest：0 failed
- [x] T5.2 数值软目标记录到 acceptance/milestones.md
- [x] T5.3 README 能力现状表同步

### T6 提交历史重建（H2）
- [x] T6.1 重建 C1..C5，marker 注册与实现同提交
- [x] T6.2 逐提交自检：pytest.ini / CI 矩阵 / acceptance 三处一致
- [x] T6.3 推送并更新 PR 描述
