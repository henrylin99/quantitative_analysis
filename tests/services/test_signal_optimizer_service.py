"""信号参数寻优测试：筹码阈值 walk-forward、轮动权重、写回单一源一致性。"""

from __future__ import annotations

import json
import os
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import pytest

from app.services.signal_defs import (
    SignalThresholds,
    clear_threshold_override,
    current_thresholds,
    merge_thresholds,
    save_threshold_override,
)
from app.services.signal_optimizer_service import SignalOptimizerService

pytestmark = pytest.mark.module_signal_optimizer


class _StubReader:
    """构造一个可判定的面板：000001.SZ 恒满足 squeeze，其余不满足。"""

    def __init__(self, n_days: int = 160):
        # 相对当前日期生成：硬编码绝对日期会随真实时钟推移滑出评估窗口，
        # 面板随之缩水、walk-forward 窗口静默变空（时钟漂移型测试腐烂）
        dates = pd.date_range(end=pd.Timestamp.today().normalize(), periods=n_days, freq="B")
        codes = [f"60000{i}.SH" for i in range(1, 6)]
        self.dates = dates
        # 筹码：000001 获利盘 65%、筹码区间宽 0.05；其余获利盘 10%、区间宽 0.5
        cyq, daily, flow = [], [], []
        for i, d in enumerate(dates):
            for j, c in enumerate(codes):
                # 000001 恒涨（其余横盘）→ 信号股超额恒正；
                # 获利盘锯齿抬升（resonance 要求 winner_chg>0，且不越过 70 上限）
                price = (10.0 + i * 0.05) if j == 0 else 10.0
                hi = (60.0 + (i % 10) * 0.1) if j == 0 else 10.0
                cyq.append({"ts_code": c, "trade_date": d, "winner_rate": hi,
                            "cost_5pct": 9.0 if j == 0 else 5.0,
                            "cost_50pct": 10.0, "cost_95pct": 9.5 if j == 0 else 15.0})
                daily.append({"ts_code": c, "trade_date": d, "close": price,
                              "open": price, "vol": 1000.0})
                # 000001 主力恒净流入 → resonance 可判定
                net = 1e6 if j == 0 else -1e6
                flow.append({"ts_code": c, "trade_date": d,
                             "buy_lg_amount": net, "buy_elg_amount": 0.0,
                             "sell_lg_amount": 0.0, "sell_elg_amount": 0.0})
        self._cyq = pd.DataFrame(cyq)
        self._daily = pd.DataFrame(daily)
        self._flow = pd.DataFrame(flow)

    def get_cyq_perf(self, ts_codes=None, start_date=None, end_date=None):
        return self._slice(self._cyq, start_date, end_date)

    def get_daily(self, ts_codes=None, start_date=None, end_date=None):
        return self._slice(self._daily, start_date, end_date)

    def get_moneyflow(self, ts_codes=None, start_date=None, end_date=None):
        return self._slice(self._flow, start_date, end_date)

    def get_stock_basic(self):
        rows = []
        for j in range(5):
            code = f"60000{j + 1}.SH"
            rows.append({"ts_code": code,
                         "industry": "X" if j < 2 else "Y",
                         "name": f"股{j}"})
        return pd.DataFrame(rows)

    def get_daily_basic(self, ts_codes=None, start_date=None, end_date=None):
        base = self._daily[["ts_code", "trade_date"]].copy()
        base["pe_ttm"] = [10.0 if c == "600001.SH" else 50.0
                          for c in base["ts_code"]]
        return self._slice(base, start_date, end_date)

    def _slice(self, df, start_date, end_date):
        df = df.copy()
        df["trade_date"] = pd.to_datetime(df["trade_date"])
        if start_date is not None:
            df = df[df["trade_date"] >= pd.to_datetime(start_date)]
        if end_date is not None:
            df = df[df["trade_date"] <= pd.to_datetime(end_date)]
        return df.reset_index(drop=True)


@pytest.fixture(autouse=True)
def _clean_override(monkeypatch, tmp_path):
    """测试期间覆盖文件指向临时目录，避免污染/读取真实写回。"""
    cfg = tmp_path / "config"
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    yield
    clear_threshold_override()


def test_chip_threshold_optimize_structure_and_oos():
    svc = SignalOptimizerService(data_reader=_StubReader())
    result = svc.chip_threshold_optimize(
        months=6, signal="resonance", horizon=5,
        grid={"resonance_winner_lo": [10.0, 30.0, 50.0]},
        is_days=40, oos_days=20,
    )
    assert "error" not in result, result.get("error")
    assert result["mode"] == "chip_threshold"
    assert result["n_combos"] == 3
    assert len(result["grid_results"]) == 3
    wf = result["walk_forward"]
    assert wf["windows"], "面板持续触发共振信号，应有 walk-forward 窗口"
    assert all("best_params" in w for w in wf["windows"])
    assert wf["summary"]["n_windows"] == len(wf["windows"])
    # 000001 恒满足且恒涨 → 超额应为正
    assert wf["summary"]["oos_mean_excess"] > 0


def test_chip_threshold_apply_writes_single_source():
    svc = SignalOptimizerService(data_reader=_StubReader())
    result = svc.chip_threshold_optimize(
        months=6, signal="resonance", horizon=5,
        grid={"resonance_winner_lo": [10.0, 30.0]},
        is_days=40, oos_days=20, apply=True,
    )
    assert "applied" in result
    # 写回后 current_thresholds 与 merge（无覆盖参数）读到同一阈值
    t = current_thresholds()
    assert t.resonance_winner_lo == result["applied"]["params"]["resonance_winner_lo"]
    assert merge_thresholds(None).signature() == t.signature()
    assert merge_thresholds({}).signature() == t.signature()
    # 请求级覆盖仍然生效（叠加在写回之上）
    assert merge_thresholds({"resonance_winner_lo": 25.0}).resonance_winner_lo == 25.0
    clear_threshold_override()
    assert current_thresholds().resonance_winner_lo == SignalThresholds().resonance_winner_lo


def test_rotation_weight_optimize_and_write_back():
    svc = SignalOptimizerService(data_reader=_StubReader(240))
    result = svc.rotation_weight_optimize(
        months=9, top_n=1, rebalance_days=10,
        grid={"w_mom": [0.5, 1.0], "w_flow": [0.0, 1.0], "w_val": [0.0, 1.0]},
        is_windows=3, oos_windows=2, apply=True,
    )
    assert "error" not in result, result.get("error")
    assert result["n_combos"] == 8
    assert result["walk_forward"]["windows"]
    assert "applied" in result
    # 写回后 current_rotation_weights 与轮动服务读同一权重
    assert svc.current_rotation_weights() == result["applied"]["params"]

    from app.services.industry_rotation_service import IndustryRotationService
    # 不直接跑 _run（依赖多），只验证权重读取路径
    assert SignalOptimizerService().current_rotation_weights() == result["applied"]["params"]


def test_rotation_default_weights_without_file():
    svc = SignalOptimizerService(data_reader=_StubReader())
    assert svc.current_rotation_weights() == {"w_mom": 1.0, "w_flow": 1.0, "w_val": 1.0}


def test_chip_threshold_optimize_degrades_when_anchors_insufficient():
    """锚点不足以构成一个完整 IS+OOS 窗口时必须降级并显式标注，不得静默返回空窗口。"""
    svc = SignalOptimizerService(data_reader=_StubReader(n_days=40))
    result = svc.chip_threshold_optimize(
        months=6, signal="resonance", horizon=5,
        grid={"resonance_winner_lo": [10.0, 30.0]},
        is_days=40, oos_days=20,
    )
    assert "error" not in result, result.get("error")
    wf = result["walk_forward"]
    assert wf["windows"], "锚点不足时应降级出至少 1 个窗口，而不是静默为空"
    assert wf["degraded"] is True
    assert wf["warning"], "降级必须带可见提示"
    assert wf["is_anchor_count"] < 8, "IS 锚点数应按可用量缩小"
    assert wf["n_anchors"] >= 3


def test_chip_threshold_optimize_errors_when_anchors_too_few():
    """锚点太少（无法做窗口切分）必须显式报错，不返回看似成功的结果。"""
    svc = SignalOptimizerService(data_reader=_StubReader(n_days=8))
    result = svc.chip_threshold_optimize(
        months=6, signal="resonance", horizon=5,
        grid={"resonance_winner_lo": [10.0]},
        is_days=40, oos_days=20,
    )
    assert "error" in result
    assert "锚点" in result["error"]


def test_chip_threshold_apply_refuses_when_no_window():
    """没有有效 walk-forward 窗口时 apply 必须拒绝写回（原来静默不写）。"""
    svc = SignalOptimizerService(data_reader=_StubReader(n_days=8))
    result = svc.chip_threshold_optimize(
        months=6, signal="resonance", horizon=5,
        grid={"resonance_winner_lo": [10.0]},
        is_days=40, oos_days=20, apply=True,
    )
    assert "error" in result
    assert "applied" not in result
    # 阈值不得被写回
    assert current_thresholds().resonance_winner_lo == SignalThresholds().resonance_winner_lo


def test_chip_threshold_degrade_ratio_matches_spec_60_40():
    """降级时 IS/OOS 锚点分配必须符合设计文档的 IS≈60% / OOS≈40%。

    背景：原实现写死 oos_n = avail // 4（25%），小样本下甚至退化到 87.5/12.5，
    偏离设计文档 §A2 第 1 条的 60/40。

    口径说明：锚点数是整数，"40%" 只能近似。契约表达为"取离 40% 最近的整数"
    （|oos_n − avail×0.4| ≤ 0.5）——这是整数约束下最紧的表达，且对任意
    avail ≥ 3 都可满足。不用比例带（如 0.35~0.45）去卡，因为 avail=3/4/6 时
    最优解本就落在带外（33%/50%/33%），那会把合法实现也判成违规。
    """
    svc = SignalOptimizerService(data_reader=_StubReader(n_days=40))
    result = svc.chip_threshold_optimize(
        months=6, signal="resonance", horizon=5,
        grid={"resonance_winner_lo": [10.0, 30.0]},
        is_days=40, oos_days=20,
    )
    assert "error" not in result, result.get("error")
    wf = result["walk_forward"]
    assert wf["degraded"] is True
    is_n, oos_n = wf["is_anchor_count"], wf["oos_anchor_count"]
    avail = wf["n_anchors"]
    assert is_n >= 1 and oos_n >= 1, "降级后 IS/OOS 各段至少 1 个锚点"
    assert is_n + oos_n == avail, (
        f"降级后 IS+OOS 应等于可用锚点数（IS={is_n} / OOS={oos_n} / avail={avail}），"
        f"保证至少 1 个窗口"
    )
    assert abs(oos_n - avail * 0.4) <= 0.5, (
        f"降级后 OOS 锚点数 {oos_n} 应是离 avail×40%（{avail * 0.4:.2f}）最近的整数，"
        f"当前 IS={is_n} / OOS={oos_n}"
    )
    assert wf["windows"], "降级后仍应有至少 1 个窗口"


def test_chip_threshold_degrade_ratio_holds_across_anchor_counts():
    """不同可用锚点数下降级比例都要稳定在 60/40 附近，不能随 avail 漂移。"""
    degraded_seen = 0
    for n_days in (30, 40, 60):
        svc = SignalOptimizerService(data_reader=_StubReader(n_days=n_days))
        result = svc.chip_threshold_optimize(
            months=6, signal="resonance", horizon=5,
            grid={"resonance_winner_lo": [10.0]},
            is_days=120, oos_days=60,
        )
        assert "error" not in result, (n_days, result.get("error"))
        wf = result["walk_forward"]
        if not wf["degraded"]:
            continue
        degraded_seen += 1
        is_n, oos_n = wf["is_anchor_count"], wf["oos_anchor_count"]
        avail = wf["n_anchors"]
        assert is_n >= 1 and oos_n >= 1, (n_days, is_n, oos_n)
        assert is_n + oos_n == avail, (n_days, is_n, oos_n, avail)
        assert abs(oos_n - avail * 0.4) <= 0.5, (
            f"n_days={n_days} 时 OOS 锚点数 {oos_n} 应是离 avail×40%"
            f"（{avail * 0.4:.2f}）最近的整数"
        )
        assert wf["windows"], f"n_days={n_days} 降级后仍应有至少 1 个窗口"
    # 至少要有一组真的走了降级分支，否则整条用例零断言空过
    assert degraded_seen >= 1, "30/40/60 日锚点均未触发降级，60/40 比例未被检验"
