# 模块：text2sql

## 职责
自然语言查询的语义层：表/字段元数据、业务口径词典、查询模板，
为 Text2SQL 与 AI 工作台提供统一的字段口径仲裁（是否 TTM、是否复权、是否 PIT）。

## 结构性合约（自动，硬门禁）
| 合约 | 测试文件 | Marker |
|---|---|---|
| 语义层 seed 幂等与口径词典 | tests/services/test_text2sql_metadata_seed.py | module_text2sql |
| 只读 SQL 校验与查询范围 | tests/services/test_sql_readonly_validation.py | module_text2sql |
| Text2SQL 意图与范围 | tests/services/test_text2sql_scope.py | module_text2sql |

## 数值软目标（批次 B 验收时人工确认）
- table_metadata ≥ 10 张表
- field_metadata ≥ 100 字段
- business_dictionary ≥ 30 条口径
- 重复执行 seed 行数不变（幂等）

## 上游依赖
- data_jobs 模块通过（parquet 宽表已有真实数据可用于 schema 推导）

## 验收状态
- [ ] 结构性合约：CI 绿（pytest -m module_text2sql）
- [ ] 数值软目标：批次 B 验收确认
