# 模块：event_archive

## 职责
龙虎榜/涨停池/跌停池/炸板池/连板天梯逐日归档（data/event_archive/），
并把事件稀疏因子（连板高度/炸板标记/龙虎榜净买）落 factor_values 供 IC 分析。

## 结构性合约（自动，硬门禁）
| 合约 | 测试文件 | Marker |
|---|---|---|
| 归档/晋级率/情绪因子落库 | tests/services/test_event_archive_service.py | module_event_archive |
| 龙虎榜最近期次与陈旧度可见 | tests/services/test_event_archive_service.py | module_event_archive |
| 龙虎榜期次日期格式守卫（期次与数据同源 / 解析失败显式上报） | tests/services/test_event_archive_service.py | module_event_archive |

## 数值软目标（批次 A 验收时人工确认）
- 三池归档日行数与源一致（涨停/跌停/炸板）
- 龙虎榜因子截面取同一期，滞后天数显式暴露且不使用未来期次

## 上游依赖
- data_jobs 模块通过（扶摇事件接口可用）

## 验收状态
- [ ] 结构性合约：CI 绿（pytest -m module_event_archive）
- [ ] 数值软目标：批次 A 验收确认
