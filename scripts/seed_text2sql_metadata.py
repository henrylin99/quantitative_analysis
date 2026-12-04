"""Text2SQL 语义层播种：表/字段元数据 + 业务口径词典。

背景：语义层四张表长期为空，LLM 只能靠物理字段名猜口径（"归母净利 vs 净利润"、
"TTM vs 年化"、"复权 vs 不复权"、"是否 PIT"）。本脚本把口径固化成数据，
Text2SQL 与 AI 工作台共用同一份词典。

幂等：可重复执行，重复执行不会产生重复行。

Usage:
    python scripts/seed_text2sql_metadata.py            # 写入应用 SQLite
    python scripts/seed_text2sql_metadata.py --dry-run   # 只统计不写库
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def main() -> int:
    parser = argparse.ArgumentParser(description="播种 Text2SQL 语义层")
    parser.add_argument("--dry-run", action="store_true", help="只统计不写库")
    parser.add_argument("--data-root", default=None,
                        help="数据根目录（默认 DATA_DIR 或项目 data/）；"
                             "指定后会按该目录的真实 parquet schema 校准字段")
    args = parser.parse_args()

    # 脚本是离线动作：不要拉起盘后调度线程
    os.environ.setdefault("DAILY_ALERT_ENABLED", "0")

    from app import create_app
    from app.services.text2sql_semantics import seed_metadata

    app = create_app("development")
    with app.app_context():
        stats = seed_metadata(dry_run=args.dry_run, data_root=args.data_root)

    prefix = "[dry-run] " if args.dry_run else ""
    print(
        f"{prefix}语义层播种完成：表 {stats['tables']}（新增 {stats['created']['tables']}）、"
        f"字段 {stats['fields']}（新增 {stats['created']['fields']}）、"
        f"口径 {stats['dictionary']}（新增 {stats['created']['dictionary']}）、"
        f"模板 {stats['templates']}（新增 {stats['created']['templates']}）"
    )
    verified = stats.get("schema_verified_tables") or []
    if not args.dry_run:
        print(f"  按本地 parquet 实测校准的表：{len(verified)} 张"
              f"{'（' + '、'.join(verified) + '）' if verified else '（本地无数据，回退策展清单）'}")
        dropped = stats.get("dropped_fields") or []
        if dropped:
            print("  剔除本地不存在的列："
                  + "；".join(f"{d['table']}: {', '.join(d['fields'])}" for d in dropped))
        notes = stats.get("dictionary_notes") or []
        if notes:
            print("  口径映射修正："
                  + "；".join(f"{n['term']}→{n.get('to') or '清空'}" for n in notes))
    return 0


if __name__ == "__main__":
    sys.exit(main())
