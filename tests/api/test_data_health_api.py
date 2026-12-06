"""数据健康度 API 合约：统一出口 + 报告期口径 + 门禁。

守护三个易退化点：
1. 各数据集口径统一（前端状态条依赖它区分"没下载/失败/在跑/当天无数据"）；
2. 财务三表按**报告期**判定，不能拿交易日比（否则永远显示滞后两个月）；
3. 索引按 ts_code 分区，日期在文件列里，不能误判为"未下载"。
"""

import pandas as pd
import pytest

from app.services import data_health_service

pytestmark = pytest.mark.module_data_health


def _write_partition(root, rel, date_text, rows=3):
    path = root / rel / f"year={date_text[:4]}" / f"month={date_text[4:6]}" / f"day={date_text[6:]}"
    path.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({"ts_code": ["000001.SZ"] * rows,
                  "trade_date": [date_text] * rows,
                  "close": [10.0] * rows}).to_parquet(path / "data.parquet", index=False)


def _write_index_partition(root, rel, ts_code, date_text):
    path = root / rel / f"ts_code={ts_code}"
    path.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({"trade_date": [date_text],
                  "close": [3000.0]}).to_parquet(path / "data.parquet", index=False)


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from app import create_app
    from unittest.mock import patch

    import app as app_module

    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    with patch.object(app_module.socketio, "init_app", return_value=None):
        flask_app = create_app("development")
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as test_client:
        yield test_client


def test_data_health_api_returns_unified_datasets(client):
    resp = client.get("/api/data-health")
    assert resp.status_code == 200
    payload = resp.get_json()
    assert payload["code"] == 200
    data = payload["data"]
    assert len(data["datasets"]) >= 8
    for item in data["datasets"]:
        assert item["status"] in ("ok", "stale", "missing")
        assert item["note"], item["key"]
        assert "as_of" in item
    summary = data["summary"]
    assert summary["total"] == len(data["datasets"])
    assert summary["ok"] + summary["stale"] + summary["missing"] == summary["total"]
    assert "wide_table" in data
    assert isinstance(data["jobs"], list)


def test_data_health_summary_endpoint(client):
    resp = client.get("/api/data-health/summary")
    assert resp.status_code == 200
    data = resp.get_json()["data"]
    assert data["state"] in ("ok", "stale", "partial", "missing")
    assert data["text"]
    assert isinstance(data["attention"], list)


def test_empty_data_dir_reports_all_missing(client):
    data = client.get("/api/data-health").get_json()["data"]
    assert data["summary"]["missing"] == data["summary"]["total"]
    assert data["summary"]["ok"] == 0


def test_financial_tables_use_report_period_semantics(tmp_path, monkeypatch):
    """财务三表按报告期判定：最新报告期到期望值即 ok，不按交易日算滞后。"""
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    from app.utils.financial_fuyao import expected_latest_period

    period = expected_latest_period()
    assert period
    _write_partition(tmp_path, "income_statement", period)
    _write_partition(tmp_path, "balance_sheet", period)
    _write_partition(tmp_path, "cash_flow", period)

    health = data_health_service.get_data_health()
    entries = {item["key"]: item for item in health["datasets"]}
    for key in ("income_statement", "balance_sheet", "cash_flow"):
        assert entries[key]["semantics"] == "report_period"
        assert entries[key]["status"] == "ok", entries[key]["note"]
        assert entries[key]["stale_days"] is None


def test_report_period_without_baseline_is_not_ok(tmp_path, monkeypatch):
    """最新报告期基准推导失败时，财务三表不得判 ok（失败不能变成成功）。"""
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    import app.utils.financial_fuyao as ff

    monkeypatch.setattr(ff, "expected_latest_period",
                        lambda today=None: (_ for _ in ()).throw(RuntimeError("boom")))
    _write_partition(tmp_path, "income_statement", "20260331")

    health = data_health_service.get_data_health()
    entry = next(item for item in health["datasets"] if item["key"] == "income_statement")
    assert entry["status"] == "stale", entry["note"]
    assert "无法推导" in entry["note"]


def test_index_partitioned_by_ts_code_is_not_missing(tmp_path, monkeypatch):
    """指数按 ts_code 分区、日期在文件列里 → 不能误判为未下载。"""
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    _write_index_partition(tmp_path, "index_daily/stock", "000300.SH", "20261203")

    health = data_health_service.get_data_health()
    entry = next(item for item in health["datasets"] if item["key"] == "index_daily")
    assert entry["status"] != "missing"
    assert entry["as_of"] == "2026-12-03"


def test_data_health_requires_api_token(monkeypatch):
    """受全局 API Token 门禁保护（/api/* before_request）。"""
    from unittest.mock import patch

    import app as app_module

    monkeypatch.setenv("API_AUTH_TOKEN", "test-token-1234567890")
    with patch.object(app_module.socketio, "init_app", return_value=None):
        flask_app = app_module.create_app("development")
    with flask_app.test_client() as test_client:
        assert test_client.get("/api/data-health").status_code == 401
        resp = test_client.get("/api/data-health",
                               headers={"X-API-Token": "test-token-1234567890"})
        assert resp.status_code == 200
