# 部署指南

## 1. 当前部署目标

当前仓库支持研究型和管理型能力部署，不包含：

- 实盘交易系统
- 实时行情接入开发
- 生产级风控闭环

## 2. 推荐部署方式

优先使用 Docker Compose 启动以下服务：

- `web`: Flask Web 服务
- `worker`: Celery Worker
- `sqlite`: 本地轻量数据库文件
- `redis`: Redis 7

## 3. 启动步骤

```bash
cp .env.example .env
docker compose up --build
```

默认访问地址：

- Web: `http://localhost:5000`

## 4. 关键环境变量

- `DB_PATH`
- `SQLITE_PATH`
- `REDIS_HOST`
- `REDIS_PORT`
- `DATA_JOB_EXECUTION_MODE`
- `TUSHARE_TOKEN`

## 5. 开发环境与队列模式

单进程开发模式：

```bash
python run.py
```

队列模式：

```bash
export DATA_JOB_EXECUTION_MODE=celery
celery -A app.celery_app.celery worker -l info -P solo
python run.py
```

## 6. 当前限制

- 新增模型尚未接入正式迁移工具
- 若依赖完整测试，请补齐 Flask 和数据库相关依赖
- 报告订阅当前默认采用本地分发记录，不依赖外部短信/邮件网关
- 若切换到 Parquet 目录存储，请确保文件目录具备持久化挂载
