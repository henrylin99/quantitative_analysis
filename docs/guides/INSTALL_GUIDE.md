# 多因子选股系统安装指南

本文件是**依赖与安装问题的排查手册**。第一次安装、需要从零一步步操作，请先看仓库根目录的 [从零安装指南（INSTALL.md）](../../INSTALL.md)；服务器上线见 [部署指南](DEPLOYMENT_GUIDE.md)。

## 1. 环境要求

- Python **3.10 – 3.12**（CI 与 Docker 镜像用 3.11）
- Node.js 22 LTS（仅 React 前端需要，只用 API 可跳过）
- 不需要 MySQL、Redis；默认 SQLite + Parquet，克隆即可运行
- 强烈建议使用虚拟环境，避免包冲突

## 2. 三份依赖文件怎么选

| 文件 | 用途 | 说明 |
|------|------|------|
| `requirements.txt` | 日常使用 | Web 框架、数据处理、机器学习、组合优化、行情数据源（tushare / baostock / pytdx / akshare） |
| `requirements_minimal.txt` | 最小化版本 | 只保留 Web、数据处理、scikit-learn、组合优化与 gunicorn，**不含** xgboost / lightgbm 和行情数据源 |
| `requirements-dev.txt` | 跑测试 | 在最小集之上加 pytest 与 weasyprint，CI 与本地 pytest 用这一份 |

```bash
# 日常使用
pip install -r requirements.txt

# 最小化版本
pip install -r requirements_minimal.txt

# 要跑 pytest
pip install -r requirements-dev.txt
```

国内网络慢时加镜像源：

```bash
pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple/
```

### 功能对比

| 功能模块 | 最小化版本 | 可选增强版本（`requirements.txt`） |
|---------|-----------|----------|
| Web 界面 / REST API | ✅ | ✅ |
| 数据处理（pandas / parquet） | ✅ | ✅ |
| 基础因子计算 | ✅ | ✅ |
| 机器学习（scikit-learn） | ✅ | ✅ |
| 机器学习（XGBoost / LightGBM 模型） | ❌ | ✅ |
| 组合优化（cvxpy） | ✅ | ✅ |
| 行情数据同步（tushare / baostock / pytdx / akshare） | ❌ | ✅ |
| 回测验证 | ✅ | ✅ |

说明：

- XGBoost / LightGBM 在 `app/services/ml_models.py` 里是模块顶层导入，最小集下多因子模型相关功能不可用；`run_system.py` 的依赖检查也会把它们列为缺失。
- 行情数据源相关的 token 在 `.env` 里配置（`cp .env.example .env` 后按需填写）。

## 3. 配置与启动

```bash
cp .env.example .env
```

`.env` 里按需填写的常用项：

- `TUSHARE_TOKEN`：tushare 数据源 token
- `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`：AI 工作台与 Text2SQL 用的大模型（OpenAI 兼容接口，本地 Ollama 可不填 Key）
- `API_AUTH_TOKEN`：设置后所有 `/api/*` 请求必须携带 `X-API-Token` 头或 `Authorization: Bearer <token>`；本机单人使用可留空
- `SQLITE_DATABASE_PATH`：SQLite 路径。**服务器上请写绝对路径**，相对路径会被拼到 Flask 的 instance 目录下

启动：

```bash
# 终端 1：后端 API + SocketIO（端口 5000）
python run.py

# 终端 2：React 前端开发服务器（端口 5173）
cd frontend && npm install && npm run dev
```

也可以一键启停（前端默认端口 5180）：

```bash
scripts/dev_server.sh start          # macOS / Linux
scripts/dev_server.ps1 start         # Windows（或 scripts/dev_server.bat）
```

访问地址：

- React 界面：http://localhost:5173 （`dev_server` 方式为 5180）
- Flask 页面 / API：http://localhost:5000 、http://localhost:5000/api

`run_system.py` 是**初始化与诊断工具**（检查依赖、校验数据库、补建基础表），不是日常启动入口：

```bash
python run_system.py
```

## 4. 推荐安装流程

### 新用户（快速体验）
1. 按 [INSTALL.md](../../INSTALL.md) 装好 Python 与 Node.js
2. `pip install -r requirements.txt`
3. `python run.py` + `cd frontend && npm run dev`
4. 在网页的数据初始化入口下载数据，再体验因子计算与回测

### 开发调试（按需启用增强能力）
1. 创建虚拟环境，安装最小集：`pip install -r requirements_minimal.txt`
2. 跑测试：`pip install -r requirements-dev.txt`
3. 需要多因子模型时再单独装：`pip install xgboost lightgbm`
4. 需要同步行情时再装数据源：`pip install tushare baostock pytdx akshare`，或直接改装 `requirements.txt`
5. 运行系统：`python run.py`
6. 网络不稳、整份文件装不下来时，可逐包尝试安装核心依赖包（Flask、SQLAlchemy、pandas、numpy、pyarrow、scikit-learn、scipy、loguru、requests），装好后再补其余的

### 部署环境（补齐能力后再使用）
1. 使用独立虚拟环境，Python 3.11 或 3.12
2. 安装完整依赖：`pip install -r requirements.txt`
3. 另装 `requirements.txt` 缺的运行依赖：`pip install "gunicorn==22.0.0" "yfinance>=1.8.0"`（港美股行情同步用到 yfinance；gunicorn 22.x 才带 eventlet worker）
4. `.env` 里设置 `API_AUTH_TOKEN`（不少于 16 位随机串）、具体来源的 `CORS_ORIGINS`、绝对路径的 `SQLITE_DATABASE_PATH`
5. 由 nginx 反向代理前端静态页面与 `/api`，浏览器直连时由代理注入 Token

详细步骤见 [部署指南](DEPLOYMENT_GUIDE.md)。

## 5. 常见问题解决

### 1. TA-Lib 安装失败
系统已移除对 TA-Lib 的依赖，技术指标用纯 pandas 实现，无需安装。

### 2. empyrical / quantlib 安装失败
系统已移除对 empyrical 的依赖，性能指标由内置实现计算，无需安装。

### 3. numexpr 相关问题
系统不直接依赖 numexpr，使用标准的 pandas / numpy 操作。

### 4. 启动报错提示缺少 eventlet
```
ModuleNotFoundError: No module named 'eventlet'
```
执行 `pip install eventlet`。

### 5. scikit-learn 明明装了却被 `run_system.py` 报缺失
这是旧版检查逻辑的问题，已修复（pip 包名 `scikit-learn` 与 import 名 `sklearn` 不一致）。仍遇到时请更新到最新代码后再跑一次 `python run_system.py`。

### 6. cvxpy 安装失败
cvxpy 在部分平台需要编译器：
```bash
# macOS
brew install gcc

# Ubuntu / Debian
sudo apt-get install build-essential

pip install cvxpy
```

### 7. 跑 pytest 时报告导出相关报错
`requirements-dev.txt` 里的 weasyprint 需要系统级 pango（macOS `brew install pango`；Debian `apt install libpango-1.0-0 libpangocairo-1.0-0`）。缺失时报告导出会自动降级为 HTML。

### 8. 后端起了但页面拿不到数据
检查 `.env` 是否设置了 `API_AUTH_TOKEN`；设置了就必须带 Token 访问 `/api/*`。

## 6. 容器化启动（可选）

仓库提供 `Dockerfile`、`docker-compose.yml`：

```bash
cp .env.example .env
docker compose up --build
```

默认只启动 Web 单容器，SQLite 与 parquet 都是本地文件。

## 7. 获取帮助

1. 查看 `logs/` 下的错误日志
2. 用 `python run_system.py` 做一次依赖与数据库诊断
3. 对照上面的表格确认出问题的功能依赖哪一档
4. 仍无法解决时提交 Issue，附上 Python 版本、操作系统和完整报错
