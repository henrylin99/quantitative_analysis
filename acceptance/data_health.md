# 模块：data_health

## 职责
统一的数据健康度出口：各数据集 as-of 交易日、覆盖率、最新数据任务状态、降级原因，
供前端各页面共用同一条数据状态条，避免"没下载/失败/在跑/当天无数据"无法区分。

## 结构性合约（自动，硬门禁）
| 合约 | 测试文件 | Marker |
|---|---|---|
| 数据健康度聚合 API 合约 | tests/api/test_data_health_api.py | module_data_health |

> 存储治理与分区审计（tests/services/test_data_governance.py）归属 data_jobs 模块门禁。

## 数值软目标（批次 B 验收时人工确认）
- 返回数据集条目 ≥ 8（日线/财务/资金流/指数/因子值/分钟线/事件归档/宽表）
- 每条含 as_of 或明确 note（无数据时说明原因）

## 上游依赖
- data_jobs 模块通过（数据落盘后才有 as-of）

## 验收状态
- [ ] 结构性合约：CI 绿（pytest -m module_data_health）
- [ ] 数值软目标：批次 B 验收确认
