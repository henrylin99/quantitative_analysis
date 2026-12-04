"""股票搜索行为契约：按代码/名称检索 + 退市股默认剔除 + 参数透传。

刻意不做源码字符串断言：签名一改就红，而且会诱导后来者改代码去迎合字符串
（历史上就因为 get_stock_list 新增 include_delisted 参数而误报）。
这里直接验证行为——服务层参数透传 + 读取层过滤结果；读取层走**真实临时
parquet**（spec §2 A4），覆盖 parquet 读取路径本身而不只是内存帧。
"""

import pandas as pd
import pytest

from app.services.data_reader import ParquetDataReader
from app.services.stock_service import StockService

#: 该契约验的是 stock_basic 读取路径（数据入口模块的产出），按 CLAUDE.md「marker 必打」
#: 纳入 module_data_jobs 门禁，避免只被全量 pytest 兜底。
pytestmark = pytest.mark.module_data_jobs


def _basic_frame():
    return pd.DataFrame([
        {"ts_code": "000001.SZ", "symbol": "000001", "name": "平安银行",
         "industry": "银行", "area": "深圳", "list_status": "L"},
        {"ts_code": "600519.SH", "symbol": "600519", "name": "贵州茅台",
         "industry": "白酒", "area": "贵州", "list_status": "L"},
        {"ts_code": "000002.SZ", "symbol": "000002", "name": "退市样本",
         "industry": "银行", "area": "深圳", "list_status": "D"},
    ])


def test_stock_service_passes_search_and_delisted_flag_through(monkeypatch):
    """服务层必须把 search / include_delisted 透传给读取层。"""
    captured = {}

    def fake_get_stock_basic_list(industry=None, area=None, search=None, include_delisted=False):
        captured.update({"industry": industry, "area": area, "search": search,
                         "include_delisted": include_delisted})
        return _basic_frame()

    monkeypatch.setattr(
        "app.services.stock_service._data_reader.get_stock_basic_list",
        fake_get_stock_basic_list,
    )

    # __wrapped__ 绕过 @cached(1800s)，避免用例之间被缓存串味
    StockService.get_stock_list.__wrapped__(search="茅台")
    assert captured["search"] == "茅台"
    assert captured["include_delisted"] is False

    StockService.get_stock_list.__wrapped__(search="茅台", include_delisted=True)
    assert captured["include_delisted"] is True


def test_reader_filters_by_code_or_name_and_drops_delisted(tmp_path):
    """读取层：search 命中代码或名称；默认剔除退市股，include_delisted=True 才保留。

    用真实临时 parquet（不是 monkeypatch 的内存帧）：过滤行为必须在真实的
    parquet 读取路径上成立——列类型、mtime 缓存、缺列都不该改变结果。
    """
    _basic_frame().to_parquet(tmp_path / "stock_basic.parquet", index=False)
    reader = ParquetDataReader(data_dir=str(tmp_path))

    by_name = reader.get_stock_basic_list(search="茅台")
    assert by_name["ts_code"].tolist() == ["600519.SH"]

    by_code = reader.get_stock_basic_list(search="000001")
    assert by_code["ts_code"].tolist() == ["000001.SZ"]

    assert "000002.SZ" not in reader.get_stock_basic_list()["ts_code"].tolist()
    assert "000002.SZ" in reader.get_stock_basic_list(include_delisted=True)["ts_code"].tolist()
