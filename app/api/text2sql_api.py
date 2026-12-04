"""
Text2SQL API接口
提供自然语言查询的REST API服务
"""

import logging
from flask import Blueprint, request, jsonify, render_template
from app.services.text2sql_engine import get_text2sql_engine
from app.services.sql_generator import validate_readonly_sql
from app.models.text2sql_metadata import QueryHistory, QueryTemplate, BusinessDictionary
from app.utils.request_parsing import parse_int_arg

# 创建蓝图
text2sql_bp = Blueprint('text2sql', __name__, url_prefix='/api/text2sql')

# 配置日志
logger = logging.getLogger(__name__)


@text2sql_bp.route('/', methods=['GET'])
def text2sql_page():
    """Text2SQL页面"""
    return render_template('text2sql/index.html')


@text2sql_bp.route('/query', methods=['POST'])
def process_query():
    """处理自然语言查询"""
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'error': '请求数据为空'}), 400
        
        user_query = data.get('query', '').strip()
        
        if not user_query:
            return jsonify({'error': '查询内容不能为空'}), 400
        
        if len(user_query) > 500:
            return jsonify({'error': '查询内容过长，请控制在500字符以内'}), 400
        
        # 处理查询
        engine = get_text2sql_engine()
        result = engine.process_query(user_query)
        
        if result['success']:
            return jsonify({
                'success': True,
                'query': result['query'],
                'intent': result['intent'],
                'entities': result['entities'],
                'sql': result['sql'],
                'data': result['data'],
                'formatted_data': result['formatted_data'],
                'chart_config': result.get('chart_config'),
                'explanation': result.get('explanation'),
                'execution_time': result['execution_time'],
                'result_count': result['result_count'],
                # 虚拟表实际覆盖的日期范围——历史日期查询时据此提示数据口径
                'data_scope': result.get('data_scope'),
            })
        else:
            return jsonify({
                'success': False,
                'query': result['query'],
                'error': result['error'],
                'intent': result.get('intent'),
                'entities': result.get('entities'),
                'sql': result.get('sql'),
                'execution_time': result['execution_time'],
                'data_scope': result.get('data_scope'),
            }), 400

    except Exception:
        logger.exception("处理查询失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/suggestions', methods=['GET'])
def get_query_suggestions():
    """获取查询建议"""
    try:
        engine = get_text2sql_engine()
        suggestions = engine.get_query_suggestions()
        
        return jsonify({
            'success': True,
            'suggestions': suggestions
        })
        
    except Exception:
        logger.exception("获取查询建议失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/history', methods=['GET'])
def get_query_history():
    """获取查询历史"""
    try:
        limit = parse_int_arg('limit', 10, min_val=1, max_val=100)

        engine = get_text2sql_engine()
        history = engine.get_query_history(limit)

        return jsonify({
            'success': True,
            'history': history,
            'count': len(history)
        })

    except ValueError as exc:
        return jsonify({'error': str(exc)}), 400
    except Exception:
        logger.exception("获取查询历史失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/templates', methods=['GET'])
def get_query_templates():
    """获取查询模板"""
    try:
        templates = QueryTemplate.list_active()
        
        template_list = []
        for template in templates:
            template_dict = template.to_dict()
            template_list.append({
                'id': template_dict['template_id'],
                'name': template_dict['template_name'],
                'pattern': template_dict['intent_pattern'],
                'usage_count': template_dict['usage_count'],
                'description': template_dict.get('description', ''),
                'sql_template': template_dict.get('sql_template', ''),
                'parameters': template_dict.get('parameters') or [],
            })
        
        return jsonify({
            'success': True,
            'templates': template_list,
            'count': len(template_list)
        })
        
    except Exception:
        logger.exception("获取查询模板失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/templates', methods=['POST'])
def create_query_template():
    """创建查询模板"""
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'error': '请求数据为空'}), 400
        
        required_fields = ['template_id', 'template_name', 'sql_template']
        for field in required_fields:
            if not data.get(field):
                return jsonify({'error': f'缺少必要字段: {field}'}), 400

        # 模板 SQL 会被直接执行，写入前必须通过只读 SELECT 校验
        readonly_ok, readonly_error = validate_readonly_sql(data['sql_template'])
        if not readonly_ok:
            return jsonify({'error': f'模板SQL不合法: {readonly_error}'}), 400

        # 检查模板ID是否已存在
        existing_template = QueryTemplate.get_by_id(data['template_id'])
        if existing_template:
            return jsonify({'error': '模板ID已存在'}), 400
        
        template = QueryTemplate.create_template(
            template_id=data['template_id'],
            template_name=data['template_name'],
            intent_pattern=data.get('intent_pattern'),
            sql_template=data['sql_template'],
            parameters=data.get('parameters', {}),
            is_active=data.get('is_active', True)
        )
        
        return jsonify({
            'success': True,
            'message': '模板创建成功',
            'template': template.to_dict()
        })
        
    except Exception:
        logger.exception("创建查询模板失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/templates/<template_id>', methods=['PUT'])
def update_query_template(template_id):
    """更新查询模板"""
    try:
        template = QueryTemplate.get_by_id(template_id)
        if not template:
            return jsonify({'error': '模板不存在'}), 404
        
        data = request.get_json()
        if not data:
            return jsonify({'error': '请求数据为空'}), 400

        # 更新的模板 SQL 同样需要只读校验
        new_sql_template = data.get('sql_template', template.sql_template)
        readonly_ok, readonly_error = validate_readonly_sql(new_sql_template)
        if not readonly_ok:
            return jsonify({'error': f'模板SQL不合法: {readonly_error}'}), 400

        template = QueryTemplate.update_template_by_id(
            template_id,
            template_name=data.get('template_name', template.template_name),
            intent_pattern=data.get('intent_pattern', template.intent_pattern),
            sql_template=new_sql_template,
            parameters=data.get('parameters', template.parameters),
            is_active=data.get('is_active', template.is_active),
        )
        
        return jsonify({
            'success': True,
            'message': '模板更新成功',
            'template': template.to_dict()
        })
        
    except Exception:
        logger.exception("更新查询模板失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/templates/<template_id>', methods=['DELETE'])
def delete_query_template(template_id):
    """删除查询模板"""
    try:
        if not QueryTemplate.get_by_id(template_id):
            return jsonify({'error': '模板不存在'}), 404

        QueryTemplate.delete_template_by_id(template_id)
        
        return jsonify({
            'success': True,
            'message': '模板删除成功'
        })
        
    except Exception:
        logger.exception("删除查询模板失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/dictionary', methods=['GET'])
def get_business_dictionary():
    """获取业务词典（含 reference_only：区分"可直接查"与"仅口径参考"）"""
    try:
        from app.services import text2sql_semantics

        category = request.args.get('category')
        dict_list = text2sql_semantics.load_business_dictionary(category)

        return jsonify({
            'success': True,
            'dictionaries': dict_list,
            'count': len(dict_list)
        })
        
    except Exception:
        logger.exception("获取业务词典失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/dictionary', methods=['POST'])
def create_business_dictionary():
    """创建业务词典条目"""
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'error': '请求数据为空'}), 400
        
        required_fields = ['category', 'standard_term']
        for field in required_fields:
            if not data.get(field):
                return jsonify({'error': f'缺少必要字段: {field}'}), 400
        
        dictionary = BusinessDictionary.create_dictionary(
            category=data['category'],
            standard_term=data['standard_term'],
            synonyms=data.get('synonyms', []),
            description=data.get('description'),
            mapping_field=data.get('mapping_field'),
            mapping_table=data.get('mapping_table'),
            is_active=data.get('is_active', True)
        )
        
        return jsonify({
            'success': True,
            'message': '词典条目创建成功',
            'dictionary': dictionary.to_dict()
        })
        
    except Exception:
        logger.exception("创建业务词典失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/statistics', methods=['GET'])
def get_query_statistics():
    """获取查询统计信息"""
    try:
        # 总查询次数
        total_queries = QueryHistory.count_total()
        
        # 成功查询次数
        successful_queries = QueryHistory.count_successful()
        
        # 成功率
        success_rate = (successful_queries / total_queries * 100) if total_queries > 0 else 0
        
        # 平均执行时间
        avg_execution_time = QueryHistory.get_average_execution_time()
        
        # 最常用的意图
        intent_stats = QueryHistory.get_top_intents()
        
        # 最常用的模板
        template_stats = QueryHistory.get_top_templates()
        
        return jsonify({
            'success': True,
            'statistics': {
                'total_queries': total_queries,
                'successful_queries': successful_queries,
                'success_rate': round(success_rate, 2),
                'avg_execution_time': round(float(avg_execution_time), 3),
                'top_intents': [{'intent': intent, 'count': count} for intent, count in intent_stats],
                'top_templates': [{'template': template, 'count': count} for template, count in template_stats]
            }
        })
        
    except Exception:
        logger.exception("获取查询统计失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/validate', methods=['POST'])
def validate_query():
    """验证查询语句"""
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'error': '请求数据为空'}), 400
        
        user_query = data.get('query', '').strip()
        
        if not user_query:
            return jsonify({'error': '查询内容不能为空'}), 400
        
        # 只进行NLP解析和SQL生成，不执行查询
        engine = get_text2sql_engine()
        
        # 1. 自然语言理解
        intent_result = engine.nlp_processor.parse_intent(user_query)
        
        # 2. SQL生成
        sql_result = engine.sql_generator.generate_sql(intent_result)
        
        return jsonify({
            'success': True,
            'query': user_query,
            'intent': intent_result['intent'],
            'entities': intent_result['entities'],
            'sql_valid': sql_result['success'],
            'sql': sql_result.get('sql'),
            'sql_error': sql_result.get('error'),
            'explanation': sql_result.get('explanation')
        })
        
    except Exception:
        logger.exception("验证查询失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/export', methods=['POST'])
def export_query_result():
    """导出查询结果"""
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'error': '请求数据为空'}), 400
        
        query_data = data.get('data', [])
        export_format = data.get('format', 'csv').lower()
        
        if not query_data:
            return jsonify({'error': '没有数据可导出'}), 400
        
        if export_format not in ['csv', 'excel', 'json']:
            return jsonify({'error': '不支持的导出格式'}), 400
        
        # 这里可以实现具体的导出逻辑
        # 为了简化，现在只返回成功消息
        return jsonify({
            'success': True,
            'message': f'数据已准备导出为{export_format.upper()}格式',
            'record_count': len(query_data)
        })
        
    except Exception:
        logger.exception("导出查询结果失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/llm/status', methods=['GET'])
def get_llm_status():
    """获取大模型服务状态"""
    try:
        from app.services.llm_service import get_llm_service
        
        llm_service = get_llm_service()
        status = llm_service.check_service_status()
        
        return jsonify({
            'success': True,
            'status': status
        })
        
    except Exception:
        logger.exception("获取大模型状态失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


@text2sql_bp.route('/llm/test', methods=['POST'])
def test_llm_service():
    """测试大模型服务"""
    try:
        from app.services.llm_service import get_llm_service
        
        data = request.get_json()
        test_query = data.get('query', '找出收盘价大于100元的股票')
        
        llm_service = get_llm_service()
        
        # 构建测试上下文
        context = {
            'intent': {'name': 'stock_screening'},
            'entities': {'price': [100], 'comparison': 'greater_than'},
            'tables_info': {}
        }
        
        # 测试SQL生成
        result_sql = llm_service.enhance_sql_generation(test_query, context)
        
        if result_sql:
            return jsonify({
                'success': True,
                'test_query': test_query,
                'generated_sql': result_sql,
                'message': '大模型服务测试成功'
            })
        else:
            return jsonify({
                'success': False,
                'test_query': test_query,
                'message': '大模型服务测试失败'
            }), 400
        
    except Exception:
        logger.exception("测试大模型服务失败")
        return jsonify({'error': '服务器内部错误，请查看服务日志'}), 500


# 错误处理
@text2sql_bp.errorhandler(404)
def not_found(error):
    return jsonify({'error': '接口不存在'}), 404


@text2sql_bp.errorhandler(405)
def method_not_allowed(error):
    return jsonify({'error': '请求方法不允许'}), 405


@text2sql_bp.errorhandler(500)
def internal_error(error):
    return jsonify({'error': '服务器内部错误'}), 500 
