# 模块：signal_optimizer

## 职责
信号参数网格寻优（筹码信号阈值 + 行业轮动权重），walk-forward 样本外验证，
apply 写回 data/config 单一源供扫描/回测/评分即时读取；寻优失败必须显式报错，不得静默。

## 结构性合约（自动，硬门禁）
| 合约 | 测试文件 | Marker |
|---|---|---|
| 筹码阈值 walk-forward 与写回单一源 | tests/services/test_signal_optimizer_service.py | module_signal_optimizer |
| 寻优窗口降级与拒绝写回 | tests/services/test_signal_optimizer_service.py | module_signal_optimizer |

## 数值软目标（批次 A 验收时人工确认）
- 寻优结果必须给出至少 1 个 walk-forward 窗口（锚点不足时降级并标 degraded）
- apply=True 后 current_thresholds 与 merge_thresholds 读到同一阈值
- OOS 超额在"信号持续触发"面板上为正

## 上游依赖
- data_jobs 模块通过（筹码/资金流/日线真实数据入库）

## 验收状态
- [ ] 结构性合约：CI 绿（pytest -m module_signal_optimizer）
- [ ] 数值软目标：批次 A 验收确认
