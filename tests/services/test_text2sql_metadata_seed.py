"""Text2SQL 语义层合约：可查询表与执行器一致 + 口径词典 + seed 幂等 + schema 派生。

硬约束（守护"LLM 照着元数据生成必然失败的 SQL"这类回归）：
1. 标为可查询的表必须在 QueryExecutor.TABLE_COLUMNS 里，且字段名完全一致；
2. 语义层规模达标：表 >= 10、字段 >= 100、口径条目 >= 30、查询模板 >= 8；
3. seed 幂等：重复执行行数不变（business_dictionary 无业务唯一键，
   必须按 (category, standard_term) upsert）；
4. **四张语义层表都要有数据**（query_template 曾恒为 0 行）；
5. **字段集以本地 parquet 实测 schema 为准**：策展清单里本地不存在的列
   （total_revenue/total_costs/diluted_eps…）不得进库，真实存在却没策展的列
   （oper_cost…）必须补全；词典映射列不得悬空。

注意：schema 派生的契约测试**不依赖仓库的 data/**（CI 是干净 clone，data/ 被
gitignore、没有 parquet），而是用 tmp_path 造 fixture parquet 驱动派生逻辑；
无本地数据时的回退路径单独一条测试，明确允许保留策展列（只要求标注未经实测）。
"""

import re
import warnings

import pandas as pd
import pytest

from app.services.text2sql_semantics import (
    BUSINESS_DICTIONARY,
    QUERY_TEMPLATES,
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


# ---------------------------------------------------------------------------
# 本轮新增：schema 派生 / 四表非空 / 词典映射 / 隔离暴露
# ---------------------------------------------------------------------------

#: fixture 利润表的真实列（故意不含 total_revenue / total_costs / diluted_eps）
FIXTURE_INCOME_COLUMNS = [
    "ts_code", "ann_date", "end_date", "revenue", "oper_cost",
    "operate_profit", "n_income", "n_income_attr_p",
]

#: SQL 模板里允许出现的关键字（其余标识符都应是被引用的列名）
SQL_KEYWORDS = {
    "select", "from", "where", "order", "by", "desc", "asc", "limit",
    "and", "or", "not", "in", "as", "on", "group", "having", "join",
    "left", "right", "inner", "outer", "distinct", "null", "is", "like",
    "between", "case", "when", "then", "else", "end", "union", "all",
    "with", "exists", "count", "sum", "avg", "min", "max", "table",
}


def _write_parquet(root, rel, columns):
    """造一个只含指定列的分区 parquet。"""
    path = root / rel / "year=2026" / "month=09" / "day=30"
    path.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({c: [1] for c in columns}).to_parquet(path / "data.parquet", index=False)
    return path


@pytest.fixture()
def fixture_data_root(tmp_path):
    """最小真实布局：利润表只有 8 列（没有 total_revenue/total_costs/diluted_eps）。"""
    root = tmp_path / "data"
    _write_parquet(root, "income_statement", FIXTURE_INCOME_COLUMNS)
    return root


def test_bundle_has_no_duplicate_field_entries(fixture_data_root):
    """同一 (表, 字段) 不得在 bundle 里出现两次。

    common 与 fields 的重叠若不去重，同一字段会被派生两次：库里仍是一行（upsert），
    但 seed 计数虚高、里程碑数字对不上——这类问题集合类断言抓不到，必须显式守。
    """
    bundle = build_metadata(data_root=str(fixture_data_root))
    pairs = [(f["table_name"], f["field_name"]) for f in bundle["fields"]]

    assert len(pairs) == len(set(pairs)), (
        "bundle 里存在重复字段条目："
        f"{[p for p in pairs if pairs.count(p) > 1]}"
    )


def test_source_fields_derived_from_parquet_schema(fixture_data_root):
    """字段集以实测 schema 为准：剔除本地不存在的列、补全真实存在的列。"""
    bundle = build_metadata(data_root=str(fixture_data_root))
    fields = {f["field_name"] for f in bundle["fields"]
              if f["table_name"] == "income_statement"}

    assert fields == set(FIXTURE_INCOME_COLUMNS), (
        "字段集与实测 schema 不一致："
        f"多 {fields - set(FIXTURE_INCOME_COLUMNS)}，"
        f"缺 {set(FIXTURE_INCOME_COLUMNS) - fields}"
    )
    assert "total_revenue" not in fields
    assert "total_costs" not in fields
    assert "diluted_eps" not in fields
    assert "oper_cost" in fields, "真实存在却没策展的列必须补全"

    table = next(t for t in bundle["tables"] if t["table_name"] == "income_statement")
    assert table.get("schema_verified") is True
    assert "实测" in table["description"]


def test_no_local_data_falls_back_to_curated_columns(tmp_path):
    """无本地数据时回退策展清单：**该路径允许保留策展列**，但必须标注未经实测。"""
    bundle = build_metadata(data_root=str(tmp_path / "empty"))
    fields = {f["field_name"] for f in bundle["fields"]
              if f["table_name"] == "income_statement"}

    assert "total_revenue" in fields, "回退路径应保留策展列（此时无从校准）"
    table = next(t for t in bundle["tables"] if t["table_name"] == "income_statement")
    assert table.get("schema_verified") is False
    assert "未经实测" in table["description"]


def test_seed_populates_all_four_metadata_tables(isolated_app):
    """四张语义层表都要有数据（query_template 曾恒为 0 行）。"""
    from app.models.text2sql_metadata import (
        BusinessDictionary, FieldMetadata, QueryTemplate, TableMetadata,
    )

    seed_metadata()

    assert TableMetadata.query.count() >= 10
    assert FieldMetadata.query.count() >= 100
    assert BusinessDictionary.query.count() >= 30
    assert QueryTemplate.query.count() >= 8


def test_seed_removes_columns_absent_from_real_schema(isolated_app, fixture_data_root):
    """旧 seed 落库的幻影列必须被清掉，不能留在库里继续误导模型。"""
    from app.models.text2sql_metadata import FieldMetadata

    seed_metadata(data_root=str(fixture_data_root))
    names = {f.field_name
             for f in FieldMetadata.query.filter_by(table_name="income_statement").all()}

    assert "total_revenue" not in names
    assert "total_costs" not in names
    assert "oper_cost" in names


def test_seeded_dictionary_mappings_point_to_existing_fields(isolated_app,
                                                             fixture_data_root):
    """词典映射不得悬空：mapping_field 必须存在于 field_metadata。"""
    from app.models.text2sql_metadata import BusinessDictionary, FieldMetadata

    seed_metadata(data_root=str(fixture_data_root))
    known = {(f.table_name, f.field_name) for f in FieldMetadata.query.all()}

    for item in BusinessDictionary.query.filter_by(is_active=True).all():
        if item.mapping_table and item.mapping_field:
            assert (item.mapping_table, item.mapping_field) in known, (
                f"口径「{item.standard_term}」指向不存在的字段 "
                f"{item.mapping_table}.{item.mapping_field}"
            )


def test_dictionary_mapping_falls_back_when_column_absent(isolated_app,
                                                           fixture_data_root):
    """策展列本地不存在时按等价列兜底，并在描述里留痕。"""
    from app.models.text2sql_metadata import BusinessDictionary

    seed_metadata(data_root=str(fixture_data_root))
    item = BusinessDictionary.query.filter_by(standard_term="营业总收入").first()

    assert item is not None
    assert item.mapping_field == "revenue", "total_revenue 本地不存在，应兜底到 revenue"
    assert "total_revenue" in item.description


def test_dictionary_read_exposes_reference_only(isolated_app, fixture_data_root):
    """"可查询 vs 仅口径参考"必须暴露到读取接口，否则按库取数的客户端无从分辨。"""
    from app.services.text2sql_semantics import load_business_dictionary

    seed_metadata(data_root=str(fixture_data_root))
    items = load_business_dictionary()
    assert items, "词典不应为空"

    by_term = {i["standard_term"]: i for i in items}
    assert by_term["营业收入"]["reference_only"] is True, "利润表不可直接查"
    assert by_term["换手率"]["reference_only"] is False, "stock_business 可直接查"


def test_query_templates_use_only_queryable_virtual_tables(isolated_app):
    """模板只能用可查询虚拟表及其真实 SQL 列名，否则一执行就失败。"""
    from app.services.sql_generator import validate_readonly_sql
    from app.services.text2sql_engine import QueryExecutor

    seed_metadata()

    for tpl in QUERY_TEMPLATES:
        ok, err = validate_readonly_sql(tpl["sql_template"])
        assert ok, f"{tpl['template_id']} 未通过只读校验: {err}"

        for table in re.findall(r"\bFROM\s+([a-z_]+)", tpl["sql_template"], re.I):
            assert table in QueryExecutor.TABLE_COLUMNS, (
                f"{tpl['template_id']} 用了不可查表 {table}"
            )
            identifiers = {
                word.lower()
                for word in re.findall(r"\b[a-zA-Z_][a-zA-Z0-9_]*\b", tpl["sql_template"])
            }
            unknown = (identifiers - SQL_KEYWORDS - {table.lower()}
                       - set(QueryExecutor.TABLE_COLUMNS[table]))
            assert not unknown, f"{tpl['template_id']} 引用了不存在的列: {unknown}"


# ---------------------------------------------------------------------------
# 本轮新增：ORM API 现代化（#11）——语义层不得触发 SQLAlchemy 2.0 弃用告警
# ---------------------------------------------------------------------------


def test_semantic_layer_paths_raise_no_legacy_sqlalchemy_warning(isolated_app,
                                                                  fixture_data_root):
    """落库/读提示词路径不得再调用 Query.get()（SQLAlchemy 2.0 已弃用）。

    Query.get() 在 2.0 是 legacy 构造，每次调用都抛 LegacyAPIWarning，
    要求改用 Session.get(Model, pk)。这里用**告警捕获**做行为守卫：
    只要还有一处弃用调用，契约即红——不依赖源码字符串断言。
    """
    from sqlalchemy.exc import LegacyAPIWarning

    from app.services.text2sql_semantics import load_queryable_table_hints

    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        seed_metadata(data_root=str(fixture_data_root))
        load_queryable_table_hints()

    legacy = [w for w in caught if issubclass(w.category, LegacyAPIWarning)]
    assert not legacy, (
        "语义层仍在调用 SQLAlchemy 2.0 弃用 API（Query.get()）："
        + "; ".join(str(w.message)[:120] for w in legacy[:3])
    )
