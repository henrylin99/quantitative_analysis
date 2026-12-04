"""Text2SQL 词典 API 合约：口径条目必须带 reference_only。

守护"可查询 vs 仅口径参考"的隔离在**读取接口**上也成立——只做提示词层隔离时，
按库取数的客户端仍会把 income_statement 当成可查表。
"""

import pytest

from app.services import text2sql_semantics

pytestmark = pytest.mark.module_text2sql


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


def test_dictionary_api_exposes_reference_only(client, monkeypatch):
    items = [
        {"standard_term": "换手率", "category": "技术指标", "description": "当日换手率",
         "mapping_table": "stock_business", "mapping_field": "turnover_rate",
         "reference_only": False},
        {"standard_term": "营业收入", "category": "财务口径", "description": "主营业务收入",
         "mapping_table": "income_statement", "mapping_field": "revenue",
         "reference_only": True},
    ]
    monkeypatch.setattr(text2sql_semantics, "load_business_dictionary",
                        lambda category=None: items)

    resp = client.get("/api/text2sql/dictionary")
    assert resp.status_code == 200
    payload = resp.get_json()
    assert payload["success"] is True
    assert payload["count"] == 2
    flags = {d["standard_term"]: d["reference_only"] for d in payload["dictionaries"]}
    assert flags == {"换手率": False, "营业收入": True}
