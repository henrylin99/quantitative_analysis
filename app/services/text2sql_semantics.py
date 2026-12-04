"""Text2SQL 语义层：表/字段元数据 + 业务口径词典。

背景：语义层四张表（table_metadata / field_metadata / query_template /
business_dictionary）长期为空，LLM 只能靠物理字段名临场猜口径——
"归母净利 vs 净利润"、"TTM vs 年化"、"复权 vs 不复权"、"是否 PIT" 同一个问题
两次查询可能给出口径不同的答案。本模块把口径固化成数据，可复现、可审计。

两条硬约束（与代码实际能力对齐，不手写一份会漂移的清单）：

1. **可查询 vs 仅供口径参考**：Text2SQL 执行器只支持 4 张虚拟表
   （QueryExecutor.TABLE_COLUMNS：stock_business / stock_factor /
   stock_moneyflow / index_basic）。其余 Parquet 源表（income_statement 等）
   **不能**直接出现在 SQL 里，只作为口径参考落库；否则 LLM 会照着元数据
   生成必然失败的 SQL。可查询字段一律从 TABLE_COLUMNS 派生。
2. **词典无唯一键**：business_dictionary 只有自增 id，upsert 必须按
   (category, standard_term) 查后再写，否则重复 seed 会产生重复行。

seed 幂等：按主键 / (category, standard_term) upsert，重复执行行数不变。
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from loguru import logger

# ---------------------------------------------------------------------------
# 0. 物理布局：源表 → data/ 下的相对路径，以及真实 parquet schema 读取
# ---------------------------------------------------------------------------
#
# 源表字段的真相是**本地 parquet 的实际 schema**，不是手写清单。
# 手写清单只能覆盖"当初写它的人知道的列"，数据源换口径后必然漂移
# （实测：扶摇口径的利润表没有 total_revenue/total_costs/diluted_eps，
#  资产负债表里没有 total_hldr_eqy_inc_min_int，却多了 cash_equivalents 等）。
# 因此：策展清单只负责"这个字段该叫什么口径"，**存不存在由 schema 说了算**。


def resolve_data_root(data_root: Optional[str] = None) -> Path:
    """数据根目录：显式传入优先，否则用 DATA_DIR / 项目 data/。"""
    from app.utils.parquet_job_helpers import default_data_root

    return Path(data_root) if data_root else Path(default_data_root())


def source_table_paths() -> Dict[str, str]:
    """口径参考源表 → data/ 下的相对路径。

    物理布局以 data_health_service 的数据集清单为准（避免第二份手写路径清单）；
    cyq_perf 已从自动下载链摘除、不在健康度清单里，这里单独补一条。
    """
    from app.services.data_health_service import DATASET_SPECS, FILE_DATASET_SPECS

    paths = {spec["key"]: spec["rel"] for spec in DATASET_SPECS}
    for spec in FILE_DATASET_SPECS:
        paths[spec["key"]] = spec["rel"]
    paths["cyq_perf"] = "cyq_perf"
    return paths


def _parquet_columns(rel_path: str, data_root: Path) -> Optional[Dict[str, str]]:
    """读该表真实 parquet 的列（只读元数据，不读数据行）。

    返回 {列名: parquet 类型}；本地没有该表数据时返回 None（调用方回退策展清单）。
    """
    target = data_root / rel_path
    if rel_path.endswith(".parquet"):
        candidates = [target] if target.exists() else []
    else:
        candidates = sorted(target.glob("**/data.parquet"))
    if not candidates:
        return None
    try:
        import pyarrow.parquet as pq

        schema = pq.ParquetFile(candidates[-1]).schema_arrow
    except Exception as exc:  # noqa: BLE001 - 读不到 schema 时退回策展清单
        logger.warning(f"[text2sql_semantics] 读取 {rel_path} schema 失败: {exc}")
        return None
    return {f.name: str(f.type) for f in schema}


def _field_type_from_parquet(parquet_type: str) -> str:
    """parquet 物理类型 → 语义层字段类型。"""
    lowered = parquet_type.lower()
    if "timestamp" in lowered or lowered.startswith("date"):
        return "DATE"
    if any(token in lowered for token in ("int", "float", "double", "decimal")):
        return "NUMERIC"
    return "TEXT"


def collect_real_schemas(data_root: Optional[str] = None) -> Dict[str, Dict[str, str]]:
    """所有源表的真实列集合：{表名: {列名: parquet 类型}}（只含本地有数据的表）。"""
    root = resolve_data_root(data_root)
    paths = source_table_paths()
    schemas: Dict[str, Dict[str, str]] = {}
    for table in SOURCE_TABLE_SPECS:
        rel = paths.get(table)
        if not rel:
            continue
        columns = _parquet_columns(rel, root)
        if columns:
            schemas[table] = columns
    return schemas


# ---------------------------------------------------------------------------
# 1. 可查询虚拟表：从执行器 TABLE_COLUMNS 派生（不手写，避免与代码漂移）
# ---------------------------------------------------------------------------


def queryable_tables() -> Dict[str, Dict[str, str]]:
    """Text2SQL 执行器当前真正支持的虚拟表 → {表名: {列名: 源字段}}。"""
    from app.services.text2sql_engine import QueryExecutor

    return {name: dict(cols) for name, cols in QueryExecutor.TABLE_COLUMNS.items()}


def queryable_table_sources() -> Dict[str, str]:
    """虚拟表 → Parquet 源文件。"""
    from app.services.text2sql_engine import QueryExecutor

    return dict(QueryExecutor.TABLE_SOURCES)


# ---------------------------------------------------------------------------
# 2. 字段标签：跨表复用的中文别名 / 业务含义
# ---------------------------------------------------------------------------

COMMON_FIELDS: Dict[str, Dict[str, Any]] = {
    "ts_code": {"alias": "股票代码", "type": "TEXT",
                 "meaning": "TS 代码，形如 000001.SZ（交易所后缀 .SZ/.SH/.BJ）",
                 "synonyms": ["代码", "股票代码", "证券代码"]},
    "trade_date": {"alias": "交易日期", "type": "DATE",
                   "meaning": "交易日；日频表按此对齐，join 的主键之一",
                   "synonyms": ["日期", "交易日", "交易时间"]},
    "end_date": {"alias": "报告期", "type": "DATE",
                 "meaning": "财报所属报告期（如 20260630），非披露日",
                 "synonyms": ["报告期", "期末", "报告截止日"]},
    "ann_date": {"alias": "公告日", "type": "DATE",
                 "meaning": "财报实际披露日；point-in-time 口径必须用它而非报告期",
                 "synonyms": ["公告日", "披露日", "发布日期"]},
    "close": {"alias": "收盘价", "type": "NUMERIC",
              "meaning": "不复权收盘价（复权口径见 adj_factor）",
              "synonyms": ["收盘价", "收盘"]},
    "open": {"alias": "开盘价", "type": "NUMERIC", "meaning": "不复权开盘价",
             "synonyms": ["开盘价", "开盘"]},
    "high": {"alias": "最高价", "type": "NUMERIC", "meaning": "不复权最高价",
             "synonyms": ["最高价", "最高"]},
    "low": {"alias": "最低价", "type": "NUMERIC", "meaning": "不复权最低价",
            "synonyms": ["最低价", "最低"]},
    "vol": {"alias": "成交量", "type": "NUMERIC", "meaning": "成交量（手）",
            "synonyms": ["成交量", "量"]},
    "amount": {"alias": "成交额", "type": "NUMERIC", "meaning": "成交额（元）",
               "synonyms": ["成交额", "成交金额", "额"]},
    "pct_chg": {"alias": "涨跌幅", "type": "NUMERIC", "meaning": "当日涨跌幅，单位 %",
                "synonyms": ["涨跌幅", "涨跌", "涨幅"]},
    "pe_ttm": {"alias": "PE(TTM)", "type": "NUMERIC",
               "meaning": "滚动市盈率 = 总市值 / 最近四个季度归母净利；负值表示亏损",
               "synonyms": ["市盈率", "PE", "滚动市盈率", "PE_TTM"]},
    "pb": {"alias": "市净率", "type": "NUMERIC", "meaning": "市净率 = 总市值 / 归母净资产",
           "synonyms": ["市净率", "PB"]},
    "total_mv": {"alias": "总市值", "type": "NUMERIC", "meaning": "总市值（元）",
                 "synonyms": ["总市值", "市值"]},
    "circ_mv": {"alias": "流通市值", "type": "NUMERIC", "meaning": "流通市值（元）",
                "synonyms": ["流通市值", "流通盘"]},
    "turnover_rate": {"alias": "换手率", "type": "NUMERIC",
                      "meaning": "当日成交量 / 流通股本，单位 %",
                      "synonyms": ["换手率", "换手"]},
    "total_revenue": {"alias": "营业总收入", "type": "NUMERIC",
                      "meaning": "营业总收入（含其他业务收入），与营业收入口径不同",
                      "synonyms": ["营业总收入", "总营收"]},
    "revenue": {"alias": "营业收入", "type": "NUMERIC", "meaning": "主营业务收入",
                "synonyms": ["营业收入", "营收", "收入"]},
    "operate_profit": {"alias": "营业利润", "type": "NUMERIC",
                       "meaning": "营业利润 = 营业总收入 − 营业总成本（未扣所得税）",
                       "synonyms": ["营业利润", "经营利润"]},
    "n_income": {"alias": "净利润", "type": "NUMERIC",
                 "meaning": "合并报表净利润（含少数股东损益）",
                 "synonyms": ["净利润", "归母前净利润"]},
    "n_income_attr_p": {"alias": "归母净利润", "type": "NUMERIC",
                        "meaning": "归属于母公司股东的净利润（计算 ROE/EPS 常用口径）",
                        "synonyms": ["归母净利润", "归母净利", "归属母公司净利润"]},
    "total_assets": {"alias": "资产总计", "type": "NUMERIC", "meaning": "资产总计",
                     "synonyms": ["总资产", "资产总计"]},
    "total_liab": {"alias": "负债合计", "type": "NUMERIC", "meaning": "负债合计",
                   "synonyms": ["总负债", "负债合计"]},
    "total_hldr_eqy_inc_min_int": {"alias": "所有者权益合计", "type": "NUMERIC",
                                   "meaning": "股东权益合计（含少数股东权益）",
                                   "synonyms": ["股东权益", "净资产", "所有者权益"]},
    "n_cashflow_act": {"alias": "经营活动现金流净额", "type": "NUMERIC",
                       "meaning": "经营活动产生的现金流量净额",
                       "synonyms": ["经营现金流", "经营性现金流"]},
    "factor_id": {"alias": "因子ID", "type": "TEXT", "meaning": "因子标识",
                  "synonyms": ["因子", "因子名"]},
    "factor_value": {"alias": "因子值", "type": "NUMERIC", "meaning": "因子原始值",
                     "synonyms": ["因子值", "因子"]},
    "percentile_rank": {"alias": "截面百分位", "type": "NUMERIC",
                        "meaning": "当日全市场截面百分位（0-100），越大表示越优",
                        "synonyms": ["百分位", "分位"]},
    "z_score": {"alias": "Z 分数", "type": "NUMERIC",
                "meaning": "当日截面标准化 Z 值（均值 0 标准差 1）",
                "synonyms": ["zscore", "标准分", "标准化值"]},
}

# ---------------------------------------------------------------------------
# 3. 源表口径（仅供口径参考，Text2SQL 不能直接查）
# ---------------------------------------------------------------------------

SOURCE_TABLE_SPECS: Dict[str, Dict[str, Any]] = {
    "daily_history": {
        "alias": "日线行情",
        "domain": "行情",
        "description": "日频开高低收与成交量额（不复权）。口径参考表；"
                       "Text2SQL 查询请用 stock_business 虚拟表。",
        "common": ["ts_code", "trade_date", "open", "high", "low", "close", "vol", "amount"],
        "fields": {
            "pre_close": ("NUMERIC", "昨收价", "前收盘价（不复权）"),
            "change": ("NUMERIC", "涨跌额", "相对昨收的涨跌金额"),
            "pct_chg": ("NUMERIC", "涨跌幅", "相对昨收的涨跌幅，单位 %"),
            "vol": ("NUMERIC", "成交量", "成交量（手）"),
            "amount": ("NUMERIC", "成交额", "成交额（元）"),
        },
    },
    "daily_basic": {
        "alias": "每日指标",
        "domain": "估值与交易",
        "description": "每日估值/市值/换手指标。口径参考表；"
                       "Text2SQL 查询请用 stock_business 虚拟表。",
        "common": ["ts_code", "trade_date", "close", "pe_ttm", "pb", "turnover_rate", "total_mv", "circ_mv"],
        "fields": {
            "close": ("NUMERIC", "收盘价", "当日收盘价"),
            "turnover_rate": ("NUMERIC", "换手率", "成交量 / 流通股本，单位 %"),
            "turnover_rate_f": ("NUMERIC", "自由流通换手率", "自由流通股本口径换手率"),
            "volume_ratio": ("NUMERIC", "量比", "当日成交量 / 过去 5 日均量"),
            "pe": ("NUMERIC", "PE(静)", "静态市盈率 = 总市值 / 上年度归母净利"),
            "pb": ("NUMERIC", "市净率", "市净率 = 总市值 / 归母净资产"),
            "ps": ("NUMERIC", "PS(静)", "静态市销率 = 总市值 / 上年度营业收入"),
            "ps_ttm": ("NUMERIC", "PS(TTM)", "滚动市销率 = 总市值 / 最近四个季度营业收入"),
            "dv_ratio": ("NUMERIC", "股息率(静)", "上年度分红 / 当前股价，单位 %"),
            "dv_ttm": ("NUMERIC", "股息率(TTM)", "滚动 12 个月分红 / 当前股价，单位 %"),
            "total_share": ("NUMERIC", "总股本", "总股本（万股）"),
            "float_share": ("NUMERIC", "流通股本", "流通股本（万股）"),
            "free_share": ("NUMERIC", "自由流通股本", "自由流通股本（万股）"),
            "total_mv": ("NUMERIC", "总市值", "总市值（万元）"),
            "circ_mv": ("NUMERIC", "流通市值", "流通市值（万元）"),
        },
    },
    "moneyflow": {
        "alias": "资金流",
        "domain": "资金面",
        "description": "大单/超大单买卖金额与净流入。口径参考表；"
                       "Text2SQL 查询请用 stock_moneyflow 虚拟表。",
        "common": ["ts_code", "trade_date"],
        "fields": {
            "buy_lg_amount": ("NUMERIC", "大单买入额", "大单买入金额（万元）"),
            "buy_elg_amount": ("NUMERIC", "超大单买入额", "超大单买入金额（万元）"),
            "sell_lg_amount": ("NUMERIC", "大单卖出额", "大单卖出金额（万元）"),
            "sell_elg_amount": ("NUMERIC", "超大单卖出额", "超大单卖出金额（万元）"),
            "net_mf_amount": ("NUMERIC", "资金净流入额", "净流入额（万元）= 买入合计 − 卖出合计"),
            "net_mf_vol": ("NUMERIC", "资金净流入量", "净流入量（手）"),
        },
    },
    "adj_factor": {
        "alias": "复权因子",
        "domain": "行情",
        "description": "前复权因子。口径参考表；复权口径问题请先查该表。",
        "common": ["ts_code", "trade_date"],
        "fields": {
            "adj_factor": ("NUMERIC", "复权因子", "前复权因子；复权价 = 原始价 × 因子"),
        },
    },
    "income_statement": {
        "alias": "利润表",
        "domain": "基本面",
        "description": "利润表（报告期口径 + 公告日口径）。"
                       "口径参考表；Text2SQL 目前不支持直接查该表。",
        "common": ["ts_code", "end_date", "ann_date", "total_revenue", "revenue", "operate_profit", "n_income", "n_income_attr_p"],
        "fields": {
            "total_costs": ("NUMERIC", "营业总成本", "营业总成本"),
            "total_profit": ("NUMERIC", "利润总额", "利润总额"),
            "income_tax": ("NUMERIC", "所得税费用", "所得税费用"),
            "basic_eps": ("NUMERIC", "基本每股收益", "基本每股收益（元）"),
            "diluted_eps": ("NUMERIC", "稀释每股收益", "稀释每股收益（元）"),
        },
    },
    "balance_sheet": {
        "alias": "资产负债表",
        "domain": "基本面",
        "description": "资产负债表（报告期口径 + 公告日口径）。"
                       "口径参考表；Text2SQL 目前不支持直接查该表。",
        "common": ["ts_code", "end_date", "ann_date", "total_assets", "total_liab", "total_hldr_eqy_inc_min_int"],
        "fields": {
            "total_cur_assets": ("NUMERIC", "流动资产合计", "流动资产合计"),
            "money_cap": ("NUMERIC", "货币资金", "货币资金"),
            "accounts_receiv": ("NUMERIC", "应收账款", "应收账款"),
            "inventories": ("NUMERIC", "存货", "存货"),
            "fix_assets": ("NUMERIC", "固定资产", "固定资产"),
            "intan_assets": ("NUMERIC", "无形资产", "无形资产"),
            "goodwill": ("NUMERIC", "商誉", "商誉"),
            "total_cur_liab": ("NUMERIC", "流动负债合计", "流动负债合计"),
            "st_borr": ("NUMERIC", "短期借款", "短期借款"),
            "lt_borr": ("NUMERIC", "长期借款", "长期借款"),
            "total_share": ("NUMERIC", "股本", "股本"),
        },
    },
    "cash_flow": {
        "alias": "现金流量表",
        "domain": "基本面",
        "description": "现金流量表（报告期口径 + 公告日口径）。"
                       "口径参考表；Text2SQL 目前不支持直接查该表。",
        "common": ["ts_code", "end_date", "ann_date", "n_cashflow_act"],
        "fields": {
            "c_inf_fr_operate_a": ("NUMERIC", "经营活动现金流入小计", "经营活动现金流入小计"),
            "st_cash_out_act": ("NUMERIC", "经营活动现金流出小计", "经营活动现金流出小计"),
            "n_cashflow_inv_act": ("NUMERIC", "投资活动现金流净额", "投资活动产生的现金流量净额"),
            "stot_inflows_inv_act": ("NUMERIC", "投资活动现金流入小计", "投资活动现金流入小计"),
            "stot_outflows_inv_act": ("NUMERIC", "投资活动现金流出小计", "投资活动现金流出小计"),
            "n_cash_flows_fnc_act": ("NUMERIC", "筹资活动现金流净额", "筹资活动产生的现金流量净额"),
            "free_cashflow": ("NUMERIC", "自由现金流", "简化口径：经营现金流净额 − 资本开支"),
            "c_cash_equ_end_period": ("NUMERIC", "期末现金余额", "期末现金及现金等价物余额"),
        },
    },
    "index_daily": {
        "alias": "指数日线",
        "domain": "行情",
        "description": "宽基与申万一级行业指数日线。口径参考表；"
                       "Text2SQL 目前不支持直接查该表。",
        "common": ["ts_code", "trade_date", "open", "high", "low", "close", "pct_chg", "vol", "amount"],
        "fields": {
            "pct_chg": ("NUMERIC", "涨跌幅", "指数当日涨跌幅，单位 %"),
            "vol": ("NUMERIC", "成交量", "成交量（手）"),
            "amount": ("NUMERIC", "成交额", "成交额（元）"),
        },
    },
    "stock_basic": {
        "alias": "股票基础信息",
        "domain": "基础信息",
        "description": "股票代码/名称/行业/上市状态。口径参考表。",
        "common": ["ts_code"],
        "fields": {
            "symbol": ("TEXT", "交易代码", "不带后缀的 6 位代码"),
            "name": ("TEXT", "股票简称", "股票简称"),
            "area": ("TEXT", "地域", "注册地省份"),
            "industry": ("TEXT", "行业", "申万一级行业（部分股票可能为空）"),
            "market": ("TEXT", "上市板块", "主板/创业板/科创板/北交所"),
            "list_date": ("DATE", "上市日期", "上市日期"),
            "list_status": ("TEXT", "上市状态", "L=上市，D=退市；默认口径剔除退市股"),
            "is_hs": ("TEXT", "沪深港通标的", "是否沪深港通标的"),
        },
    },
    "cyq_perf": {
        "alias": "筹码分布",
        "domain": "资金面",
        "description": "筹码成本分布与获利盘。口径参考表。",
        "common": ["ts_code", "trade_date"],
        "fields": {
            "cost_5pct": ("NUMERIC", "5% 成本价", "5% 分位成本价"),
            "cost_15pct": ("NUMERIC", "15% 成本价", "15% 分位成本价"),
            "cost_50pct": ("NUMERIC", "50% 成本价", "中位成本价（平均成本近似）"),
            "cost_85pct": ("NUMERIC", "85% 成本价", "85% 分位成本价"),
            "cost_95pct": ("NUMERIC", "95% 成本价", "95% 分位成本价"),
            "winner_rate": ("NUMERIC", "获利盘比例", "当前价以下筹码占比，单位 %"),
            "concentration": ("NUMERIC", "筹码集中度", "成本区间宽度，越小越集中"),
        },
    },
    "factor_values": {
        "alias": "因子值",
        "domain": "因子",
        "description": "因子计算结果与截面标准化列。口径参考表。",
        "common": ["ts_code", "trade_date", "factor_id", "factor_value", "percentile_rank", "z_score"],
        "fields": {
            "percentile_rank": ("NUMERIC", "截面百分位", "当日截面百分位（0-100）"),
            "z_score": ("NUMERIC", "Z 分数", "当日截面标准化 Z 值"),
        },
    },
}

# ---------------------------------------------------------------------------
# 4. 业务口径词典（是否 TTM / 复权 / PIT 显式标注）
# ---------------------------------------------------------------------------

BUSINESS_DICTIONARY: List[Dict[str, Any]] = [
    # ---- 财务口径 ----
    {"category": "财务口径", "standard_term": "净利润",
     "synonyms": ["净利润", "合并净利润", "归母前净利"],
     "description": "合并报表净利润（含少数股东损益），字段 n_income；问「归母」时不要用它。",
     "mapping_field": "n_income", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "归母净利润",
     "synonyms": ["归母净利润", "归属净利润", "母公司股东净利润"],
     "description": "归属于母公司股东的净利润，字段 n_income_attr_p；ROE/EPS/PE 通用此口径。",
     "mapping_field": "n_income_attr_p", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "营业收入",
     "synonyms": ["营业收入", "营收", "主营业务收入"],
     "description": "主营业务收入，字段 revenue；与营业总收入 total_revenue 不同。",
     "mapping_field": "revenue", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "营业总收入",
     "synonyms": ["营业总收入", "总营收"],
     "description": "含其他业务收入的营业总收入，字段 total_revenue。",
     "mapping_field": "total_revenue", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "TTM 净利润",
     "synonyms": ["TTM净利", "滚动净利", "过去12个月净利"],
     "description": "最近四个季度归母净利之和；单季报需自行累加四季，不可直接取单期值。",
     "mapping_field": "n_income_attr_p", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "毛利率",
     "synonyms": ["毛利率", "毛利占比"],
     "description": "（营业收入 − 营业成本）/ 营业收入；营业成本字段 oper_cost。",
     "mapping_field": "oper_cost", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "净利率",
     "synonyms": ["净利率", "销售净利率"],
     "description": "归母净利润 / 营业收入。",
     "mapping_field": "n_income_attr_p", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "ROE",
     "synonyms": ["ROE", "净资产收益率", "股东回报率"],
     "description": "归母净利润 TTM / 期末归母净资产（total_hldr_eqy_inc_min_int）。",
     "mapping_field": "n_income_attr_p", "mapping_table": "income_statement"},
    {"category": "财务口径", "standard_term": "资产负债率",
     "synonyms": ["资产负债率", "负债率"],
     "description": "负债合计 / 资产总计。",
     "mapping_field": "total_liab", "mapping_table": "balance_sheet"},
    {"category": "财务口径", "standard_term": "经营活动现金流净额",
     "synonyms": ["经营现金流", "经营性现金流净额"],
     "description": "经营活动产生的现金流量净额，字段 n_cashflow_act。",
     "mapping_field": "n_cashflow_act", "mapping_table": "cash_flow"},
    # ---- 估值口径 ----
    {"category": "估值口径", "standard_term": "PE(TTM)",
     "synonyms": ["PE", "市盈率", "滚动市盈率", "PE_TTM"],
     "description": "滚动市盈率，字段 pe_ttm；亏损股为负值或缺失。",
     "mapping_field": "pe_ttm", "mapping_table": "daily_basic"},
    {"category": "估值口径", "standard_term": "PE(静)",
     "synonyms": ["静态市盈率", "PE静态", "PE_LYR"],
     "description": "静态市盈率，字段 pe，取上年度归母净利；与 PE(TTM) 口径不同。",
     "mapping_field": "pe", "mapping_table": "daily_basic"},
    {"category": "估值口径", "standard_term": "PB",
     "synonyms": ["PB", "市净率"],
     "description": "市净率，字段 pb。",
     "mapping_field": "pb", "mapping_table": "daily_basic"},
    {"category": "估值口径", "standard_term": "PS(TTM)",
     "synonyms": ["PS", "市销率", "PS_TTM"],
     "description": "滚动市销率，字段 ps_ttm。",
     "mapping_field": "ps_ttm", "mapping_table": "daily_basic"},
    {"category": "估值口径", "standard_term": "股息率",
     "synonyms": ["股息率", "分红率", "红利"],
     "description": "静态股息率 dv_ratio / 滚动股息率 dv_ttm，两者口径不同。",
     "mapping_field": "dv_ratio", "mapping_table": "daily_basic"},
    {"category": "估值口径", "standard_term": "总市值",
     "synonyms": ["总市值", "市值"],
     "description": "总市值，daily_basic 口径单位万元（total_mv）。",
     "mapping_field": "total_mv", "mapping_table": "daily_basic"},
    {"category": "估值口径", "standard_term": "流通市值",
     "synonyms": ["流通市值", "流通盘"],
     "description": "流通市值，字段 circ_mv，单位万元。",
     "mapping_field": "circ_mv", "mapping_table": "daily_basic"},
    # ---- 技术指标 ----
    {"category": "技术指标", "standard_term": "动量",
     "synonyms": ["动量", "涨跌幅因子", "价格动量"],
     "description": "过去 N 个交易日复权收盘价收益率；系统内置 momentum_5d/20d 等。",
     "mapping_field": "factor_pct_change", "mapping_table": "stock_business"},
    {"category": "技术指标", "standard_term": "波动率",
     "synonyms": ["波动率", "volatility", "风险波动"],
     "description": "过去 N 日收益率标准差（年化与否需在报告中说明）。",
     "mapping_field": "factor_vol", "mapping_table": "stock_business"},
    {"category": "技术指标", "standard_term": "RSI",
     "synonyms": ["RSI", "相对强弱指标"],
     "description": "相对强弱指标，虚拟表 stock_factor 提供 rsi_6/12/24。",
     "mapping_field": "rsi_6", "mapping_table": "stock_factor"},
    {"category": "技术指标", "standard_term": "MACD",
     "synonyms": ["MACD", "异同移动平均"],
     "description": "macd / macd_dif / macd_dea 三列分别为柱、dif、dea。",
     "mapping_field": "macd", "mapping_table": "stock_factor"},
    {"category": "技术指标", "standard_term": "KDJ",
     "synonyms": ["KDJ", "随机指标"],
     "description": "kdj_k / kdj_d / kdj_j。",
     "mapping_field": "kdj_k", "mapping_table": "stock_factor"},
    {"category": "技术指标", "standard_term": "换手率",
     "synonyms": ["换手率", "换手"],
     "description": "当日成交量 / 流通股本，单位 %；自由流通口径用 turnover_rate_f。",
     "mapping_field": "turnover_rate", "mapping_table": "stock_business"},
    {"category": "技术指标", "standard_term": "量比",
     "synonyms": ["量比", "成交量比"],
     "description": "当日成交量 / 过去 5 日均量，字段 volume_ratio。",
     "mapping_field": "volume_ratio", "mapping_table": "daily_basic"},
    # ---- 资金面 ----
    {"category": "资金面", "standard_term": "资金净流入",
     "synonyms": ["主力净流入", "资金净流入", "净流入"],
     "description": "net_mf_amount，单位万元；大单=lg，超大单=elg。",
     "mapping_field": "net_mf_amount", "mapping_table": "stock_moneyflow"},
    {"category": "资金面", "standard_term": "超大单净买额",
     "synonyms": ["超大单", "特大单"],
     "description": "buy_elg_amount − sell_elg_amount，单位万元。",
     "mapping_field": "buy_elg_amount", "mapping_table": "moneyflow"},
    {"category": "资金面", "standard_term": "大单净买额",
     "synonyms": ["大单", "大单净额"],
     "description": "buy_lg_amount − sell_lg_amount，单位万元。",
     "mapping_field": "buy_lg_amount", "mapping_table": "moneyflow"},
    {"category": "资金面", "standard_term": "获利盘比例",
     "synonyms": ["获利盘", "筹码获利比例"],
     "description": "当前价以下筹码占比（winner_rate，单位 %），来自筹码分布。",
     "mapping_field": "winner_rate", "mapping_table": "cyq_perf"},
    {"category": "资金面", "standard_term": "筹码集中度",
     "synonyms": ["筹码集中度", "集中度"],
     "description": "成本区间宽度（cost_95pct − cost_5pct）/ cost_50pct，越小越集中。",
     "mapping_field": "concentration", "mapping_table": "cyq_perf"},
    # ---- 时间与数据口径 ----
    {"category": "时间口径", "standard_term": "公告日 PIT",
     "synonyms": ["PIT", "point in time", "公告日口径"],
     "description": "基本面因子必须按 ann_date（公告日）打点，用 end_date 会对未来财报前视。",
     "mapping_field": "ann_date", "mapping_table": "income_statement"},
    {"category": "时间口径", "standard_term": "报告期",
     "synonyms": ["报告期", "财报期末"],
     "description": "end_date 表示财报所属期（如 20260630），不等于披露日。",
     "mapping_field": "end_date", "mapping_table": "income_statement"},
    {"category": "时间口径", "standard_term": "复权价",
     "synonyms": ["前复权", "复权价格", "复权"],
     "description": "前复权价 = 不复权价 × adj_factor；因子计算默认用复权口径。",
     "mapping_field": "adj_factor", "mapping_table": "adj_factor"},
    {"category": "时间口径", "standard_term": "不复权价",
     "synonyms": ["不复权", "原始价格"],
     "description": "原始成交价（daily_history.close）；筹码成本类指标必须与不复权价同口径。",
     "mapping_field": "close", "mapping_table": "daily_history"},
    {"category": "时间口径", "standard_term": "截面标准化",
     "synonyms": ["标准化", "Z分数", "百分位"],
     "description": "因子落库时按当日全市场截面算 percentile_rank 与 z_score。",
     "mapping_field": "percentile_rank", "mapping_table": "factor_values"},
    {"category": "时间口径", "standard_term": "交易日",
     "synonyms": ["交易日", "交易日期"],
     "description": "以交易日历为准；停牌日无行情行，做时序对齐不要用自然日。",
     "mapping_field": "trade_date", "mapping_table": "daily_history"},
    # ---- 组合与收益 ----
    {"category": "组合收益", "standard_term": "超额收益",
     "synonyms": ["超额", "alpha", "超额收益"],
     "description": "策略净值 / 基准净值 − 1，基准默认沪深300（000300.SH）。",
     "mapping_field": "close", "mapping_table": "index_daily"},
    {"category": "组合收益", "standard_term": "年化收益",
     "synonyms": ["年化", "年化收益率", "annual return"],
     "description": "按回测区间交易日数折算；短区间年化值波动极大，需标注区间。",
     "mapping_field": "close", "mapping_table": "index_daily"},
    {"category": "组合收益", "standard_term": "最大回撤",
     "synonyms": ["回撤", "最大回撤", "drawdown"],
     "description": "净值相对历史峰值的最大跌幅，按日频净值计算。",
     "mapping_field": "close", "mapping_table": "index_daily"},
    {"category": "组合收益", "standard_term": "夏普比率",
     "synonyms": ["夏普", "Sharpe", "sharpe"],
     "description": "(年化收益 − 无风险利率) / 年化波动；无风险利率默认 3%（RISK_FREE_RATE）。",
     "mapping_field": "factor_vol", "mapping_table": "stock_business"},
]


#: 策展列名 → 本地数据源里的等价列名（实测存在时才使用）
#: 例：策展清单写的是 tushare 口径的 total_revenue，本地扶摇口径只有 revenue。
FIELD_FALLBACKS: Dict[Tuple[str, str], str] = {
    ("income_statement", "total_revenue"): "revenue",
    ("income_statement", "total_costs"): "oper_cost",
    ("income_statement", "diluted_eps"): "basic_eps",
    ("balance_sheet", "total_hldr_eqy_inc_min_int"): "total_hldr_eqy_exc_min_int",
    ("balance_sheet", "money_cap"): "cash_equivalents",
}

# ---------------------------------------------------------------------------
# 5. 查询模板（query_template）
# ---------------------------------------------------------------------------
#
# 模板只能用**可查询虚拟表**及其 SQL 列名（QueryExecutor.TABLE_COLUMNS 的左值），
# 否则模板一执行就是"表不存在"。SQL 为单条只读 SELECT，符合 validate_readonly_sql。

QUERY_TEMPLATES: List[Dict[str, Any]] = [
    {
        "template_id": "top_gainers",
        "template_name": "当日涨幅榜",
        "intent_pattern": "涨幅|涨得最多|涨幅榜|涨得好的股票",
        "sql_template": (
            "SELECT ts_code, stock_name, daily_close, factor_pct_change "
            "FROM stock_business WHERE trade_date = ? "
            "ORDER BY factor_pct_change DESC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD，缺省取最新交易日"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "top_losers",
        "template_name": "当日跌幅榜",
        "intent_pattern": "跌幅|跌得最多|跌幅榜",
        "sql_template": (
            "SELECT ts_code, stock_name, daily_close, factor_pct_change "
            "FROM stock_business WHERE trade_date = ? "
            "ORDER BY factor_pct_change ASC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "stock_quote",
        "template_name": "个股近期行情",
        "intent_pattern": "行情|收盘价|近期价格|走势",
        "sql_template": (
            "SELECT ts_code, trade_date, daily_close, vol, amount "
            "FROM stock_business WHERE ts_code = ? "
            "ORDER BY trade_date DESC LIMIT ?"
        ),
        "parameters": [
            {"name": "ts_code", "type": "TEXT", "required": True,
             "description": "股票代码，如 000001.SZ"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回天数，默认 20"},
        ],
    },
    {
        "template_id": "value_screen",
        "template_name": "低估值筛选",
        "intent_pattern": "低估|便宜|估值低|市盈率低",
        "sql_template": (
            "SELECT ts_code, stock_name, pe_ttm, pb, total_mv "
            "FROM stock_business WHERE pe_ttm > 0 AND pe_ttm < ? "
            "ORDER BY pe_ttm ASC LIMIT ?"
        ),
        "parameters": [
            {"name": "pe_ttm_max", "type": "NUMERIC", "required": True,
             "description": "PE(TTM) 上限"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "turnover_rank",
        "template_name": "换手率排行",
        "intent_pattern": "换手|活跃|交投",
        "sql_template": (
            "SELECT ts_code, stock_name, turnover_rate, circ_mv "
            "FROM stock_business WHERE trade_date = ? "
            "ORDER BY turnover_rate DESC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "moneyflow_rank",
        "template_name": "资金净流入排行",
        "intent_pattern": "资金流|净流入|主力流入",
        "sql_template": (
            "SELECT ts_code, net_mf_amount, net_mf_vol "
            "FROM stock_moneyflow WHERE trade_date = ? "
            "ORDER BY net_mf_amount DESC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "rsi_oversold",
        "template_name": "RSI 超卖筛选",
        "intent_pattern": "RSI|超卖|超买",
        "sql_template": (
            "SELECT ts_code, rsi_6, rsi_12, rsi_24 "
            "FROM stock_factor WHERE trade_date = ? AND rsi_6 < ? "
            "ORDER BY rsi_6 ASC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD"},
            {"name": "rsi_threshold", "type": "NUMERIC", "required": True,
             "description": "RSI 阈值，如 30"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "macd_cross",
        "template_name": "MACD 金叉筛选",
        "intent_pattern": "MACD|金叉|死叉",
        "sql_template": (
            "SELECT ts_code, trade_date, macd, macd_dif, macd_dea "
            "FROM stock_factor WHERE trade_date = ? AND macd > macd_dif AND macd_dif > macd_dea "
            "ORDER BY macd DESC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "market_cap_rank",
        "template_name": "总市值排行",
        "intent_pattern": "市值|大盘股|权重股",
        "sql_template": (
            "SELECT ts_code, stock_name, total_mv, circ_mv "
            "FROM stock_business WHERE trade_date = ? "
            "ORDER BY total_mv DESC LIMIT ?"
        ),
        "parameters": [
            {"name": "trade_date", "type": "TEXT", "required": True,
             "description": "交易日 YYYYMMDD"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 20"},
        ],
    },
    {
        "template_id": "index_directory",
        "template_name": "指数目录查询",
        "intent_pattern": "指数|沪深300|中证|指数列表",
        "sql_template": (
            "SELECT ts_code, name, fullname, market, publisher, index_type "
            "FROM index_basic WHERE market = ? LIMIT ?"
        ),
        "parameters": [
            {"name": "market", "type": "TEXT", "required": False,
             "description": "市场，如 SSE / SZSE"},
            {"name": "limit", "type": "INTEGER", "required": False,
             "description": "返回条数，默认 50"},
        ],
    },
]

# ---------------------------------------------------------------------------
# 6. 组装 + 幂等 seed
# ---------------------------------------------------------------------------

def _field_meta(table: str, field: str) -> Dict[str, Any]:
    """字段元数据：优先用公共定义，其次用表内自定义，最后退化为通用描述。"""
    common = COMMON_FIELDS.get(field)
    if common:
        return {
            "field_name": field,
            "field_alias": common["alias"],
            "field_type": common["type"],
            "description": common["meaning"],
            "business_meaning": common["meaning"],
            "synonyms": list(common.get("synonyms") or []),
        }
    spec = SOURCE_TABLE_SPECS.get(table, {}).get("fields", {}).get(field)
    if spec:
        ftype, alias, meaning = spec
        return {
            "field_name": field,
            "field_alias": alias,
            "field_type": ftype,
            "description": meaning,
            "business_meaning": meaning,
            "synonyms": [alias],
        }
    return {
        "field_name": field,
        "field_alias": field,
        "field_type": "TEXT",
        "description": f"{table}.{field}",
        "business_meaning": f"{table}.{field}",
        "synonyms": [],
    }


def _auto_field_meta(table: str, column: str, parquet_type: str) -> Dict[str, Any]:
    """实测存在但未策展的列：给类型与中性描述，不臆造业务口径。"""
    common = COMMON_FIELDS.get(column)
    if common:
        return {
            "field_name": column,
            "field_alias": common["alias"],
            "field_type": common["type"],
            "description": common["meaning"],
            "business_meaning": common["meaning"],
            "synonyms": list(common.get("synonyms") or []),
        }
    label = SOURCE_TABLE_SPECS.get(table, {}).get("alias", table)
    meaning = f"{label}原始列 {column}（本地 parquet 实测存在，尚无策展口径）"
    return {
        "field_name": column,
        "field_alias": column,
        "field_type": _field_type_from_parquet(parquet_type),
        "description": meaning,
        "business_meaning": meaning,
        "synonyms": [column],
    }


def _validate_dictionary(
    schemas: Dict[str, Dict[str, str]]
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """校验口径映射列是否真实存在。

    真实 schema 可得时：映射列不存在 → 先查等价改名兜底；仍没有则**清空映射**
    （保留口径文字与公式，但不指向不存在的列）。每次改写都记进 notes，不静默。
    """
    entries: List[Dict[str, Any]] = []
    notes: List[Dict[str, Any]] = []
    for item in BUSINESS_DICTIONARY:
        entry = dict(item)
        table = entry.get("mapping_table")
        field = entry.get("mapping_field")
        real = schemas.get(table)
        if real is not None and field and field not in real:
            fallback = FIELD_FALLBACKS.get((table, field))
            if fallback and fallback in real:
                entry["mapping_field"] = fallback
                entry["description"] = (
                    f"{entry['description']}（本地实测无 {field} 列，已按 {fallback} 兜底）"
                )
                notes.append({"term": entry["standard_term"], "action": "remap",
                              "from": field, "to": fallback, "table": table})
            else:
                entry["mapping_table"] = None
                entry["mapping_field"] = None
                entry["description"] = (
                    f"{entry['description']}（本地实测无 {field} 列，映射已清空）"
                )
                notes.append({"term": entry["standard_term"], "action": "clear",
                              "field": field, "table": table})
        entries.append(entry)
    return entries, notes


def build_metadata(data_root: Optional[str] = None) -> Dict[str, List[Dict[str, Any]]]:
    """构建完整语义层（不落库）：tables / fields / dictionary / templates。

    - 可查询虚拟表的字段一律从 QueryExecutor.TABLE_COLUMNS 派生（执行器契约是真相）。
    - 口径参考源表的字段从**本地 parquet 实测 schema** 派生：
      剔除本地不存在的策展列、补全真实存在但未策展的列；
      本地无该表数据时回退策展清单，并在表描述里标注"未经实测校验"。
    - 口径词典的映射列同样按实测 schema 校验：指向不存在的列就改名兜底或清空。
    """
    tables: List[Dict[str, Any]] = []
    fields: List[Dict[str, Any]] = []
    sources = queryable_table_sources()
    schemas = collect_real_schemas(data_root)

    for table, cols in queryable_tables().items():
        tables.append({
            "table_name": table,
            "table_alias": VIRTUAL_TABLE_ALIASES.get(table, table),
            "description": VIRTUAL_TABLE_DESC.get(table, ""),
            "business_domain": VIRTUAL_TABLE_DOMAIN.get(table, "行情"),
            "queryable": True,
            "source": sources.get(table),
        })
        for field in cols:
            meta = _field_meta(table, field)
            meta["table_name"] = table
            meta["queryable"] = True
            fields.append(meta)

    for table, spec in SOURCE_TABLE_SPECS.items():
        real = schemas.get(table)
        # common 与 fields 在 4 张表里有重叠（如 daily_basic 的 close/pb/turnover_rate），
        # 必须保序去重，否则同一字段会被派生两次、seed 计数虚高。
        curated = list(dict.fromkeys(
            list(spec.get("common") or []) + list(spec.get("fields") or {})
        ))
        if real is not None:
            keep = [f for f in curated if f in real]
            extra = [c for c in real if c not in curated]
            dropped = [f for f in curated if f not in real]
            schema_note = f"【字段已按本地 parquet 实测校准，共 {len(real)} 列】"
        else:
            keep = list(curated)
            extra = []
            dropped = []
            schema_note = "【本地无该表数据，字段为策展清单，未经实测校验】"

        tables.append({
            "table_name": table,
            "table_alias": spec["alias"],
            "description": f"{spec['description']}{schema_note}",
            "business_domain": spec["domain"],
            "queryable": False,
            "source": None,
            "schema_verified": real is not None,
            "dropped_fields": dropped,
        })
        for field in keep:
            meta = _field_meta(table, field)
            meta["table_name"] = table
            meta["queryable"] = False
            fields.append(meta)
        for column in extra:
            meta = _auto_field_meta(table, column, real[column])
            meta["table_name"] = table
            meta["queryable"] = False
            fields.append(meta)

    dictionary, dictionary_notes = _validate_dictionary(schemas)
    templates = [dict(item) for item in QUERY_TEMPLATES]
    return {"tables": tables, "fields": fields, "dictionary": dictionary,
            "templates": templates, "dictionary_notes": dictionary_notes}


VIRTUAL_TABLE_ALIASES = {
    "stock_business": "股票行情与估值",
    "stock_factor": "股票技术因子",
    "stock_moneyflow": "股票资金流",
    "index_basic": "指数目录",
}

VIRTUAL_TABLE_DOMAIN = {
    "stock_business": "行情与估值",
    "stock_factor": "技术面",
    "stock_moneyflow": "资金面",
    "index_basic": "基础信息",
}

VIRTUAL_TABLE_DESC = {
    "stock_business": "Text2SQL 可直接查询：个股行情 + 估值 + 市值（虚拟表，"
                      "按查询日期范围从 stock_business.parquet 加载到只读查询库）。",
    "stock_factor": "Text2SQL 可直接查询：个股技术指标（MACD/RSI/KDJ 等）。",
    "stock_moneyflow": "Text2SQL 可直接查询：个股资金净流入。",
    "index_basic": "Text2SQL 可直接查询：指数目录（无 trade_date 列）。",
}


def seed_metadata(dry_run: bool = False,
                  data_root: Optional[str] = None) -> Dict[str, Any]:
    """把语义层写入 SQLite（幂等）。返回统计。

    幂等策略：
    - table_metadata / field_metadata：按主键 upsert，并**删除派生结果里已经不存在的
      字段行**（否则旧 seed 落库的幻影列会一直留在库里误导模型）；
    - business_dictionary：按 (category, standard_term) upsert（该表无业务唯一键）；
    - query_template：按主键 template_id upsert。

    data_root 指定数据根目录（测试用 fixture parquet）；默认用 DATA_DIR。
    """
    from app.models.text2sql_metadata import (
        BusinessDictionary, FieldMetadata, QueryTemplate, TableMetadata,
    )
    from app.extensions import db

    bundle = build_metadata(data_root=data_root)
    stats = {"tables": 0, "fields": 0, "dictionary": 0, "templates": 0,
             "created": {"tables": 0, "fields": 0, "dictionary": 0, "templates": 0},
             "updated": {"tables": 0, "fields": 0, "dictionary": 0, "templates": 0},
             "dry_run": bool(dry_run),
             "schema_verified_tables": [],
             "dropped_fields": [],
             "dictionary_notes": bundle.get("dictionary_notes") or []}

    if dry_run:
        stats["tables"] = len(bundle["tables"])
        stats["fields"] = len(bundle["fields"])
        stats["dictionary"] = len(bundle["dictionary"])
        stats["templates"] = len(bundle["templates"])
        return stats

    for row in bundle["tables"]:
        item = db.session.get(TableMetadata, row["table_name"])
        if item is None:
            item = TableMetadata(table_name=row["table_name"])
            db.session.add(item)
            stats["created"]["tables"] += 1
        else:
            stats["updated"]["tables"] += 1
        item.table_alias = row["table_alias"]
        item.description = row["description"]
        item.business_domain = row["business_domain"]
        item.is_active = True
        stats["tables"] += 1
        if row.get("schema_verified"):
            stats["schema_verified_tables"].append(row["table_name"])
        if row.get("dropped_fields"):
            stats["dropped_fields"].append(
                {"table": row["table_name"], "fields": row["dropped_fields"]}
            )

    for row in bundle["fields"]:
        item = db.session.get(FieldMetadata, (row["table_name"], row["field_name"]))
        if item is None:
            item = FieldMetadata(table_name=row["table_name"],
                                 field_name=row["field_name"])
            db.session.add(item)
            stats["created"]["fields"] += 1
        else:
            stats["updated"]["fields"] += 1
        item.field_alias = row["field_alias"]
        item.field_type = row["field_type"]
        item.description = row["description"]
        item.business_meaning = row["business_meaning"]
        item.synonyms = row["synonyms"]
        item.is_active = True
        stats["fields"] += 1

    for row in bundle["dictionary"]:
        item = BusinessDictionary.query.filter_by(
            category=row["category"], standard_term=row["standard_term"]).first()
        if item is None:
            item = BusinessDictionary(category=row["category"],
                                      standard_term=row["standard_term"])
            db.session.add(item)
            stats["created"]["dictionary"] += 1
        else:
            stats["updated"]["dictionary"] += 1
        item.synonyms = row.get("synonyms")
        item.description = row.get("description")
        item.mapping_field = row.get("mapping_field")
        item.mapping_table = row.get("mapping_table")
        item.is_active = True
        stats["dictionary"] += 1

    for row in bundle["templates"]:
        item = db.session.get(QueryTemplate, row["template_id"])
        if item is None:
            item = QueryTemplate(template_id=row["template_id"])
            db.session.add(item)
            stats["created"]["templates"] += 1
        else:
            stats["updated"]["templates"] += 1
        item.template_name = row["template_name"]
        item.intent_pattern = row["intent_pattern"]
        item.sql_template = row["sql_template"]
        item.parameters = row["parameters"]
        item.is_active = True
        stats["templates"] += 1

    # 清理陈旧字段：schema 演进后不再派生的列必须从库里消失，否则模型会照着幻影列写 SQL。
    # 只清 bundle 覆盖的表，用户自建表不动。
    keep_tables = {row["table_name"] for row in bundle["tables"]}
    keep_fields = {(row["table_name"], row["field_name"]) for row in bundle["fields"]}
    stale_fields = 0
    for item in FieldMetadata.query.all():
        if item.table_name in keep_tables and (item.table_name, item.field_name) not in keep_fields:
            db.session.delete(item)
            stale_fields += 1
    stats["stale_fields_removed"] = stale_fields

    db.session.commit()
    logger.info(
        "[text2sql_semantics] 语义层已写入：表 {t}（新增 {tc}/更新 {tu}）、"
        "字段 {f}（新增 {fc}/更新 {fu}）、口径 {d}（新增 {dc}/更新 {du}）、"
        "模板 {tp}（新增 {tpc}/更新 {tpu}）、清理陈旧字段 {sf}",
        t=stats["tables"], tc=stats["created"]["tables"], tu=stats["updated"]["tables"],
        f=stats["fields"], fc=stats["created"]["fields"], fu=stats["updated"]["fields"],
        d=stats["dictionary"], dc=stats["created"]["dictionary"], du=stats["updated"]["dictionary"],
        tp=stats["templates"], tpc=stats["created"]["templates"], tpu=stats["updated"]["templates"],
        sf=stale_fields,
    )
    return stats


def load_business_dictionary(category: Optional[str] = None) -> List[Dict[str, Any]]:
    """读取口径词典（供 Text2SQL / AI 工作台 / API 复用）。

    每条附带 reference_only：映射表不在执行器可查询表集合内 → True（仅口径参考，
    不可出现在 FROM）。**读时派生**而非落库：可查询表集合会随执行器演进，
    落库的标记必然漂移。
    """
    from app.models.text2sql_metadata import BusinessDictionary

    query = BusinessDictionary.query.filter_by(is_active=True)
    if category:
        query = query.filter_by(category=category)
    queryable = set(queryable_tables())

    items: List[Dict[str, Any]] = []
    for item in query.all():
        row = item.to_dict()
        row["term"] = row.get("standard_term") or ""
        row["table"] = row.get("mapping_table") or ""
        row["field"] = row.get("mapping_field") or ""
        row["reference_only"] = bool(row["table"]) and row["table"] not in queryable
        items.append(row)
    return items


def load_queryable_table_hints() -> List[Dict[str, Any]]:
    """给 LLM 的可查询表提示（只含真正能查的表，避免生成必然失败的 SQL）。

    字段优先取已 seed 的语义层；库里没有该表字段时回退到 TABLE_COLUMNS 派生，
    绝不返回"只有表名没有字段"的残缺提示（那比不注入更糟）。
    """
    from app.extensions import db
    from app.models.text2sql_metadata import FieldMetadata, TableMetadata

    hints = []
    for table, cols in queryable_tables().items():
        meta = None
        rows = []
        try:
            meta = db.session.get(TableMetadata, table)
            rows = FieldMetadata.query.filter_by(table_name=table).all()
        except Exception:  # noqa: BLE001 - 无应用上下文/表缺失时退回代码派生
            meta, rows = None, []
        if rows:
            fields = [
                {"name": f.field_name, "alias": f.field_alias or f.field_name,
                 "type": f.field_type or "TEXT"}
                for f in rows
            ]
        else:
            fields = [
                {"name": col,
                 "alias": (COMMON_FIELDS.get(col) or {}).get("alias", col),
                 "type": (COMMON_FIELDS.get(col) or {}).get("type", "TEXT")}
                for col in sorted(cols)
            ]
        hints.append({
            "table_name": table,
            "table_alias": (meta.table_alias if meta else None)
            or VIRTUAL_TABLE_ALIASES.get(table, table),
            "description": (meta.description if meta else None)
            or VIRTUAL_TABLE_DESC.get(table, ""),
            "fields": fields,
        })
    return hints


def load_dictionary_for_prompt() -> List[Dict[str, Any]]:
    """提示词用口径词典：库里优先，库空（或无应用上下文）则用代码内置。

    两条来源统一成同一套键（term/table/field/reference_only），渲染器才不必
    为两种来源写两套。
    """
    try:
        items = load_business_dictionary()
    except Exception:  # noqa: BLE001 - 无应用上下文/表缺失时退回代码内置词典
        items = []
    if items:
        return items

    queryable = set(queryable_tables())
    fallback: List[Dict[str, Any]] = []
    for item in BUSINESS_DICTIONARY:
        table = item.get("mapping_table") or ""
        field = item.get("mapping_field") or ""
        fallback.append({
            "term": item["standard_term"],
            "standard_term": item["standard_term"],
            "category": item["category"],
            "description": item.get("description") or "",
            "table": table,
            "field": field,
            "mapping_table": table,
            "mapping_field": field,
            "reference_only": bool(table) and table not in queryable,
        })
    return fallback


def format_dictionary_lines(items: List[Dict[str, Any]]) -> str:
    """口径词典 → 提示词行。

    ai/prompts.py 与 llm_service.py 共用同一份渲染，避免两处各写一套后漂移。
    """
    if not items:
        return ""
    lines: List[str] = []
    for item in items:
        table = item.get("table") or item.get("mapping_table") or ""
        field = item.get("field") or item.get("mapping_field") or ""
        term = item.get("term") or item.get("standard_term") or ""
        mapping = f" → {table}.{field}" if (table or field) else ""
        ref = "（仅口径参考，不可出现在 FROM）" if item.get("reference_only") else ""
        lines.append(f"- {term}{mapping}{ref}：{item.get('description') or ''}")
    return "\n".join(lines)


def build_prompt_context() -> Dict[str, Any]:
    """给 LLM 拼提示词用：可查询表结构 + 口径词典。"""
    hints = load_queryable_table_hints()
    tables_info: Dict[str, Dict[str, Dict[str, str]]] = {}
    for hint in hints:
        tables_info[hint["table_name"]] = {
            field["name"]: {"description": field["alias"], "type": field["type"]}
            for field in hint["fields"]
        }
    return {
        "tables_info": tables_info,
        "business_dictionary": load_dictionary_for_prompt(),
    }
