# 部署指南

依赖安装问题见 [安装指南](INSTALL_GUIDE.md)，从零上手的完整步骤见根目录的 [INSTALL.md](../../INSTALL.md)。

## 1. 定位

本仓库部署的是研究型和管理型能力，不包含：

- 实盘交易系统（不接券商 API、不下单；模拟盘只做本地记录）
- 生产级风控闭环

## 2. 运行架构

单进程部署即可，**不需要 MySQL、Redis、Celery broker**：

- 数据库：SQLite 单文件
- 行情与因子：本地 parquet 文件（`data/`）
- 后台任务（数据同步、因子计算、回测）：进程内本地执行；`app.celery_app` 只是保留的注册表，`task.delay()` 等价于同步调用
- Web：gunicorn + eventlet worker（支撑 WebSocket 与 AI 工作台的流式输出），单 worker
- 前端：React 构建后的静态文件，由 nginx 托管

## 3. 关键环境变量

| 变量 | 说明 |
|------|------|
| `FLASK_ENV` | 设为 `production`，启动前会强制校验下面三项 |
| `SECRET_KEY` | 必填，不能是示例值（`change-this-secret` / `dev` / `production`） |
| `CORS_ORIGINS` | 必填，具体来源（如 `https://your-domain.com`）；留空或 `*` 会被拒绝 |
| `API_AUTH_TOKEN` | 必填，至少 16 位随机串；设置后所有 `/api/*` 请求必须携带 |
| `SQLITE_DATABASE_PATH` | **必须写绝对路径**（见第 7 节第 1 条） |
| `DATA_DIR` | parquet 数据目录 |
| `DATA_JOB_EXECUTION_MODE` | 保留变量，现只有 `inline` 一种模式 |
| `SOCKETIO_ASYNC_MODE` | 设为 `eventlet`，`run.py` 会先 monkey_patch 再导入应用 |
| `TUSHARE_TOKEN` / `FUYAO_API_KEY` | 数据源 token，按需 |
| `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL` | AI 工作台用，可之后在设置页在线填写 |

生成随机串：

```bash
python3 -c "import secrets; print(secrets.token_hex(32))"   # SECRET_KEY
python3 -c "import secrets; print(secrets.token_hex(20))"   # API_AUTH_TOKEN
```

## 4. 方式一：Docker Compose

```bash
cp .env.example .env
# 编辑 .env：至少填 SECRET_KEY、CORS_ORIGINS、API_AUTH_TOKEN，否则 production 校验会拒绝启动
docker compose up --build
```

- 只启动一个 `web` 容器，监听 5000 端口，镜像内用 gunicorn + eventlet 启动
- `./data` 与 `./instance` 挂载到容器，数据留在宿主机
- 镜像按 `requirements_minimal.txt` 安装依赖：不含 xgboost / lightgbm 与行情数据源，多因子模型训练和行情同步在容器内不可用；需要这些功能请用方式二
- 容器前同样建议加一层 nginx 反向代理并注入 Token（见第 5.6 节）

## 5. 方式二：裸机 / 云服务器（推荐）

适用 Ubuntu 22.04 / 24.04、Debian，Python 3.11 或 3.12。

### 5.1 系统软件

```bash
sudo apt-get update
sudo apt-get install -y python3-venv python3-pip nginx
```

### 5.2 上传代码

在本地构建前端后同步到服务器（示例目录 `/opt/quantitative_analysis`）：

```bash
cd frontend && npm run build && cd ..
rsync -az --delete \
  --exclude .git --exclude .venv --exclude node_modules \
  --exclude __pycache__ --exclude .pytest_cache \
  --exclude /data/ --exclude /logs/ --exclude /.env \
  --exclude '*.sqlite3' --exclude '*.sqlite3-wal' --exclude '*.sqlite3-shm' \
  ./ <USER>@<SERVER>:/opt/quantitative_analysis/
```

`models/` 目录要一并带上，缺失时机器学习相关功能会报错。

### 5.3 Python 依赖

```bash
cd /opt/quantitative_analysis
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt "gunicorn==22.0.0" "yfinance>=1.8.0"
```

- `requirements.txt` 里没有 gunicorn 和 yfinance，而代码启动时会导入它们，必须另装
- gunicorn 固定 22.x：23 起移除了 eventlet worker

### 5.4 `.env`

先建目录再写配置，权限设为 600：

```bash
mkdir -p logs instance && chmod 600 .env
```

```
FLASK_ENV=production
DEBUG=False
SECRET_KEY=<生成的随机串>
SQLITE_DATABASE_PATH=/opt/quantitative_analysis/instance/stock_cursor.sqlite3
DATA_SOURCE=parquet
DATA_JOB_EXECUTION_MODE=inline
API_AUTH_TOKEN=<生成的随机串>
CORS_ORIGINS=http://<SERVER_IP或域名>:8000
```

### 5.5 systemd

`/etc/systemd/system/quant-backend.service`：

```ini
[Unit]
Description=Quant backend (gunicorn eventlet :8001)
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/quantitative_analysis
Environment=SOCKETIO_ASYNC_MODE=eventlet
Environment=PYTHONUNBUFFERED=1
ExecStart=/opt/quantitative_analysis/.venv/bin/gunicorn -k eventlet -w 1 -b 127.0.0.1:8001 --timeout 300 --access-logfile /opt/quantitative_analysis/logs/gunicorn-access.log --error-logfile /opt/quantitative_analysis/logs/gunicorn-error.log run:app
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

后端只绑 `127.0.0.1:8001`，由 nginx 对外提供 8000 端口。

### 5.6 nginx

`/etc/nginx/sites-available/quant`：

```nginx
server {
    listen 8000;
    server_name _;

    root /opt/quantitative_analysis/frontend/dist;
    index index.html;
    client_max_body_size 100m;

    location /api/ {
        proxy_pass http://127.0.0.1:8001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-API-Token <与 .env 中相同的 Token>;
        proxy_buffering off;
        proxy_read_timeout 600s;
        proxy_send_timeout 600s;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:8001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-API-Token <与 .env 中相同的 Token>;
        proxy_read_timeout 300s;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/quant /etc/nginx/sites-enabled/quant
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
```

要点：

- `X-API-Token` 由 nginx 注入，浏览器端不需要知道 Token；`.env` 里的 Token 与这里必须一致
- `proxy_buffering off` 让 AI 工作台的流式回复不被缓冲卡住
- `try_files ... /index.html` 兜住 React 单页应用的前端路由

### 5.7 启动与验证

```bash
sudo systemctl daemon-reload
sudo systemctl enable quant-backend nginx
sudo systemctl restart nginx
sudo systemctl start quant-backend
```

逐项检查：

```bash
# 1. 后端带 Token：应为 200
curl -s -o /dev/null -w '%{http_code}\n' -H "X-API-Token: <TOKEN>" http://127.0.0.1:8001/api/data-jobs/jobs
# 2. 后端不带 Token：应为 401（门禁生效）
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8001/api/data-jobs/jobs
# 3. 经 nginx 访问页面与 API（无需手动带 Token）：均应为 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8000/api/data-jobs/jobs
# 4. SQLite 文件已创建
ls instance/*.sqlite3
# 5. 启动日志里没有建表失败
grep -c '启动建 SQLite 表失败' logs/gunicorn-error.log
```

最后从外网访问 `http://<SERVER_IP>:8000/`，确认安全组 / 防火墙已放行该端口。

### 5.8 更新版本

```bash
# 本地：重新构建前端并 rsync（同 5.2）
# 服务器：
cd /opt/quantitative_analysis && .venv/bin/pip install -r requirements.txt
sudo systemctl restart quant-backend
```

## 6. 当前限制

- 没有数据库迁移工具：启动时会自动建出缺失的表，但不会给已有的表加列，也不做历史数据迁移
- 报告订阅的分发渠道参数取自本地 `data/alerts/push_config.json`，不内置短信 / 邮件网关
- 容器镜像用的是最小依赖集，功能少于裸机部署

## 7. 常见问题

1. **页面能打开但数据库相关功能全空、日志有「启动建 SQLite 表失败」**
   `SQLITE_DATABASE_PATH` 写了相对路径。Flask-SQLAlchemy 3.x 会把相对路径拼到应用的 instance 目录下，导致目录不存在而静默失败。改成绝对路径并重启。

2. **启动即报 CORS / SECRET_KEY / API_AUTH_TOKEN 校验失败**
   `FLASK_ENV=production` 下这三项必填且不能用示例值，按第 3 节填写。

3. **启动报缺少 eventlet 或 gunicorn worker 报错**
   确认装的是 `gunicorn==22.0.0`，并在 systemd 单元里设置了 `SOCKETIO_ASYNC_MODE=eventlet`。

4. **前端所有请求 401**
   nginx 配置里的 `X-API-Token` 与 `.env` 不一致，改一处要同步另一处，然后 `nginx -s reload`。

5. **AI 工作台回复不流式、或长任务被中断**
   检查 `/api/` 的 `proxy_buffering off` 与 `proxy_read_timeout`。

6. **AI 工作台提示未配置模型**
   `.env` 填 `LLM_API_KEY` / `LLM_BASE_URL` / `LLM_MODEL`，或在设置页在线填写。
