"""Text2SQL 语义层合约：可查询表与执行器一致 + 口径词典 + seed 幂等。

三条硬约束（守护"LLM 照着元数据生成必然失败的 SQL"这类回归）：
1. 标为可查询的表必须在 QueryExecutor.TABLE_COLUMNS 里，且字段名完全一致；
2. 语义层规模达标：表 >= 10、字段 >= 100、口径条目 >= 30；
3. seed 幂等：重复执行行数不变（business_dictionary 无业务唯一键，
   必须按 (category, standard_term) upsert）。
"""

import pytest

from app.services.text2sql_semantics import (
    BUSINESS_DICTIONARY,
    build_metadata,
    seed_metadata,
)

pytestmark = pytest.mark.module_text2sql


@pytest.fixture()
def isolated_app(tmp_path):
    """独立 SQLite 应用上下文，避免污染项目库。"""
    from flask import Flask

    from app.extensions import db

    import app.models  # noqa: F401  注册全部模型

    flask_app = Flask(__name__)
    flask_app.config["SQLALCHEMY_DATABASE_URI"] = f"sqlite:///{tmp_path / 'semantics.sqlite3'}"
    flask_app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    db.init_app(flask_app)
    with flask_app.app_context():
        db.create_all()
        yield flask_app


def test_queryable_tables_match_executor_capability():
    """可查询表必须与执行器 TABLE_COLUMNS 完全一致（不多不少不少字段）。"""
    from app.services.text2sql_engine import QueryExecutor
    from app.services.text2sql_semantics import queryable_tables

    bundle = build_metadata()
    executor_tables = QueryExecutor.TABLE_COLUMNS

    queryable = {t["table_name"] for t in bundle["tables"] if t["queryable"]}
    assert queryable == set(executor_tables), (
        "可查询表集合与执行器不一致："
        f"多 {queryable - set(executor_tables)}，缺 {set(executor_tables) - queryable}"
    )

    for table, cols in executor_tables.items():
        seeded = {f["field_name"] for f in bundle["fields"]
                  if f["table_name"] == table and f["queryable"] is not False}
        assert seeded == set(cols), f"{table} 字段与执行器不一致"

    # 派生结果也必须一致
    assert set(queryable_tables()) == set(executor_tables)


def test_semantic_layer_scale_meets_targets():
    """规模软目标：表 >= 10、字段 >= 100、口径 >= 30。"""
    bundle = build_metadata()
    assert len(bundle["tables"]) >= 10
    assert len(bundle["fields"]) >= 100
    assert len(bundle["dictionary"]) >= 30
    assert len(BUSINESS_DICTIONARY) >= 30


def test_dictionary_entries_are_self_describing():
    """每条口径必须写清映射字段/表，说明是否 TTM/复权/PIT。"""
    for item in BUSINESS_DICTIONARY:
        assert item["category"] and item["standard_term"]
        assert item.get("description"), item["standard_term"]
        assert item.get("mapping_field") and item.get("mapping_table"), item["standard_term"]
        assert item.get("synonyms"), item["standard_term"]


def test_seed_metadata_is_idempotent(isolated_app):
    """重复 seed 不得产生重复行（四张表行数保持不变）。"""
    from app.models.text2sql_metadata import (
        BusinessDictionary, FieldMetadata, TableMetadata,
    )
    from app.extensions import db

    first = seed_metadata()
    assert first["tables"] > 0 and first["fields"] > 0 and first["dictionary"] > 0

    def counts():
        return (
            TableMetadata.query.count(),
            FieldMetadata.query.count(),
            BusinessDictionary.query.count(),
        )

    after_first = counts()
    second = seed_metadata()
    after_second = counts()

    assert after_first == after_second, "seed 不幂等"
    assert second["created"]["tables"] == 0
    assert second["created"]["fields"] == 0
    assert second["created"]["dictionary"] == 0
    assert second["updated"]["dictionary"] == first["dictionary"]

    # 词典不得出现重复条目（该表无业务唯一键，靠查询后 upsert 防重）
    total = BusinessDictionary.query.count()
    distinct = db.session.query(
        BusinessDictionary.category,
        BusinessDictionary.standard_term,
    ).distinct().count()
    assert total == distinct, "business_dictionary 出现重复口径"
