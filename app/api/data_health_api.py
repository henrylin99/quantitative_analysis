"""数据健康度 API：统一的数据新鲜度/覆盖率/任务状态出口。

- GET /api/data-health           完整健康度（各数据集 as-of、状态、说明 + 宽表状态 + 任务状态）
- GET /api/data-health/summary   状态条精简视图（一句话状态 + 需要关注的项）

两个端点都是只读 GET，不写任何数据；读取同样受全局 API_AUTH_TOKEN 门禁保护
（/api/* before_request，见 app/__init__.py）。
"""

import logging

from flask import Blueprint, jsonify

from app.services import data_health_service

logger = logging.getLogger(__name__)

data_health_bp = Blueprint('data_health', __name__, url_prefix='/api/data-health')


def _ok(data):
    return jsonify({'code': 200, 'message': '成功', 'data': data})


def _error(message: str, code: int = 400):
    return jsonify({'code': code, 'message': message, 'data': None}), code


@data_health_bp.route('', methods=['GET'])
def get_data_health():
    try:
        return _ok(data_health_service.get_data_health())
    except Exception:
        logger.exception('读取数据健康度失败')
        return _error('服务器内部错误，请查看服务日志', 500)


@data_health_bp.route('/summary', methods=['GET'])
def get_data_health_summary():
    try:
        return _ok(data_health_service.get_health_status_bar())
    except Exception:
        logger.exception('读取数据健康度摘要失败')
        return _error('服务器内部错误，请查看服务日志', 500)
