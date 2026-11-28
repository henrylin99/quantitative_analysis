"""Parquet-backed state repositories for ml-factor business objects.

This module provides a lightweight filesystem-backed persistence layer for the
stateful parts of the ml-factor feature set:

- factor definitions
- factor values
- model definitions
- model predictions
- portfolio positions
- backtest runs

The implementation intentionally keeps the API simple and pandas-friendly so it
can be used as a drop-in replacement for ORM-backed storage during the
migration.
"""

from __future__ import annotations

import json
import os
import shutil
from datetime import datetime
from app.utils.parquet_writer import parquet_file_lock
from app.utils.time_utils import now_local_iso
from pathlib import Path
from typing import Any, Callable, Dict, Iterable, List, Optional, Sequence

import pandas as pd
import pyarrow.parquet as pq
from loguru import logger



class StateStoreError(RuntimeError):
    """状态存储读写失败（文件损坏/IO错误）。"""


def _now_iso() -> str:
    return now_local_iso()


def _as_iso(value: Any) -> Optional[str]:
    if value is None or value == "":
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, datetime):
        return value.isoformat()
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def _to_python_scalar(value: Any) -> Any:
    if pd.isna(value):
        return None
    if isinstance(value, (pd.Timestamp, datetime)):
        return value.isoformat()
    if hasattr(value, "item"):
        try:
            return value.item()
        except Exception:
            pass
    return value


def _normalize_json(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (dict, list)):
        return value
    if isinstance(value, str):
        try:
            return json.loads(value)
        except Exception:
            return value
    return value


def _json_dict(value: Any) -> Dict[str, Any]:
    """summary_json 等字段的历史脏数据可能是标量（NaN/浮点），统一收口为 dict。"""
    normalized = _normalize_json(value)
    return normalized if isinstance(normalized, dict) else {}


class ParquetStateStore:
    """Filesystem-backed store for Parquet state tables."""

    def __init__(self, base_dir: Optional[str] = None):
        if base_dir is None:
            base_dir = os.getenv(
                "DATA_DIR",
                os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(__file__))), "data"),
            )
            base_dir = os.path.join(base_dir, "ml_factor_state")
        self.base_dir = Path(base_dir)
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def path_for(self, name: str) -> Path:
        return self.base_dir / f"{name}.parquet"

    def read_frame(self, name: str) -> pd.DataFrame:
        path = self.path_for(name)
        if not path.is_file():
            return pd.DataFrame()
        try:
            df = pd.read_parquet(path)
            return df
        except Exception as exc:
            # 读损坏时必须抛错：若返回空表，随后的 read-modify-write 会把
            # 已有数据全部静默清空（比读失败严重得多）
            raise StateStoreError(f"读取 Parquet 状态表失败 {path}: {exc}") from exc

    def write_frame(self, name: str, df: pd.DataFrame) -> None:
        """原子写入：先写临时文件再 rename，读方要么看到旧表要么看到新表，
        不会观察到写了一半的 parquet。"""
        path = self.path_for(name)
        path.parent.mkdir(parents=True, exist_ok=True)
        frame = df.copy()
        if not frame.empty:
            frame = frame.reset_index(drop=True)
        tmp_path = path.with_name(f"{path.name}.tmp.{os.getpid()}")
        try:
            frame.to_parquet(tmp_path, index=False)
            os.replace(tmp_path, path)
        finally:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    def locked(self, name: str):
        """以独占文件锁包裹一段 read-modify-write，跨进程互斥。

        web 进程与 Celery worker 会并发更新同一状态表；
        flock 保证同一时刻只有一个进程在做读-改-写。
        注意：不要在 locked 内嵌套调用另一个 locked（同进程会重入死锁）。
        """
        path = self.path_for(name)
        return parquet_file_lock(path.with_suffix(f"{path.suffix}.lock"))

    # ------------------------------------------------------------------
    # Hive 风格分区表支持：{base_dir}/{name}/{key}={value}/data.parquet
    # 适用于按交易日增长的大表（如 factor_values），读写只触碰涉及的分区
    # ------------------------------------------------------------------

    def _partition_path(self, name: str, partition_key: str,
                        partition_value: str) -> Path:
        return self.base_dir / name / f"{partition_key}={partition_value}" / "data.parquet"

    def list_partitions(self, name: str, partition_key: str = "trade_date") -> List[str]:
        """列出分区值（按名称排序）。表不存在时返回空列表。"""
        base = self.base_dir / name
        if not base.is_dir():
            return []
        prefix = f"{partition_key}="
        return sorted(
            d.name[len(prefix):]
            for d in base.iterdir()
            if d.is_dir() and d.name.startswith(prefix) and (d / "data.parquet").is_file()
        )

    def read_partition(self, name: str, partition_key: str,
                       partition_value: str, filters: Optional[list] = None) -> pd.DataFrame:
        """读取单个分区；分区不存在返回空表，读损坏抛 StateStoreError。

        filters: pyarrow 数据集谓词（如 [("factor_id", "in", [...])]），
        在扫描层下推，避免整读分区后再过滤。
        """
        path = self._partition_path(name, partition_key, partition_value)
        if not path.is_file():
            return pd.DataFrame()
        try:
            return pd.read_parquet(path, filters=filters)
        except Exception as exc:
            raise StateStoreError(f"读取 Parquet 分区失败 {path}: {exc}") from exc

    def write_partition(self, name: str, partition_key: str,
                        partition_value: str, df: pd.DataFrame) -> None:
        """原子写入单个分区：先写临时文件再 rename。"""
        path = self._partition_path(name, partition_key, partition_value)
        path.parent.mkdir(parents=True, exist_ok=True)
        frame = df.copy()
        if not frame.empty:
            frame = frame.reset_index(drop=True)
        tmp_path = path.with_name(f"{path.name}.tmp.{os.getpid()}")
        try:
            frame.to_parquet(tmp_path, index=False)
            os.replace(tmp_path, path)
        finally:
            if tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    def next_integer_id(self, name: str, column: str = "id") -> int:
        df = self.read_frame(name)
        if df.empty or column not in df.columns:
            return 1
        numeric = pd.to_numeric(df[column], errors="coerce").dropna()
        if numeric.empty:
            return 1
        return int(numeric.max()) + 1


class FactorRepository:
    TABLE_DEFINITIONS = "factor_definitions"
    TABLE_VALUES = "factor_values"
    TABLE_STAGING = "factor_values_staging"

    def __init__(self, store: ParquetStateStore):
        self.store = store
        self._frag_seq = 0

    def upsert_definition(self, record: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_iso()
        # params 存 JSON 字符串：空 dict 直接写 parquet 会变成无字段的
        # struct 被 pyarrow 拒绝（"Cannot write struct type 'params' with
        # no child field"），与 ModelRepository 的 factor_list 同一处理
        raw_params = record.get("params")
        record = {
            **record,
            "params": json.dumps(raw_params, ensure_ascii=False)
                      if isinstance(raw_params, (dict, list)) else raw_params,
            "is_active": bool(record.get("is_active", True)),
            "created_at": _as_iso(record.get("created_at")) or now,
            "updated_at": now,
        }
        with self.store.locked(self.TABLE_DEFINITIONS):
            df = self.store.read_frame(self.TABLE_DEFINITIONS)
            if df.empty:
                df = pd.DataFrame([record])
            else:
                if "factor_id" not in df.columns:
                    df = pd.DataFrame(columns=list(record.keys()))
                df = df[df["factor_id"] != record["factor_id"]]
                df = pd.concat([df, pd.DataFrame([record])], ignore_index=True)
            self.store.write_frame(self.TABLE_DEFINITIONS, df)
        return record

    def list_definitions(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_DEFINITIONS)
        if df.empty:
            return []
        if not include_inactive and "is_active" in df.columns:
            df = df[df["is_active"].fillna(True).astype(bool)]
        if "factor_id" in df.columns:
            df = df.sort_values(["factor_id"]).reset_index(drop=True)
        return [_record_to_dict(row, json_columns={"params"}) for _, row in df.iterrows()]

    def get_definition(self, factor_id: str) -> Optional[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_DEFINITIONS)
        if df.empty or "factor_id" not in df.columns:
            return None
        match = df[df["factor_id"] == factor_id]
        if match.empty:
            return None
        return _record_to_dict(match.iloc[-1], json_columns={"params"})

    def deactivate_definition(self, factor_id: str) -> bool:
        with self.store.locked(self.TABLE_DEFINITIONS):
            df = self.store.read_frame(self.TABLE_DEFINITIONS)
            if df.empty or "factor_id" not in df.columns:
                return False
            mask = df["factor_id"] == factor_id
            if not mask.any():
                return False
            df.loc[mask, "is_active"] = False
            df.loc[mask, "updated_at"] = _now_iso()
            self.store.write_frame(self.TABLE_DEFINITIONS, df)
        return True

    def save_values(self, frame: pd.DataFrame,
                    replace_factor_ids: Optional[Sequence[str]] = None) -> int:
        """写入因子值（按交易日分区，读-改-写去重）。

        replace_factor_ids 非空时启用「同因子整体替换」合并：分区内这些
        factor_id 的旧值整组让位给本次入参，用哈希去重代替全分区排序去重。
        调用方必须保证入参覆盖了这些因子在每个涉及日期的全部标的
        （全市场口径）——factor_compute 的批量回填在 ts_codes 为空时才启用，
        部分股票清单的增量写入绝不能走替换路径（会删掉未入参股票的旧值）。
        """
        if frame is None or frame.empty:
            return 0
        required = {"ts_code", "trade_date", "factor_id", "factor_value"}
        missing = required - set(frame.columns)
        if missing:
            raise ValueError(f"factor values missing columns: {sorted(missing)}")

        self._migrate_legacy_values()

        df = frame.copy()
        # trade_date 归一化到天：它同时是分区键和业务键的一部分
        df["trade_date"] = pd.to_datetime(df["trade_date"], errors="coerce", format="mixed")
        total = len(df)
        df = df.dropna(subset=["trade_date"])
        if len(df) < total:
            logger.warning(f"因子值有 {total - len(df)} 行 trade_date 无效，写入时丢弃")
        if df.empty:
            return 0
        # 数值列统一 float32：因子值精度足够，库体积与读取内存约省一半
        for column in ("factor_value", "z_score", "percentile_rank"):
            if column in df.columns:
                df[column] = pd.to_numeric(df[column], errors="coerce").astype("float32")

        # 按交易日分区写入：trade_date 是业务键的一部分，同一记录只会
        # 落入一个分区，跨分区不会产生重复；每次只读-改-写涉及的分区，
        # 而不是整表重写
        written = 0
        replace_ids = (
            set(replace_factor_ids) if replace_factor_ids is not None else None
        )
        for date_value, partition_frame in df.groupby(df["trade_date"].dt.normalize()):
            partition_key = pd.Timestamp(date_value).strftime("%Y-%m-%d")
            with self.store.locked(self.TABLE_VALUES):
                existing = self.store.read_partition(
                    self.TABLE_VALUES, "trade_date", partition_key
                )
                if existing.empty:
                    combined = partition_frame
                elif replace_ids:
                    # 整体替换路径：被替换因子的旧值让位给入参。但替换
                    # 语义要求入参覆盖该因子当日全部标的（见 docstring）；
                    # 部分股票零产出（缺财务数据/次新股/除零清洗）时整组
                    # 让位会删掉未入参股票的旧值又没有新值补上（#25：
                    # 连续区间回填丢重叠日的内置/自定义因子行）。守恒校验：
                    # 该因子入参行数 < 旧值行数时退回逐键合并去重，保留
                    # 未覆盖的旧行
                    full_replace_ids = self._full_replace_ids(
                        existing, partition_frame, replace_ids
                    )
                    if full_replace_ids:
                        keep = ~existing["factor_id"].isin(full_replace_ids)
                        combined = pd.concat(
                            [existing[keep], partition_frame], ignore_index=True
                        )
                        # 让位集合收窄后，被让位因子的重叠行仍需防重复
                        key_cols = [c for c in ("ts_code", "trade_date", "factor_id")
                                    if c in combined.columns]
                        if key_cols:
                            combined = combined.drop_duplicates(
                                subset=key_cols, keep="last"
                            )
                    else:
                        combined = pd.concat(
                            [existing, partition_frame], ignore_index=True
                        )
                        combined = self._dedupe_values(combined)
                else:
                    combined = pd.concat([existing, partition_frame], ignore_index=True)
                if not replace_ids:
                    combined = self._dedupe_values(combined)
                else:
                    # 入参自身兜底去重（哈希，免排序）：正常批量回填中每个
                    # factor_id 只计算一次，这里只是防御同缓冲组重复行
                    key_cols = [c for c in ("ts_code", "trade_date", "factor_id")
                                if c in combined.columns]
                    if key_cols:
                        combined = combined.drop_duplicates(
                            subset=key_cols, keep="last"
                        )
                self.store.write_partition(
                    self.TABLE_VALUES, "trade_date", partition_key, combined
                )
            written += len(partition_frame)
        return written

    # ------------------------------------------------------------------
    # 批量回填的 staging 落库路径
    # ------------------------------------------------------------------

    def _staging_root(self) -> Path:
        return self.store.base_dir / self.TABLE_STAGING

    def stage_values(self, frame: pd.DataFrame) -> int:
        """把因子值写入 staging 片段（不触碰线上分区）。

        批量回填专用：一次全区间回填会缓冲上百个因子、覆盖全部分区，
        若每次 flush 都走 save_values 的分区读-改-写，几百个百万行级
        分区要被反复整读整写（数十次 × 每次分钟级，且被作业超时杀死）。
        这里 flush 只把缓冲行写成 staging 片段文件（trade_date=.../
        frag_<pid>_<seq>.parquet，文件名含 pid 与零填充序号，单写进程
        天然无竞争、字典序即写入序），作业成功结束时由
        commit_staged_values 把每个分区一次性合并落盘——线上分区从
        「每缓冲组一遍读改写」降为「全程一遍」。

        列规范化与 save_values 同口径（trade_date 归一化、数值列
        float32），片段与最终分区之间不引入 dtype 漂移。约束：同一
        时间只允许一个回填作业在 staging（factor_compute 作业天然串行；
        并发回填会互相覆盖对方的 staging 目录）。
        """
        if frame is None or frame.empty:
            return 0
        required = {"ts_code", "trade_date", "factor_id", "factor_value"}
        missing = required - set(frame.columns)
        if missing:
            raise ValueError(f"factor values missing columns: {sorted(missing)}")

        df = frame.copy()
        df["trade_date"] = pd.to_datetime(df["trade_date"], errors="coerce", format="mixed")
        df = df.dropna(subset=["trade_date"])
        if df.empty:
            return 0
        for column in ("factor_value", "z_score", "percentile_rank"):
            if column in df.columns:
                df[column] = pd.to_numeric(df[column], errors="coerce").astype("float32")
        for column in ("ts_code", "factor_id"):
            if column in df.columns:
                df[column] = df[column].astype(str)

        written = 0
        self._frag_seq += 1
        seq = self._frag_seq
        for date_value, partition_frame in df.groupby(df["trade_date"].dt.normalize()):
            partition_key = pd.Timestamp(date_value).strftime("%Y-%m-%d")
            frag_dir = self._staging_root() / f"trade_date={partition_key}"
            frag_dir.mkdir(parents=True, exist_ok=True)
            frag_path = frag_dir / f"frag_{os.getpid()}_{seq:06d}.parquet"
            tmp_path = frag_path.with_name(f"{frag_path.name}.tmp.{os.getpid()}")
            try:
                partition_frame.to_parquet(tmp_path, index=False)
                os.replace(tmp_path, frag_path)
            finally:
                if tmp_path.exists():
                    tmp_path.unlink(missing_ok=True)
            written += len(partition_frame)
        return written

    @staticmethod
    def _full_replace_ids(existing: pd.DataFrame, incoming: pd.DataFrame,
                           replace_ids: set) -> set:
        """行数守恒校验：筛出可以安全整组让位的因子（#25）。

        替换语义的前提是入参覆盖该因子当日全部标的。逐因子比对入参与
        旧值的 (ts_code 去重) 数：入参 ≥ 旧值 → 整组让位安全（覆盖
        完整或旧值为空）；入参 < 旧值 → 部分股票零产出，该因子退回
        逐键合并去重，避免删掉未入参股票的旧值。用 nunique 防御同一
        缓冲组内的重复行。
        """
        incoming_counts = incoming.groupby("factor_id")["ts_code"].nunique()
        existing_counts = existing.groupby("factor_id")["ts_code"].nunique()
        full = set()
        for fid in replace_ids & set(existing_counts.index):
            if incoming_counts.get(fid, 0) >= existing_counts[fid]:
                full.add(fid)
        # 入参/旧值任一侧不存在的因子不受影响：让位它们不会删掉任何
        # 未入参的旧行（旧值不存在）或无可让位（入参不存在）
        return full

    def commit_staged_values(self, replace_factor_ids=None) -> int:
        """把 staging 片段合并进线上分区：每个分区只做一次读改写。

        合并语义与 save_values 一致（replace_factor_ids 为被替换因子
        集合，未入参因子的旧值保留，含行数守恒校验——部分股票零产出
        时该因子退回逐键合并，#25）。任何一个分区失败都抛
        StateStoreError 中止——已提交分区保留，作业按失败整段重跑。
        """
        root = self._staging_root()
        if not root.is_dir():
            return 0
        replace_ids = (
            set(replace_factor_ids) if replace_factor_ids is not None else None
        )
        committed = 0
        try:
            partition_dirs = sorted(
                d for d in root.iterdir()
                if d.is_dir() and d.name.startswith("trade_date=")
            )
            for part_dir in partition_dirs:
                partition_key = part_dir.name.split("=", 1)[1]
                frag_paths = sorted(part_dir.glob("frag_*.parquet"))
                if not frag_paths:
                    shutil.rmtree(part_dir, ignore_errors=True)
                    continue
                staged = pd.concat(
                    [pd.read_parquet(p) for p in frag_paths], ignore_index=True
                )
                with self.store.locked(self.TABLE_VALUES):
                    # 不做「旧分区因子全部让位则跳过整读」的捷径：守恒
                    # 校验需要逐因子比对新旧标的数，跳过整读会在部分
                    # 股票零产出时把旧分区未入参的行静默清掉（#25）
                    existing = self.store.read_partition(
                        self.TABLE_VALUES, "trade_date", partition_key
                    )
                    if existing.empty:
                        combined = staged
                    elif replace_ids:
                        # 整体替换路径：与 save_values 同口径，含行数守恒
                        # 校验（部分股票零产出时退回逐键合并，#25）
                        full_replace_ids = self._full_replace_ids(
                            existing, staged, replace_ids
                        )
                        if full_replace_ids:
                            keep = ~existing["factor_id"].isin(full_replace_ids)
                            combined = pd.concat(
                                [existing[keep], staged], ignore_index=True
                            )
                        else:
                            combined = pd.concat(
                                [existing, staged], ignore_index=True
                            )
                            combined = self._dedupe_values(combined)
                    else:
                        combined = pd.concat([existing, staged], ignore_index=True)
                        combined = self._dedupe_values(combined)
                    if replace_ids:
                        key_cols = [c for c in ("ts_code", "trade_date", "factor_id")
                                    if c in combined.columns]
                        if key_cols:
                            combined = combined.drop_duplicates(
                                subset=key_cols, keep="last"
                            )
                    self.store.write_partition(
                        self.TABLE_VALUES, "trade_date", partition_key, combined
                    )
                shutil.rmtree(part_dir, ignore_errors=True)
                committed += len(staged)
        finally:
            # staging 根目录空了就移除；非空（本次有失败分区）保留待重试
            try:
                root.rmdir()
            except OSError:
                pass
        return committed

    def discard_staged_values(self) -> None:
        """丢弃全部 staging 片段（清理上次失败回填的残留）。"""
        shutil.rmtree(self._staging_root(), ignore_errors=True)

    def _migrate_legacy_values(self) -> None:
        """旧单文件 factor_values.parquet 一次性迁移到按日分区。

        幂等：迁移完成后旧文件被改名为 .migrated 备份，不会重复迁移；
        迁移在文件锁内进行并二次检查，多进程并发安全。
        """
        legacy_path = self.store.path_for(self.TABLE_VALUES)
        if not legacy_path.is_file():
            return
        with self.store.locked(self.TABLE_VALUES):
            if not legacy_path.is_file():
                return  # 另一个进程已完成迁移
            legacy = self.store.read_frame(self.TABLE_VALUES)
            migrated_rows = 0
            if not legacy.empty:
                normalized = legacy.copy()
                normalized["trade_date"] = pd.to_datetime(
                    normalized["trade_date"], errors="coerce", format="mixed"
                )
                normalized = normalized.dropna(subset=["trade_date"])
                for date_value, partition_frame in normalized.groupby(
                    normalized["trade_date"].dt.normalize()
                ):
                    partition_key = pd.Timestamp(date_value).strftime("%Y-%m-%d")
                    existing = self.store.read_partition(
                        self.TABLE_VALUES, "trade_date", partition_key
                    )
                    if existing.empty:
                        combined = partition_frame
                    else:
                        combined = pd.concat([existing, partition_frame], ignore_index=True)
                    combined = self._dedupe_values(combined)
                    self.store.write_partition(
                        self.TABLE_VALUES, "trade_date", partition_key, combined
                    )
                    migrated_rows += len(partition_frame)
            backup_path = legacy_path.with_name(f"{legacy_path.name}.migrated")
            legacy_path.replace(backup_path)
            logger.info(
                f"factor_values 已迁移到按交易日分区存储"
                f"（{migrated_rows} 行），旧文件备份为 {backup_path.name}"
            )

    def get_values(
        self,
        factor_ids: Optional[Sequence[str]] = None,
        trade_date: Optional[str] = None,
        ts_codes: Optional[Sequence[str]] = None,
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> pd.DataFrame:
        self._migrate_legacy_values()

        # 分区裁剪：按日期过滤时只读取涉及的分区
        partitions = self.store.list_partitions(self.TABLE_VALUES)
        if not partitions:
            return pd.DataFrame()
        wanted = self._select_partitions(partitions, trade_date, start_date, end_date)
        # 谓词下推：factor_id/ts_code 在 parquet 扫描层过滤——日分区含全部
        # 因子×全市场（百万行级），先整读后过滤会在长区间训练/回测时 OOM
        pushdown = []
        if factor_ids is not None:
            pushdown.append(("factor_id", "in", list(dict.fromkeys(factor_ids))))
        if ts_codes is not None:
            pushdown.append(("ts_code", "in", list(dict.fromkeys(ts_codes))))
        frames = [
            self.store.read_partition(self.TABLE_VALUES, "trade_date", partition, filters=pushdown or None)
            for partition in wanted
        ]
        df = pd.concat(frames, ignore_index=True) if frames else pd.DataFrame()
        if df.empty:
            return df

        if "trade_date" in df.columns:
            # 库内 trade_date 是 YYYYMMDD 字符串、YYYY-MM-DD 字符串与
            # Timestamp 混存（历史写入口径不一），必须 format='mixed'：
            # 默认格式推断会把第二种格式静默变成 NaT 然后被 dropna 丢掉
            df["trade_date"] = pd.to_datetime(df["trade_date"], errors="coerce", format="mixed")
            df = df.dropna(subset=["trade_date"])

        start_dt = pd.to_datetime(start_date, errors="coerce") if start_date is not None else None
        end_dt = pd.to_datetime(end_date, errors="coerce") if end_date is not None else None
        trade_dt = pd.to_datetime(trade_date, errors="coerce") if trade_date is not None else None

        if factor_ids is not None:
            df = df[df["factor_id"].isin(set(factor_ids))]
        if trade_dt is not None and "trade_date" in df.columns:
            df = df[df["trade_date"].dt.normalize() == trade_dt.normalize()]
        if ts_codes is not None:
            df = df[df["ts_code"].isin(set(ts_codes))]
        if start_dt is not None and "trade_date" in df.columns:
            df = df[df["trade_date"] >= start_dt]
        if end_dt is not None and "trade_date" in df.columns:
            df = df[df["trade_date"] <= end_dt + pd.Timedelta(days=1) - pd.Timedelta(microseconds=1)]

        if df.empty:
            return df

        for column in ["trade_date", "created_at"]:
            if column in df.columns:
                converted = pd.to_datetime(df[column], errors="coerce")
                if converted.notna().any():
                    df[column] = converted
        sort_cols = [c for c in ["trade_date", "ts_code", "factor_id"] if c in df.columns]
        if sort_cols:
            df = df.sort_values(sort_cols).reset_index(drop=True)
        return df

    def _open_trade_dates(self) -> Optional[set]:
        """交易日历中的开市日（YYYY-MM-DD 集合）；日历缺失/损坏时返回 None。

        返回 None 表示无法过滤（调用方应把所有分区都当作有效处理），
        数据目录下 stock_trade_calendar.parquet 与 base_dir 同级。
        """
        path = self.store.base_dir.parent / "stock_trade_calendar.parquet"
        try:
            calendar = pd.read_parquet(path)
            if calendar.empty or not {"cal_date", "is_open"}.issubset(calendar.columns):
                return None
            open_mask = pd.to_numeric(calendar["is_open"], errors="coerce").fillna(0).astype(int) == 1
            dates = pd.to_datetime(calendar.loc[open_mask, "cal_date"], errors="coerce").dropna()
            if dates.empty:
                return None
            return set(dates.dt.strftime("%Y-%m-%d"))
        except Exception as exc:  # noqa: BLE001 - 日历读取失败不阻断核验
            logger.warning(f"读取交易日历失败，覆盖率核验不按开市日过滤: {exc}")
            return None

    def get_factor_coverage(
        self,
        factor_ids: Sequence[str],
        start_date: Optional[str] = None,
        end_date: Optional[str] = None,
    ) -> Dict[str, Dict[str, Any]]:
        """统计因子值在分区库中的覆盖情况（回测提交前的覆盖率核验）。

        返回 {factor_id: {first_date, last_date, dates, missing_dates}}。
        missing_dates 为 [start_date, end_date] 内存在分区但该因子完全无值的
        日期（分区只在有因子写入时创建，因此以「分区内无此因子」为缺口口径）；
        start_date/end_date 缺省时不计算缺口。
        非交易日的分区（杂散写入）不计入交易日数、也不算缺口；交易日历不可用时
        退化为全部分区参与统计。任一分区读取失败按无覆盖处理，不阻断核验。
        """
        wanted_ids = list(dict.fromkeys(str(f).strip() for f in factor_ids if str(f).strip()))
        coverage: Dict[str, Dict[str, Any]] = {
            fid: {"first_date": None, "last_date": None, "dates": 0, "missing_dates": []}
            for fid in wanted_ids
        }
        if not wanted_ids:
            return coverage

        open_dates = self._open_trade_dates()
        partitions = self.store.list_partitions(self.TABLE_VALUES)
        wanted = self._select_partitions(partitions, None, start_date, end_date)
        for partition in wanted:
            if open_dates is not None:
                # 分区名存在 YYYYMMDD 历史口径，统一归一后再比对日历
                normalized = pd.to_datetime(partition, errors="coerce")
                if not pd.isna(normalized) and normalized.strftime("%Y-%m-%d") not in open_dates:
                    continue
            present: set = set()
            try:
                path = self.store._partition_path(self.TABLE_VALUES, "trade_date", partition)
                # 分区含 alpha191 全套时可达百万行，全列读取太重；
                # 覆盖核验只需要因子名集合，只读 factor_id 列并直接去重
                table = pq.ParquetFile(path).read(columns=["factor_id"])
                present = {str(v) for v in table.column("factor_id").unique().to_pylist()
                           if v is not None}
            except Exception as exc:  # noqa: BLE001 - 单分区损坏不阻断整体核验
                logger.warning(f"覆盖率核验读取分区 {partition} 失败: {exc}")

            for fid in wanted_ids:
                info = coverage[fid]
                if fid in present:
                    info["dates"] += 1
                    if info["first_date"] is None or partition < info["first_date"]:
                        info["first_date"] = partition
                    if info["last_date"] is None or partition > info["last_date"]:
                        info["last_date"] = partition
                elif start_date is not None and end_date is not None:
                    info["missing_dates"].append(partition)
        return coverage

    @staticmethod
    def _select_partitions(partitions: List[str], trade_date: Optional[str],
                           start_date: Optional[str],
                           end_date: Optional[str]) -> List[str]:
        """根据查询条件裁剪分区。trade_date 精确匹配优先于区间。"""
        parsed = {p: pd.to_datetime(p, errors="coerce") for p in partitions}
        if trade_date is not None:
            trade_dt = pd.to_datetime(trade_date, errors="coerce")
            if pd.isna(trade_dt):
                return []
            return [p for p, ts in parsed.items() if ts == trade_dt]

        lo = pd.to_datetime(start_date, errors="coerce") if start_date else None
        hi = pd.to_datetime(end_date, errors="coerce") if end_date else None
        return [
            p for p, ts in parsed.items()
            if not pd.isna(ts)
            and (lo is None or ts >= lo)
            and (hi is None or ts <= hi)
        ]

    def _dedupe_values(self, df: pd.DataFrame) -> pd.DataFrame:
        if df.empty:
            return df
        key_cols = [c for c in ["ts_code", "trade_date", "factor_id"] if c in df.columns]
        if not key_cols:
            return df
        # trade_date 归一化为 Timestamp 后再去重：库内 YYYYMMDD 与
        # YYYY-MM-DD 两种字符串并存时按字符串去重会让同一天的记录都保留，
        # 读取端出现重复行
        if "trade_date" in df.columns:
            normalized = pd.to_datetime(df["trade_date"], errors="coerce", format="mixed")
            if normalized.notna().any():
                df = df.assign(trade_date=normalized.where(normalized.notna(), df["trade_date"]))
        for column in ["created_at"]:
            if column in df.columns:
                df[column] = df[column].astype(str)
        df = df.sort_values(key_cols + [c for c in ["created_at"] if c in df.columns]).reset_index(drop=True)
        return df.drop_duplicates(subset=key_cols, keep="last")


class ModelRepository:
    TABLE_DEFINITIONS = "model_definitions"
    TABLE_PREDICTIONS = "ml_predictions"

    def __init__(self, store: ParquetStateStore):
        self.store = store

    def upsert_definition(self, record: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_iso()
        record = {
            **record,
            "factor_list": json.dumps(record.get("factor_list", [])),
            "model_params": json.dumps(record.get("model_params", {})),
            "training_config": json.dumps(record.get("training_config", {})),
            "is_active": bool(record.get("is_active", True)),
            "created_at": _as_iso(record.get("created_at")) or now,
            "updated_at": now,
        }
        with self.store.locked(self.TABLE_DEFINITIONS):
            df = self.store.read_frame(self.TABLE_DEFINITIONS)
            if df.empty:
                df = pd.DataFrame([record])
            else:
                df = df[df["model_id"] != record["model_id"]]
                df = pd.concat([df, pd.DataFrame([record])], ignore_index=True)
            self.store.write_frame(self.TABLE_DEFINITIONS, df)
        return record

    def list_definitions(self, include_inactive: bool = False) -> List[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_DEFINITIONS)
        if df.empty:
            return []
        if not include_inactive and "is_active" in df.columns:
            df = df[df["is_active"].fillna(True).astype(bool)]
        df = df.sort_values(["model_id"]).reset_index(drop=True)
        return [_record_to_dict(row, json_columns={"factor_list", "model_params", "training_config"}) for _, row in df.iterrows()]

    def get_definition(self, model_id: str) -> Optional[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_DEFINITIONS)
        if df.empty or "model_id" not in df.columns:
            return None
        match = df[df["model_id"] == model_id]
        if match.empty:
            return None
        return _record_to_dict(match.iloc[-1], json_columns={"factor_list", "model_params", "training_config"})

    def delete_definition(self, model_id: str) -> bool:
        with self.store.locked(self.TABLE_DEFINITIONS):
            df = self.store.read_frame(self.TABLE_DEFINITIONS)
            if df.empty or "model_id" not in df.columns:
                return False
            mask = df["model_id"] == model_id
            if not mask.any():
                return False
            df.loc[mask, "is_active"] = False
            df.loc[mask, "updated_at"] = _now_iso()
            self.store.write_frame(self.TABLE_DEFINITIONS, df)
        with self.store.locked(self.TABLE_PREDICTIONS):
            pred_df = self.store.read_frame(self.TABLE_PREDICTIONS)
            if not pred_df.empty and "model_id" in pred_df.columns:
                pred_df = pred_df[pred_df["model_id"] != model_id]
                self.store.write_frame(self.TABLE_PREDICTIONS, pred_df)
        return True

    def save_predictions(self, frame: pd.DataFrame) -> int:
        if frame is None or frame.empty:
            return 0
        required = {"ts_code", "trade_date", "model_id"}
        missing = required - set(frame.columns)
        if missing:
            raise ValueError(f"predictions missing columns: {sorted(missing)}")

        with self.store.locked(self.TABLE_PREDICTIONS):
            df = self.store.read_frame(self.TABLE_PREDICTIONS)
            if df.empty:
                combined = frame.copy()
            else:
                combined = pd.concat([df, frame], ignore_index=True)
            combined = self._dedupe_predictions(combined)
            self.store.write_frame(self.TABLE_PREDICTIONS, combined)
        return len(frame)

    def get_predictions(
        self,
        model_id: Optional[str] = None,
        trade_date: Optional[str] = None,
        ts_codes: Optional[Sequence[str]] = None,
    ) -> pd.DataFrame:
        df = self.store.read_frame(self.TABLE_PREDICTIONS)
        if df.empty:
            return df
        if model_id is not None:
            df = df[df["model_id"] == model_id]
        if trade_date is not None:
            df = df[df["trade_date"].astype(str) == str(trade_date)]
        if ts_codes is not None:
            df = df[df["ts_code"].isin(set(ts_codes))]
        if df.empty:
            return df
        for column in ["trade_date", "created_at"]:
            if column in df.columns:
                df[column] = df[column].astype(str)
        sort_cols = [c for c in ["trade_date", "ts_code", "model_id"] if c in df.columns]
        if sort_cols:
            df = df.sort_values(sort_cols).reset_index(drop=True)
        return df

    def _dedupe_predictions(self, df: pd.DataFrame) -> pd.DataFrame:
        if df.empty:
            return df
        key_cols = [c for c in ["ts_code", "trade_date", "model_id"] if c in df.columns]
        if not key_cols:
            return df
        # 与 _dedupe_values 同理：trade_date 归一化后再去重，
        # 混格式字符串比较会保留旧行
        if "trade_date" in df.columns:
            normalized = pd.to_datetime(df["trade_date"], errors="coerce", format="mixed")
            if normalized.notna().any():
                df = df.assign(trade_date=normalized.where(normalized.notna(), df["trade_date"]))
        for column in ["created_at"]:
            if column in df.columns:
                df[column] = df[column].astype(str)
        df = df.sort_values(key_cols + [c for c in ["created_at"] if c in df.columns]).reset_index(drop=True)
        return df.drop_duplicates(subset=key_cols, keep="last")


class PortfolioRepository:
    TABLE_POSITIONS = "portfolio_positions"
    TABLE_TRADES = "portfolio_trades"

    def __init__(self, store: ParquetStateStore):
        self.store = store

    def create_position(self, record: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_iso()
        with self.store.locked(self.TABLE_POSITIONS):
            # id 分配必须在锁内：并发创建时两个进程会拿到同一个 id
            record = {
                **record,
                "id": int(record.get("id") or self.store.next_integer_id(self.TABLE_POSITIONS)),
                "is_active": bool(record.get("is_active", True)),
                "created_at": _as_iso(record.get("created_at")) or now,
                "updated_at": _as_iso(record.get("updated_at")) or now,
            }
            df = self.store.read_frame(self.TABLE_POSITIONS)
            if df.empty:
                df = pd.DataFrame([record])
            else:
                df = pd.concat([df, pd.DataFrame([record])], ignore_index=True)
            self.store.write_frame(self.TABLE_POSITIONS, df)
        return record

    def list_positions(self, portfolio_id: str, active_only: bool = True) -> List[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_POSITIONS)
        if df.empty or "portfolio_id" not in df.columns:
            return []
        df = df[df["portfolio_id"] == portfolio_id]
        if active_only and "is_active" in df.columns:
            df = df[df["is_active"].fillna(True).astype(bool)]
        if df.empty:
            return []
        sort_cols = [c for c in ["created_at", "id"] if c in df.columns]
        if sort_cols:
            df = df.sort_values(sort_cols).reset_index(drop=True)
        return [_record_to_dict(row) for _, row in df.iterrows()]

    def list_portfolio_ids(self, active_only: bool = True) -> List[str]:
        df = self.store.read_frame(self.TABLE_POSITIONS)
        if df.empty or "portfolio_id" not in df.columns:
            return []
        if active_only and "is_active" in df.columns:
            df = df[df["is_active"].fillna(True).astype(bool)]
        return sorted(df["portfolio_id"].dropna().astype(str).unique().tolist())

    def get_position_by_stock(self, portfolio_id: str, ts_code: str) -> Optional[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_POSITIONS)
        if df.empty:
            return None
        mask = (df["portfolio_id"] == portfolio_id) & (df["ts_code"] == ts_code)
        if "is_active" in df.columns:
            mask &= df["is_active"].fillna(True).astype(bool)
        match = df[mask]
        if match.empty:
            return None
        return _record_to_dict(match.iloc[-1])

    def deactivate_portfolio(self, portfolio_id: str) -> int:
        with self.store.locked(self.TABLE_POSITIONS):
            df = self.store.read_frame(self.TABLE_POSITIONS)
            if df.empty or "portfolio_id" not in df.columns:
                return 0
            mask = df["portfolio_id"] == portfolio_id
            if "is_active" in df.columns:
                mask &= df["is_active"].fillna(True).astype(bool)
            count = int(mask.sum())
            if count == 0:
                return 0
            df.loc[mask, "is_active"] = False
            df.loc[mask, "updated_at"] = _now_iso()
            self.store.write_frame(self.TABLE_POSITIONS, df)
        return count

    def upsert_position(self, record: Dict[str, Any]) -> Dict[str, Any]:
        now = _now_iso()
        with self.store.locked(self.TABLE_POSITIONS):
            record = {
                **record,
                "id": int(record.get("id") or self.store.next_integer_id(self.TABLE_POSITIONS)),
                "is_active": bool(record.get("is_active", True)),
                "created_at": _as_iso(record.get("created_at")) or now,
                "updated_at": _as_iso(record.get("updated_at")) or now,
            }
            df = self.store.read_frame(self.TABLE_POSITIONS)
            if df.empty:
                df = pd.DataFrame([record])
            else:
                if "id" in df.columns:
                    df = df[df["id"] != record["id"]]
                df = pd.concat([df, pd.DataFrame([record])], ignore_index=True)
            self.store.write_frame(self.TABLE_POSITIONS, df)
        return record

    def refresh_prices(self, portfolio_id: str) -> Dict[str, Any]:
        """从通达信获取实时报价并更新所有持仓的当前价格。"""
        positions = self.list_positions(portfolio_id, active_only=True)
        if not positions:
            return {"updated": 0, "total": 0}

        # 构建 (market, code) 列表
        from app.services.tongdaxin.code_mapping import any_style_code_to_tdx
        stock_params = []
        ts_code_list = []
        for pos in positions:
            ts_code = pos.get("ts_code", "")
            try:
                market, code = any_style_code_to_tdx(ts_code)
                stock_params.append((market, code))
                ts_code_list.append(ts_code)
            except ValueError:
                continue

        if not stock_params:
            return {"updated": 0, "total": len(positions)}

        # 调用通达信批量获取实时报价
        from app.services.tongdaxin.client import create_hq_api, connected_session
        price_map: Dict[str, float] = {}
        try:
            api = create_hq_api()
            with connected_session(api):
                quotes = api.get_security_quotes(stock_params)
                if quotes:
                    for quote in quotes:
                        c = quote.get("code", "")
                        price = quote.get("price")
                        if price and price > 0:
                            # 反查 ts_code
                            matched = [tc for tc in ts_code_list if tc.startswith(c[:6])]
                            if matched:
                                price_map[matched[0]] = float(price)
        except Exception as exc:
            logger.warning(f"通达信实时报价获取失败: {exc}")
            return {"updated": 0, "total": len(positions), "error": str(exc)}

        if not price_map:
            return {"updated": 0, "total": len(positions)}

        # 更新 Parquet（网络报价获取已在锁外完成，锁只包住读改写）
        with self.store.locked(self.TABLE_POSITIONS):
            df = self.store.read_frame(self.TABLE_POSITIONS)
            if df.empty or "portfolio_id" not in df.columns:
                return {"updated": 0, "total": len(positions)}

            now = _now_iso()
            updated = 0
            for ts_code, new_price in price_map.items():
                mask = (df["portfolio_id"] == portfolio_id) & (df["ts_code"] == ts_code)
                if "is_active" in df.columns:
                    mask &= df["is_active"].fillna(True).astype(bool)
                if not mask.any():
                    continue
                df.loc[mask, "current_price"] = new_price
                pos_size = pd.to_numeric(df.loc[mask, "position_size"], errors="coerce").fillna(0)
                avg_cost = pd.to_numeric(df.loc[mask, "avg_cost"], errors="coerce").fillna(0)
                df.loc[mask, "market_value"] = pos_size * new_price
                df.loc[mask, "unrealized_pnl"] = (new_price - avg_cost) * pos_size
                df.loc[mask, "updated_at"] = now
                updated += int(mask.sum())

            self.store.write_frame(self.TABLE_POSITIONS, df)
        return {"updated": updated, "total": len(positions)}

    def calculate_metrics(self, portfolio_id: str) -> Dict[str, Any]:
        positions = self.list_positions(portfolio_id, active_only=True)
        if not positions:
            return {}
        total_market_value = sum(float(pos.get("market_value") or 0) for pos in positions)
        total_unrealized_pnl = sum(float(pos.get("unrealized_pnl") or 0) for pos in positions)
        enriched = []
        sector_distribution: Dict[str, float] = {}
        for pos in positions:
            weight = float(pos.get("weight") or 0)
            if total_market_value > 0:
                weight = float(pos.get("market_value") or 0) / total_market_value * 100
            sector = pos.get("sector") or "未知"
            sector_distribution[sector] = sector_distribution.get(sector, 0) + weight
            enriched.append({**pos, "weight": weight})
        portfolio_var_1d = sum(float(pos.get("var_1d") or 0) * (float(pos.get("weight") or 0) / 100) for pos in enriched)
        portfolio_var_5d = sum(float(pos.get("var_5d") or 0) * (float(pos.get("weight") or 0) / 100) for pos in enriched)
        return {
            "total_positions": len(enriched),
            "total_market_value": total_market_value,
            "total_unrealized_pnl": total_unrealized_pnl,
            "total_pnl_percentage": (total_unrealized_pnl / (total_market_value - total_unrealized_pnl) * 100) if total_market_value > total_unrealized_pnl else 0,
            "sector_distribution": sector_distribution,
            "portfolio_var_1d": portfolio_var_1d,
            "portfolio_var_5d": portfolio_var_5d,
            "max_position_weight": max((float(pos.get("weight") or 0) for pos in enriched), default=0),
            "positions": enriched,
        }

    # ------------------------------------------------------------------
    # 交易流水：账本为准（append-only），持仓可由账本重放重建
    # ------------------------------------------------------------------
    def list_trades(self, portfolio_id: str, limit: int = 200) -> List[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_TRADES)
        if df.empty or "portfolio_id" not in df.columns:
            return []
        df = df[df["portfolio_id"] == portfolio_id]
        if df.empty:
            return []
        df = df.sort_values(["traded_at", "id"], ascending=[False, False]).head(limit)
        return [_record_to_dict(row) for _, row in df.iterrows()]

    def add_trade(self, portfolio_id: str, ts_code: str, action: str,
                  quantity: float, price: float, fee: float = 0.0,
                  traded_at: Optional[str] = None, note: str = "") -> Dict[str, Any]:
        action = str(action or "").lower()
        if action not in ("buy", "sell"):
            raise ValueError("action 必须是 buy 或 sell")
        quantity = float(quantity)
        price = float(price)
        fee = max(0.0, float(fee or 0))
        if quantity <= 0 or price <= 0:
            raise ValueError("quantity/price 必须为正数")

        now = _now_iso()
        record = {
            "portfolio_id": portfolio_id,
            "ts_code": ts_code,
            "action": action,
            "quantity": quantity,
            "price": price,
            "fee": fee,
            "traded_at": (traded_at or now)[:10],
            "note": str(note or ""),
            "created_at": now,
        }
        with self.store.locked(self.TABLE_TRADES):
            df = self.store.read_frame(self.TABLE_TRADES)
            record["id"] = int(self.store.next_integer_id(self.TABLE_TRADES))
            row = pd.DataFrame([record])
            df = row if df.empty else pd.concat([df, row], ignore_index=True)
            self.store.write_frame(self.TABLE_TRADES, df)
        self._apply_trade_to_position(portfolio_id, record)
        return record

    def remove_trade(self, portfolio_id: str, trade_id: int) -> bool:
        """删除一笔流水并从剩余账本重放重建该组合持仓。"""
        with self.store.locked(self.TABLE_TRADES):
            df = self.store.read_frame(self.TABLE_TRADES)
            if df.empty:
                return False
            mask = (df["portfolio_id"] == portfolio_id) & (df["id"] == int(trade_id))
            if not mask.any():
                return False
            df = df[~mask]
            self.store.write_frame(self.TABLE_TRADES, df)
        self.rebuild_positions_from_trades(portfolio_id)
        return True

    def rebuild_positions_from_trades(self, portfolio_id: str) -> int:
        """从交易账本重放重建持仓（加权利 costs 摊入成本；清零仓位保留行）。"""
        df = self.store.read_frame(self.TABLE_TRADES)
        if df.empty or "portfolio_id" not in df.columns:
            return 0
        trades = df[df["portfolio_id"] == portfolio_id] \
            .sort_values(["traded_at", "id"])
        if trades.empty:
            return 0

        state: Dict[str, Dict[str, float]] = {}
        realized_total = 0.0
        for _, t in trades.iterrows():
            code = t["ts_code"]
            st = state.setdefault(code, {"size": 0.0, "cost": 0.0})
            qty = float(t["quantity"])
            price = float(t["price"])
            fee = float(t.get("fee") or 0)
            if t["action"] == "buy":
                st["size"] += qty
                st["cost"] += price * qty + fee
            else:
                sell_size = min(qty, st["size"])
                avg = st["cost"] / st["size"] if st["size"] > 0 else 0.0
                realized_total += (price - avg) * sell_size - fee
                st["size"] = max(0.0, st["size"] - qty)
                st["cost"] = avg * st["size"]

        with self.store.locked(self.TABLE_POSITIONS):
            pdf = self.store.read_frame(self.TABLE_POSITIONS)
            if pdf.empty and "portfolio_id" not in pdf.columns:
                # 表不存在或被删空：给最小骨架，让下面的"账本有而持仓无"分支能建行
                pdf = pd.DataFrame(columns=["id", "portfolio_id", "ts_code", "position_size",
                                            "avg_cost", "current_price", "market_value",
                                            "unrealized_pnl", "weight", "sector", "is_active",
                                            "created_at", "updated_at"])
            elif "portfolio_id" not in pdf.columns:
                return 0
            mask_active = (pdf["portfolio_id"] == portfolio_id)
            if "is_active" in pdf.columns:
                mask_active &= pdf["is_active"].fillna(True).astype(bool)
            now = _now_iso()
            touched = 0
            existing_codes = set(pdf.loc[mask_active, "ts_code"].astype(str))
            for code, st in state.items():
                size = st["size"]
                avg = st["cost"] / size if size > 0 else 0.0
                pmask = mask_active & (pdf["ts_code"] == code)
                if pmask.any():
                    idx = pmask[pmask].index
                    pdf.loc[idx, "position_size"] = size
                    pdf.loc[idx, "avg_cost"] = round(avg, 4)
                    cur_price = pd.to_numeric(pdf.loc[idx, "current_price"], errors="coerce").fillna(avg)
                    pdf.loc[idx, "market_value"] = size * cur_price
                    pdf.loc[idx, "unrealized_pnl"] = (cur_price - avg) * size
                    pdf.loc[idx, "updated_at"] = now
                    touched += len(idx)
                elif size > 0:
                    # 账本里有而持仓表没有的代码 → 新建持仓行
                    rec = {
                        "portfolio_id": portfolio_id, "ts_code": code,
                        "position_size": size, "avg_cost": round(avg, 4),
                        "current_price": avg, "market_value": size * avg,
                        "unrealized_pnl": 0.0, "weight": 0.0,
                        "sector": "", "is_active": True,
                        "created_at": now, "updated_at": now,
                    }
                    rec["id"] = int(self.store.next_integer_id(self.TABLE_POSITIONS))
                    pdf = pd.concat([pdf, pd.DataFrame([rec])], ignore_index=True)
                    touched += 1
            self.store.write_frame(self.TABLE_POSITIONS, pdf)
        return touched

    def equity_curve(self, portfolio_id: str, days: int = 250) -> Dict[str, Any]:
        """按日收盘估值回放组合市值曲线（不含现金；成本线为当前持仓总成本）。"""
        df = self.store.read_frame(self.TABLE_TRADES)
        if df.empty or "portfolio_id" not in df.columns:
            return {"error": "暂无交易流水"}
        trades = df[df["portfolio_id"] == portfolio_id].sort_values(["traded_at", "id"])
        if trades.empty:
            return {"error": "暂无交易流水"}

        codes = sorted(trades["ts_code"].dropna().astype(str).unique().tolist())
        start = str(trades["traded_at"].min())[:10]
        from app.services.data_reader import ParquetDataReader

        try:
            daily = ParquetDataReader().get_daily(ts_codes=codes, start_date=start,
                                                  end_date=None)
        except Exception as e:
            return {"error": f"读取行情失败: {e}"}
        if daily.empty:
            return {"error": "无行情数据"}

        close = daily.pivot_table(index="trade_date", columns="ts_code",
                                  values="close", aggfunc="last").sort_index()
        close.index = pd.to_datetime(close.index).strftime("%Y-%m-%d")
        close = close.tail(int(days))

        # 逐日持仓：当日及以前的成交决定当日持仓量
        qty_by_code: Dict[str, Dict[str, float]] = {}
        for code in codes:
            sub = trades[trades["ts_code"] == code]
            delta = sub["quantity"] * sub["action"].map({"buy": 1, "sell": -1})
            qty_by_code[code] = delta.groupby(sub["traded_at"].astype(str).str[:10]).sum().cumsum()

        dates = close.index.tolist()
        values = []
        for d in dates:
            total = 0.0
            have = False
            for code in codes:
                qseries = qty_by_code[code]
                q = 0.0
                past = [v for dd, v in qseries.items() if dd <= d]
                if past:
                    q = past[-1]
                px = close.at[d, code] if code in close.columns else float("nan")
                if pd.notna(px) and q:
                    total += q * float(px)
                    have = True
            values.append(round(total, 2) if have else None)

        positions = self.list_positions(portfolio_id, active_only=True)
        cost_basis = sum(float(p.get("position_size") or 0) * float(p.get("avg_cost") or 0)
                         for p in positions)
        return {
            "dates": dates,
            "values": values,
            "cost_basis": round(cost_basis, 2),
            "codes": codes,
            "n_trades": int(len(trades)),
        }

    def _apply_trade_to_position(self, portfolio_id: str, trade: Dict[str, Any]) -> None:
        """单笔成交即时更新对应持仓行（加权利成本摊入；完整重放见 rebuild）。"""
        code = trade["ts_code"]
        with self.store.locked(self.TABLE_POSITIONS):
            pdf = self.store.read_frame(self.TABLE_POSITIONS)
            now = _now_iso()
            if pdf.empty or "portfolio_id" not in pdf.columns:
                pdf = pd.DataFrame()
            mask = pd.Series(False, index=pdf.index) if not pdf.empty else pd.Series(dtype=bool)
            if not pdf.empty:
                mask = (pdf["portfolio_id"] == portfolio_id) & (pdf["ts_code"] == code)
                if "is_active" in pdf.columns:
                    mask &= pdf["is_active"].fillna(True).astype(bool)
            qty = float(trade["quantity"])
            price = float(trade["price"])
            fee = float(trade.get("fee") or 0)
            if mask.any():
                idx = mask[mask].index
                size = float(pd.to_numeric(pdf.loc[idx, "position_size"], errors="coerce").fillna(0).iloc[-1])
                avg = float(pd.to_numeric(pdf.loc[idx, "avg_cost"], errors="coerce").fillna(0).iloc[-1])
            else:
                idx = None
                size, avg = 0.0, 0.0

            if trade["action"] == "buy":
                new_size = size + qty
                new_avg = (avg * size + price * qty + fee) / new_size if new_size > 0 else 0.0
            else:
                new_size = max(0.0, size - qty)
                new_avg = avg  # 卖出不改成本基
            ref_price = price if trade["action"] == "buy" else (price or avg)
            updates = {
                "position_size": new_size,
                "avg_cost": round(new_avg, 4),
                "current_price": ref_price,
                "market_value": new_size * ref_price,
                "unrealized_pnl": (ref_price - new_avg) * new_size,
                "updated_at": now,
            }
            if idx is not None and len(idx):
                for col, val in updates.items():
                    pdf.loc[idx, col] = val
            else:
                rec = {"portfolio_id": portfolio_id, "ts_code": code,
                       "weight": 0.0, "sector": "", "is_active": True,
                       "created_at": now, **updates}
                rec["id"] = int(self.store.next_integer_id(self.TABLE_POSITIONS))
                pdf = pd.concat([pdf, pd.DataFrame([rec])], ignore_index=True)
            self.store.write_frame(self.TABLE_POSITIONS, pdf)


class BacktestRepository:
    TABLE_RUNS = "backtest_runs"

    def __init__(self, store: ParquetStateStore):
        self.store = store

    def create_run(
        self,
        strategy_config: Dict[str, Any],
        start_date: str,
        end_date: str,
        initial_capital: float,
        rebalance_frequency: str,
    ) -> Dict[str, Any]:
        record = {
            "strategy_config_json": json.dumps(strategy_config or {}),
            "start_date": start_date,
            "end_date": end_date,
            "initial_capital": float(initial_capital),
            "rebalance_frequency": rebalance_frequency,
            "summary_json": None,
            "created_at": _now_iso(),
        }
        with self.store.locked(self.TABLE_RUNS):
            # id 分配必须在锁内，避免并发提交拿到同一个 id
            df = self.store.read_frame(self.TABLE_RUNS)
            run_id = int(self.store.next_integer_id(self.TABLE_RUNS))
            record = {"id": run_id, **record}
            if df.empty:
                df = pd.DataFrame([record])
            else:
                df = pd.concat([df, pd.DataFrame([record])], ignore_index=True)
            self.store.write_frame(self.TABLE_RUNS, df)
        return {
            "id": run_id,
            "strategy_config": strategy_config or {},
            "start_date": start_date,
            "end_date": end_date,
            "initial_capital": float(initial_capital),
            "rebalance_frequency": rebalance_frequency,
            "summary": {},
            "created_at": record["created_at"],
        }

    def get_run(self, run_id: int) -> Optional[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_RUNS)
        if df.empty or "id" not in df.columns:
            return None
        match = df[pd.to_numeric(df["id"], errors="coerce") == int(run_id)]
        if match.empty:
            return None
        row = match.iloc[-1]
        return {
            "id": int(_to_python_scalar(row["id"])),
            "strategy_config": _json_dict(row.get("strategy_config_json")),
            "start_date": _to_python_scalar(row.get("start_date")),
            "end_date": _to_python_scalar(row.get("end_date")),
            "initial_capital": float(_to_python_scalar(row.get("initial_capital")) or 0),
            "rebalance_frequency": _to_python_scalar(row.get("rebalance_frequency")),
            "summary": _json_dict(row.get("summary_json")),
            "created_at": _as_iso(row.get("created_at")),
        }

    def update_summary(self, run_id: int, summary: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        with self.store.locked(self.TABLE_RUNS):
            df = self.store.read_frame(self.TABLE_RUNS)
            if df.empty or "id" not in df.columns:
                return None
            mask = pd.to_numeric(df["id"], errors="coerce") == int(run_id)
            if not mask.any():
                return None
            df.loc[mask, "summary_json"] = json.dumps(summary or {})
            self.store.write_frame(self.TABLE_RUNS, df)
        return self.get_run(run_id)

    def reap_stale_runs(self, is_active: Callable[[int], bool]) -> List[Dict[str, Any]]:
        """把状态停在 queued/running 但已无活跃线程的孤儿 run 标记为 failed。

        is_active: 判活回调（生产方传 backtest_tasks.is_run_active，即进程
        内注册表）。回测线程是 daemon 线程、只随进程退出，因此"在册 =
        存活"是精确判活：在册的一律跳过（跑几小时都不会误杀）；不在册
        且仍处于 queued/running 的只可能是进程中断留下的孤儿。
        必填且在表锁内对每个候选逐个复查——调用方先快照再扫描的话，
        快照之后才提交并在册的 run 会被误清（TOCTOU）。
        """
        reaped: List[Dict[str, Any]] = []
        with self.store.locked(self.TABLE_RUNS):
            df = self.store.read_frame(self.TABLE_RUNS)
            if df.empty or "id" not in df.columns:
                return []
            changed = False
            for idx, row in df.iterrows():
                run_id = int(_to_python_scalar(row["id"]))
                if is_active(run_id):
                    continue
                summary = _json_dict(row.get("summary_json"))
                status = summary.get("status")
                if status not in {"queued", "running"}:
                    continue
                summary.update({
                    "status": "failed",
                    "error": (
                        "回测线程已不存在（进程可能中断或重启），"
                        "判定为孤儿任务并强制失败"
                    ),
                })
                df.loc[df.index == idx, "summary_json"] = json.dumps(summary)
                reaped.append({"id": run_id, "summary": summary})
                changed = True
            if changed:
                self.store.write_frame(self.TABLE_RUNS, df)
        return reaped

    def list_runs(self) -> List[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_RUNS)
        if df.empty:
            return []
        df = df.sort_values(["created_at", "id"]).reset_index(drop=True)
        return [
            {
                "id": int(_to_python_scalar(row["id"])),
                "strategy_config": _json_dict(row.get("strategy_config_json")),
                "start_date": _to_python_scalar(row.get("start_date")),
                "end_date": _to_python_scalar(row.get("end_date")),
                "initial_capital": float(_to_python_scalar(row.get("initial_capital")) or 0),
                "rebalance_frequency": _to_python_scalar(row.get("rebalance_frequency")),
                "summary": _json_dict(row.get("summary_json")),
                "created_at": _as_iso(row.get("created_at")),
            }
            for _, row in df.iterrows()
        ]

    # ------------------------------------------------------------------
    # 回测完整结果（异步任务落盘，API 轮询读取）
    # ------------------------------------------------------------------

    TABLE_RESULTS = "backtest_results"

    def save_result(self, run_id: int, result: Dict[str, Any]) -> None:
        """保存回测完整结果（同一 run_id 覆盖写入）。"""
        with self.store.locked(self.TABLE_RESULTS):
            df = self.store.read_frame(self.TABLE_RESULTS)
            row = {
                "run_id": int(run_id),
                "result_json": json.dumps(result or {}, ensure_ascii=False, default=str),
                "created_at": _now_iso(),
            }
            if not df.empty and "run_id" in df.columns:
                df = df[pd.to_numeric(df["run_id"], errors="coerce") != int(run_id)]
            df = pd.concat([df, pd.DataFrame([row])], ignore_index=True)
            self.store.write_frame(self.TABLE_RESULTS, df)

    def get_result(self, run_id: int) -> Optional[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE_RESULTS)
        if df.empty or "run_id" not in df.columns:
            return None
        match = df[pd.to_numeric(df["run_id"], errors="coerce") == int(run_id)]
        if match.empty:
            return None
        return _normalize_json(match.iloc[-1].get("result_json"))


class StrategyRepository:
    """命名策略定义（AI 工作台「保存策略/重跑/迭代对比」的持久化层）。

    与 BacktestRepository 同构的 parquet 表存储。同名保存 = 追加新版本行
    （version 递增，旧行 is_latest 置 0 保留），策略族整体可按名删除。
    strategy_config_json 的 schema 见 StrategyService——引擎参数包在
    engine_config 里，params 存回测区间等运行参数。
    """

    TABLE = "strategy_definitions"

    def __init__(self, store: ParquetStateStore):
        self.store = store

    @staticmethod
    def _row_to_dict(row: Any) -> Dict[str, Any]:
        return {
            "id": int(_to_python_scalar(row["id"])),
            "name": str(_to_python_scalar(row["name"])),
            "description": _to_python_scalar(row.get("description")) or "",
            "strategy_config": _json_dict(row.get("strategy_config_json")),
            "version": int(_to_python_scalar(row.get("version")) or 1),
            "is_latest": bool(row.get("is_latest")),
            "source_session_id": _to_python_scalar(row.get("source_session_id")),
            "created_at": _as_iso(row.get("created_at")),
        }

    def save_strategy(
        self,
        name: str,
        strategy_config: Dict[str, Any],
        description: str = "",
        source_session_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """保存策略；同名则升版（旧行 is_latest 置 0，保留迭代轨迹）。"""
        if not name or not str(name).strip():
            raise ValueError("策略名不能为空")
        name = str(name).strip()
        record = {
            "name": name,
            "description": str(description or ""),
            "strategy_config_json": json.dumps(
                strategy_config or {}, ensure_ascii=False, default=str
            ),
            "source_session_id": source_session_id,
            "created_at": _now_iso(),
        }
        with self.store.locked(self.TABLE):
            df = self.store.read_frame(self.TABLE)
            if df.empty or "name" not in df.columns:
                df = pd.DataFrame()
            if not df.empty:
                df.loc[df["name"] == name, "is_latest"] = False
            version = 1
            if not df.empty:
                prior = df[df["name"] == name]
                if not prior.empty:
                    version = int(
                        pd.to_numeric(prior["version"], errors="coerce").max()
                    ) + 1
            record = {
                "id": int(self.store.next_integer_id(self.TABLE)),
                "version": version,
                "is_latest": True,
                **record,
            }
            df = pd.concat([df, pd.DataFrame([record])], ignore_index=True)
            self.store.write_frame(self.TABLE, df)
        row = df[pd.to_numeric(df["id"], errors="coerce") == record["id"]].iloc[-1]
        return self._row_to_dict(row)

    def get_strategy(self, name: str, version: Optional[int] = None) -> Optional[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE)
        if df.empty or "name" not in df.columns:
            return None
        match = df[df["name"] == str(name).strip()]
        if match.empty:
            return None
        if version is not None:
            match = match[pd.to_numeric(match["version"], errors="coerce") == int(version)]
            if match.empty:
                return None
        else:
            latest = match[match["is_latest"].astype(bool)]
            match = latest if not latest.empty else match
        return self._row_to_dict(match.iloc[-1])

    def list_strategies(self, include_history: bool = False) -> List[Dict[str, Any]]:
        df = self.store.read_frame(self.TABLE)
        if df.empty or "name" not in df.columns:
            return []
        df = df.sort_values(["name", "version"]).reset_index(drop=True)
        rows = [self._row_to_dict(row) for _, row in df.iterrows()]
        if include_history:
            return rows
        return [row for row in rows if row["is_latest"]]

    def delete_strategy(self, name: str) -> int:
        """删除策略族（全部版本），返回删除行数。"""
        with self.store.locked(self.TABLE):
            df = self.store.read_frame(self.TABLE)
            if df.empty or "name" not in df.columns:
                return 0
            mask = df["name"] == str(name).strip()
            removed = int(mask.sum())
            if removed:
                self.store.write_frame(self.TABLE, df[~mask].reset_index(drop=True))
        return removed


def _record_to_dict(row: Any, json_columns: Optional[Iterable[str]] = None) -> Dict[str, Any]:
    json_columns = set(json_columns or [])
    if isinstance(row, pd.Series):
        data = row.to_dict()
    else:
        data = dict(row)

    result: Dict[str, Any] = {}
    for key, value in data.items():
        if key in json_columns:
            result[key] = _normalize_json(value)
            continue
        if key in {"created_at", "updated_at", "trade_date"}:
            result[key] = _as_iso(value)
            continue
        result[key] = _to_python_scalar(value)
    return result
