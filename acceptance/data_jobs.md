# 模块：data_jobs

## 职责
行情/财务数据下载入库，覆盖交易日历、股票基础信息、K线、财务报表，禁止 mock 数据进入真实路径。

## 结构性合约（自动，硬门禁）
| 合约 | 测试文件 | Marker |
|---|---|---|
| 任务运行器行为 | tests/data_jobs/test_runner.py | module_data_jobs |
| 任务 schema 校验 | tests/data_jobs/test_schemas.py | module_data_jobs |
| 任务服务逻辑 | tests/data_jobs/test_service.py | module_data_jobs |
| 去重逻辑 | tests/data_jobs/test_service_dedup.py | module_data_jobs |
| 执行模式切换 | tests/data_jobs/test_service_execution_mode.py | module_data_jobs |
| 注册表元数据 | tests/data_jobs/test_registry_metadata.py | module_data_jobs |
| 审计合约 | tests/data_jobs/test_audit_contract.py | module_data_jobs |
| 数据模型 | tests/data_jobs/test_models.py | module_data_jobs |
| 状态存储 | tests/data_jobs/test_state_store.py | module_data_jobs |
| 运行参数 | tests/data_jobs/test_runner_params.py | module_data_jobs |
| 注册表 | tests/data_jobs/test_registry.py | module_data_jobs |
| Celery 任务 | tests/data_jobs/test_celery_tasks.py | module_data_jobs |
| 数据任务 API 合约 | tests/api/test_data_jobs_api.py | module_data_jobs |
| 数据任务 API 错误码合约 | tests/api/test_data_jobs_api_error_codes.py | module_data_jobs |
| 数据任务 API 列表过滤合约 | tests/api/test_data_jobs_api_list_filters.py | module_data_jobs |
| 数据任务 UI 入口合约 | tests/ui/test_data_jobs_ui_contract.py | module_data_jobs |
| 数据任务 UI 进度合约 | tests/ui/test_data_jobs_ui_progress_contract.py | module_data_jobs |
| 数据任务指引定位合约 | tests/ui/test_data_jobs_guide_positioning_contract.py | module_data_jobs |
| 财务扶摇同步契约（空响应不崩 / 空分区不算已覆盖 / 0 行显式失败 / 空表列齐全） | tests/data_jobs/test_financial_fuyao_contract.py | module_data_jobs |
| 存储治理与分区审计契约 | tests/services/test_data_governance.py | module_data_jobs |
| 股票搜索行为契约（search 透传 / 退市股剔除 / 真实临时 parquet 过滤行为） | tests/services/test_stock_service_search_contract.py | module_data_jobs |

## 数值软目标（M1 里程碑 review 时人工确认）
- 无（数据下载模块以结构性合约为主，数值目标由下游模块负责）

## 上游依赖
- 无（数据入口模块）

## 验收状态
- [ ] 结构性合约：CI 绿（pytest -m module_data_jobs）
- [ ] 数值软目标：N/A
