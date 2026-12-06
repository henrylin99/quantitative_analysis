"""统一数据健康度出口：as-of / 覆盖率 / 最新任务状态 / 降级原因。

为什么需要：巡检逻辑此前散在 wide_table_status、data_governance_service、
init_orchestrator 以及各页面自己的判断里，口径不统一 —— 用户看到"空数据"
时分不清是"没下载"、"下载失败"、"任务还在跑"还是"当天本来就没数据"。

本模块把这些口径收敛成一个出口，前端所有页面共用同一条数据状态条；
已有能力（宽表状态、存储治理、任务状态）复用而不重复实现。

状态口径（按数据集语义分别判定，避免"永久滞后"的假告警）：
- trade_date 语义（日线/资金流/指数…）：as-of 与最近交易日比；
- report_period 语义（财务三表）：as-of 是**报告期**，与"最近已过披露截止日的
  报告期"比，不与交易日比（否则财务表永远显示滞后 2 个月）；
- missing：没有任何带数据的分区 → 提示"未下载"；
- stale：落后于对应基准 → 提示滞后幅度；
- ok：已到基准。

已下线的数据集（如 cyq_perf 筹码分布，随同步链摘除）不列入清单——
列进去只会产生永远消不掉的 missing，误导用户去下载已下线的数据。
"""

from __future__ import annotations

import os
import re
from datetime import date, datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

from loguru import logger

#: 数据集清单：key / 展示名 / 相对路径（相对 data/）/ 语义 / 日期来源
DATASET_SPECS: List[Dict[str, Any]] = [
    {"key": "daily_history", "label": "日线行情", "rel": "daily_history/daily",
     "semantics": "trade_date", "date_source": "partition"},
    {"key": "daily_basic", "label": "每日指标", "rel": "daily_basic/daily",
     "semantics": "trade_date", "date_source": "partition"},
    {"key": "moneyflow", "label": "资金流", "rel": "moneyflow/daily",
     "semantics": "trade_date", "date_source": "partition"},
    {"key": "adj_factor", "label": "复权因子", "rel": "adj_factor/daily",
     "semantics": "trade_date", "date_source": "partition"},
    {"key": "income_statement", "label": "利润表", "rel": "income_statement",
     "semantics": "report_period", "date_source": "partition"},
    {"key": "balance_sheet", "label": "资产负债表", "rel": "balance_sheet",
     "semantics": "report_period", "date_source": "partition"},
    {"key": "cash_flow", "label": "现金流量表", "rel": "cash_flow",
     "semantics": "report_period", "date_source": "partition"},
    # 指数按 ts_code 分区，日期在文件内的 trade_date 列
    {"key": "index_daily", "label": "指数日线", "rel": "index_daily/stock",
     "semantics": "trade_date", "date_source": "column"},
    {"key": "factor_values", "label": "因子值", "rel": "ml_factor_state/factor_values",
     "semantics": "trade_date", "date_source": "partition"},
    {"key": "minute_5min", "label": "5 分钟线", "rel": "minute_sync/5min",
     "semantics": "trade_date", "date_source": "partition"},
    {"key": "event_archive", "label": "事件归档", "rel": "event_archive",
     "semantics": "trade_date", "date_source": "partition"},
]

#: 单文件数据集（无分区）
FILE_DATASET_SPECS: List[Dict[str, Any]] = [
    {"key": "stock_basic", "label": "股票基础信息", "rel": "stock_basic.parquet"},
    {"key": "wide_table", "label": "大宽表", "rel": "stock_business.parquet"},
]

_DATE_PATTERNS = (
    re.compile(r"year=(\d{4})/month=(\d{2})/day=(\d{2})"),
    re.compile(r"(?:trade_date|date|day)=(\d{8})"),
    re.compile(r"/(\d{8})/"),
)


def _resolve_data_dir(data_dir: Optional[str] = None) -> Path:
    if data_dir:
        return Path(data_dir)
    env = os.getenv("DATA_DIR")
    if env:
        return Path(env)
    return Path(__file__).resolve().parents[2] / "data"


def _extract_date(path: Path) -> Optional[str]:
    """从分区路径提取 YYYYMMDD（兼容 hive 三级分区与 trade_date=/date= 扁平分区）。"""
    text = str(path)
    match = _DATE_PATTERNS[0].search(text)
    if match:
        return "".join(match.groups())
    for pattern in _DATE_PATTERNS[1:]:
        match = pattern.search(text)
        if match:
            return match.group(1)
    return None


def _scan_partitions(root: Path) -> List[str]:
    """扫描目录下所有含 data.parquet 的分区日期（去重排序）。"""
    if not root.exists():
        return []
    dates = set()
    for parquet in root.rglob("data.parquet"):
        date = _extract_date(parquet.parent)
        if date:
            dates.add(date)
    return sorted(dates)


def _scan_column_dates(root: Path, column: str = "trade_date",
                       max_files: int = 5) -> List[str]:
    """按文件内日期列取最新日期（指数等按 ts_code 分区的数据集用）。"""
    if not root.exists():
        return []
    try:
        import pandas as pd
    except Exception:  # noqa: BLE001 - pandas 缺失时退化为空
        return []
    files = sorted(root.rglob("data.parquet"), key=lambda p: p.stat().st_mtime, reverse=True)
    dates = set()
    for parquet in files[:max_files]:
        try:
            df = pd.read_parquet(parquet, columns=[column])
        except Exception as exc:  # noqa: BLE001 - 坏文件跳过，不影响整体
            logger.warning(f"[data_health] 读取 {parquet} 失败: {exc}")
            continue
        if df.empty:
            continue
        values = pd.to_datetime(df[column], errors="coerce").dropna()
        if not values.empty:
            dates.add(values.max().strftime("%Y%m%d"))
    return sorted(dates)


def _latest_trade_date(data_root: Path, today: Optional[date] = None) -> Optional[str]:
    """最近一个已开市交易日（YYYYMMDD）。读不到日历时退回今天。"""
    calendar = data_root / "stock_trade_calendar.parquet"
    if calendar.exists():
        try:
            import pandas as pd

            df = pd.read_parquet(calendar, columns=["cal_date", "is_open"])
            if not df.empty:
                today_text = (today or date.today()).strftime("%Y%m%d")
                opened = df[(df["is_open"] == 1) & (df["cal_date"] <= today_text)]
                if not opened.empty:
                    return str(opened["cal_date"].max())
        except Exception as exc:  # noqa: BLE001 - 日历异常不得影响健康度输出
            logger.warning(f"[data_health] 读取交易日历失败: {exc}")
    return (today or date.today()).strftime("%Y%m%d")


def _expected_report_period(today: Optional[date] = None) -> Optional[str]:
    """最近一个已过披露截止日的报告期（财务三表基准口径）。"""
    try:
        from app.utils.financial_fuyao import expected_latest_period

        return expected_latest_period(today)
    except Exception as exc:  # noqa: BLE001 - 口径推导失败不得影响健康度输出
        logger.warning(f"[data_health] 推导最新报告期失败: {exc}")
        return None


def _to_display(date_text: Optional[str]) -> Optional[str]:
    if not date_text or len(date_text) != 8:
        return date_text
    return f"{date_text[:4]}-{date_text[4:6]}-{date_text[6:]}"


def _dataset_entry(spec: Dict[str, Any], data_root: Path,
                   latest_trade_date: Optional[str],
                   expected_period: Optional[str]) -> Dict[str, Any]:
    root = data_root / spec["rel"]
    if spec.get("date_source") == "column":
        dates = _scan_column_dates(root)
    else:
        dates = _scan_partitions(root)
    as_of = dates[-1] if dates else None
    entry: Dict[str, Any] = {
        "key": spec["key"],
        "label": spec["label"],
        "path": spec["rel"],
        "semantics": spec.get("semantics", "trade_date"),
        "as_of": _to_display(as_of),
        "partitions": len(dates),
        "first_partition": _to_display(dates[0]) if dates else None,
        "status": "missing",
        "stale_days": None,
        "note": "无数据分区（未下载或下载未落盘）",
    }
    if not dates:
        return entry

    if spec.get("semantics") == "report_period":
        # 报告期口径：与"最近已过披露截止日的报告期"比，不与交易日比
        if expected_period and as_of:
            if as_of >= expected_period:
                entry["status"] = "ok"
                entry["note"] = f"已到最新报告期（{_to_display(expected_period)}）"
            else:
                entry["status"] = "stale"
                try:
                    gap = (datetime.strptime(expected_period, "%Y%m%d")
                           - datetime.strptime(as_of, "%Y%m%d")).days
                except ValueError:
                    gap = None
                entry["stale_days"] = gap
                entry["note"] = (f"最新报告期 {_to_display(as_of)}，"
                                 f"应已到 {_to_display(expected_period)}")
        elif expected_period is None:
            # 基准推导失败 ≠ 健康：标 stale 让它进关注列表，而不是报 ok
            entry["status"] = "stale"
            entry["note"] = (f"共 {len(dates)} 个报告期分区，最新 {_to_display(as_of)}；"
                             "无法推导应到的最新报告期，未能判定新旧")
        else:
            entry["status"] = "ok"
            entry["note"] = f"共 {len(dates)} 个报告期分区"
        return entry

    if latest_trade_date and as_of:
        try:
            delta = (datetime.strptime(latest_trade_date, "%Y%m%d")
                     - datetime.strptime(as_of, "%Y%m%d")).days
        except ValueError:
            delta = None
        entry["stale_days"] = delta
        if delta is not None and delta > 1:
            entry["status"] = "stale"
            entry["note"] = f"数据滞后 {delta} 天（最近交易日 {_to_display(latest_trade_date)}）"
        else:
            entry["status"] = "ok"
            entry["note"] = f"已到最近交易日（{_to_display(latest_trade_date)}）"
    else:
        entry["status"] = "ok"
        entry["note"] = f"共 {len(dates)} 个分区"
    return entry


def _file_entry(spec: Dict[str, Any], data_root: Path) -> Dict[str, Any]:
    path = data_root / spec["rel"]
    exists = path.exists() and path.stat().st_size > 0
    entry: Dict[str, Any] = {
        "key": spec["key"],
        "label": spec["label"],
        "path": spec["rel"],
        "semantics": "file",
        "as_of": None,
        "partitions": 0,
        "first_partition": None,
        "status": "missing" if not exists else "ok",
        "stale_days": None,
        "note": "文件不存在或为空" if not exists else "已就绪",
    }
    if exists:
        mtime = datetime.fromtimestamp(path.stat().st_mtime)
        entry["as_of"] = mtime.strftime("%Y-%m-%d")
        entry["note"] = f"文件已就绪（更新于 {mtime.strftime('%Y-%m-%d %H:%M')}）"
    return entry


def _job_statuses() -> List[Dict[str, Any]]:
    """最近的数据任务状态（每个作业类型取最新一条）。"""
    try:
        from app.services.data_jobs.parquet_state_store import ParquetDataJobStateStore

        runs = ParquetDataJobStateStore().list_runs(limit=100)
    except Exception as exc:  # noqa: BLE001 - 任务状态不可用不得影响健康度输出
        logger.warning(f"[data_health] 读取数据任务状态失败: {exc}")
        return []

    latest: Dict[str, Any] = {}
    for run in runs:
        payload = run.to_dict() if hasattr(run, "to_dict") else dict(run)
        job_type = payload.get("job_type") or "unknown"
        current = latest.get(job_type)
        if current is None or str(payload.get("updated_at") or "") > str(current.get("updated_at") or ""):
            latest[job_type] = payload
    return [
        {
            "job_type": key,
            "status": value.get("status"),
            "progress": value.get("progress"),
            "updated_at": value.get("updated_at"),
            "error": value.get("error_message"),
        }
        for key, value in sorted(latest.items())
    ]


def get_data_health(data_dir: Optional[str] = None) -> Dict[str, Any]:
    """汇总数据健康度。返回结构稳定，前端可直接渲染状态条。"""
    data_root = _resolve_data_dir(data_dir)
    today = date.today()
    latest_trade_date = _latest_trade_date(data_root, today)
    expected_period = _expected_report_period(today)

    datasets = [_dataset_entry(spec, data_root, latest_trade_date, expected_period)
                for spec in DATASET_SPECS]
    datasets += [_file_entry(spec, data_root) for spec in FILE_DATASET_SPECS]

    wide_table: Dict[str, Any] = {}
    try:
        from app.services.wide_table_status import get_wide_table_status

        wide_table = get_wide_table_status(str(data_root))
    except Exception as exc:  # noqa: BLE001
        logger.warning(f"[data_health] 读取宽表状态失败: {exc}")

    summary = {
        "total": len(datasets),
        "ok": sum(1 for item in datasets if item["status"] == "ok"),
        "stale": sum(1 for item in datasets if item["status"] == "stale"),
        "missing": sum(1 for item in datasets if item["status"] == "missing"),
    }

    return {
        "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "data_dir": str(data_root),
        "latest_trade_date": _to_display(latest_trade_date),
        "expected_report_period": _to_display(expected_period),
        "datasets": datasets,
        "summary": summary,
        "wide_table": {
            "exists": wide_table.get("exists"),
            "as_of": wide_table.get("wide_table_date"),
            "should_update": wide_table.get("should_update"),
            "reason": wide_table.get("reason"),
            "source_dates": wide_table.get("source_dates", {}),
        },
        "jobs": _job_statuses(),
    }


def get_health_status_bar(data_dir: Optional[str] = None) -> Dict[str, Any]:
    """前端状态条用的精简视图：一句话状态 + 最需要关注的项。"""
    health = get_data_health(data_dir)
    summary = health["summary"]
    if summary["missing"] == summary["total"]:
        state, text = "missing", "全部数据集均无数据，请先到数据管理页初始化"
    elif summary["missing"]:
        state = "partial"
        text = f"{summary['missing']} 个数据集缺失，{summary['stale']} 个滞后"
    elif summary["stale"]:
        state = "stale"
        text = f"{summary['stale']} 个数据集滞后或未能判定新旧"
    else:
        state = "ok"
        text = f"全部 {summary['total']} 个数据集已就绪"

    attention = [
        item for item in health["datasets"]
        if item["status"] in ("missing", "stale")
    ][:5]
    return {
        "state": state,
        "text": text,
        "latest_trade_date": health["latest_trade_date"],
        "summary": summary,
        "attention": attention,
    }
