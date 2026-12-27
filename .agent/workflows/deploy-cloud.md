---
description: 云服务器部署指南 (PostgreSQL + PM2 + Nginx)
---

# 云服务器部署指南

本项目部署在**云服务器**上，使用 PM2 常驻进程管理，不再使用 Vercel / Supabase。

## 部署架构

- **应用服务**: Next.js standalone + PM2 fork 模式（单实例）
- **数据库**: PostgreSQL（云数据库或本地安装）
- **文件存储**: 阿里云 OSS（推荐）或本地磁盘
- **定时任务**: Linux Crontab（替代 Vercel Cron）
- **反向代理**: Nginx

## 环境要求

- Node.js 22.12+（`package.json` engines 为 `>=22.12 <25`）
- PostgreSQL 14+
- PM2 (`npm install -g pm2`)
- Nginx（生产环境推荐）

## 本地开发

本地开发同样使用 PostgreSQL（项目已移除 SQLite 支持）：可用 `docker compose up -d postgres` 启动数据库，再执行 `node scripts/prepare-production.js` 之外的开发初始化（`npx prisma migrate deploy` + `npx prisma generate`）。

```bash
npm install
npx prisma migrate deploy
npx prisma generate
npm run dev
```

## 生产部署

### 1. 环境变量配置

创建 `.env.production` 文件，配置以下环境变量：

| 变量名 | 必填 | 说明 |
|--------|------|------|
| `DATABASE_URL` | ✅ | PostgreSQL 连接字符串 |
| `DIRECT_URL` | ❌ | 迁移用直连地址（缺省用 `DATABASE_URL`） |
| `JWT_SECRET` | ✅ | 本地会话/CSRF 签名密钥（≥32 字符） |
| `ADMIN_SESSION_SECRET` | ✅ | 管理员会话密钥（≥32 字符） |
| `IP_HASH_SALT` | ✅ | IP 哈希盐（≥32 字符） |
| `CRON_SECRET` | ✅ | Cron/百度推送安全密钥 |
| `TRUSTED_PROXY_HOPS` | ✅ | 可信代理跳数（Nginx 单层=1，Cloudflare+Nginx=2） |
| `NEXT_PUBLIC_SITE_URL` | ✅ | 公网地址（如 `https://smart.nihplod.cn`） |
| `QWEN_API_KEY` / `DEEPSEEK_API_KEY` | ✅（至少一个） | AI 服务 Key |
| `OFFICIAL_API_URL` | ✅ | 官网 API 地址（如 `https://nihplod.cn`） |
| `SSO_CLIENT_SECRET` | ✅ | 主站 SSO Confidential Client 密钥 |
| `SSO_WEBHOOK_SECRET` | ✅ | 主站账号状态 webhook 签名密钥 |
| `INTERNAL_API_KEYS` | ✅ | 主站内部 API 多密钥 JSON（`project=advisor`） |
| `ADMIN_SSO_*` | ✅（启用 Admin SSO 时） | 主站管理员 SSO 配置 |
| `ALI_OSS_REGION` / `ALI_OSS_BUCKET` | ❌ | 阿里云 OSS 配置 |
| `ALI_OSS_ACCESS_KEY_ID` / `ALI_OSS_ACCESS_KEY_SECRET` | ❌ | 阿里云 OSS 凭证 |
| `WECHAT_TOKEN` | ❌ | 微信公众号服务器验证 Token |
| `REDIS_URL` | ❌ | 多实例共享限流/防重放/撤销状态；未配置仅支持单实例 |

### 2. 构建与启动

```bash
# 安装依赖
npm install

# 准备生产环境（验证变量 + 生成客户端 + 应用迁移）
node scripts/prepare-production.js

# 构建
npm run build

# 使用 PM2 启动
pm2 start ecosystem.config.js

# 保存 PM2 配置（开机自启）
pm2 save
pm2 startup
```

> Docker 部署：`docker compose --env-file .env.production up -d --build`。
> compose 会先运行一次性 `migrate` 服务执行 `prisma migrate deploy`，再启动 app。
> 容器内数据库默认连接内置 `postgres` 服务（必须提供 `POSTGRES_PASSWORD`）；如使用外部数据库，
> 请设置 `COMPOSE_DATABASE_URL` / `COMPOSE_DIRECT_URL`，不要只改 `.env.production` 里的
> `DATABASE_URL`（Compose 插值会优先读取它，localhost 地址在容器内不可达）。

### 3. Nginx 反向代理配置

```nginx
server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    # 人脸/凭证上传接口允许 10MB；AI 分析最长约 100s，必须放宽 Nginx 默认超时。
    # 注意：这两个值小于接口上限会导致正常上传 413 或分析 504。
    client_max_body_size 15m;
    proxy_read_timeout 120s;
    proxy_send_timeout 120s;

    location / {
        proxy_pass http://127.0.0.1:3002;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_cache_bypass $http_upgrade;
    }

    # 压缩与缓存校验：
    # - 静态资源由 Next 设置 Cache-Control（/_next/static、/images、/fonts、/models、/mp-assets 均为 immutable 1 年）；
    #   反向代理/CDN 不要覆盖这些响应头，并建议开启 gzip 或 Brotli 模块（避免重复压缩，确认只有一个 Content-Encoding）。
    # - 若使用 Brotli 模块，可把下方 gzip_* 换成 brotli on / brotli_comp_level 5 / brotli_types ...。
    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/javascript application/json application/xml image/svg+xml application/manifest+json;

    # 上线后验证示例：
    # curl -sI https://smart.nihplod.cn/fonts/han-sans/<hash>.woff2 | egrep -i 'cache-control|content-encoding|content-type'
    # curl -sI https://smart.nihplod.cn/mp-assets/icons/star-gold.png | egrep -i 'cache-control|content-type'

    # 人脸/游客上传禁止走公网文件服务，避免生物特征照片被直接访问和 CDN 缓存
    location /uploads/guest/ {
        return 404;
        add_header Cache-Control "no-store" always;
    }

    location /api/file/guest/ {
        return 404;
    }

    location /uploads/ {
        alias /path/to/your/project/public/uploads/;
        expires 30d;
        add_header Cache-Control "public, immutable";
    }
}
```

### 4. 定时任务配置（Crontab）

替代 Vercel Cron，使用 Linux Crontab：

```bash
# 编辑 crontab
crontab -e
```

添加以下内容（将 `YOUR_CRON_SECRET` 和域名替换为实际值）：

```cron
# 数据清理（每 30 分钟）
*/30 * * * * cd /path/to/your/project && /usr/bin/node scripts/run-cron.js /api/cron/data-cleanup >> /var/log/skin-advisor/cron-cleanup.log 2>&1

# SSO 撤销重试（每 5 分钟；失败会返回 503，必须配置告警）
*/5 * * * * cd /path/to/your/project && /usr/bin/node scripts/run-cron.js /api/cron/sso-revocation >> /var/log/skin-advisor/cron-sso-revocation.log 2>&1

# 主站管理员状态同步（每 5 分钟）
*/5 * * * * cd /path/to/your/project && /usr/bin/node scripts/run-cron.js /api/cron/admin-sso-sync >> /var/log/skin-advisor/cron-admin-sso-sync.log 2>&1

# AI 预算/熔断/孤儿预占告警（每 10 分钟）
*/10 * * * * cd /path/to/your/project && /usr/bin/node scripts/run-cron.js /api/cron/ai-alerts >> /var/log/skin-advisor/cron-ai-alerts.log 2>&1

# 报告与生命周期通知补偿（每分钟）
* * * * * cd /path/to/your/project && /usr/bin/flock -n /tmp/skin-notifications.lock /usr/local/bin/node scripts/run-cron.js /api/cron/notifications >> /var/log/skin-advisor/cron-notifications.log 2>&1
```

> Cron 端点只接受 `Authorization: Bearer <CRON_SECRET>`（proxy 层强制），不要再使用旧的 `?secret=` 查询参数；`scripts/run-cron.js` 会自动从 `.env.production` 读取 `CRON_SECRET`。

创建日志目录：

```bash
sudo mkdir -p /var/log/skin-advisor
sudo chown $(whoami):$(whoami) /var/log/skin-advisor
```

## 注意事项

1. **未配置 Redis 时 PM2 必须使用 fork 模式 + 单实例**（`instances: 1, exec_mode: 'fork'`）。水平扩容前必须配置 `REDIS_URL`，共享限流、SSO 防重放、撤销状态和刷新协调。
2. **生产环境必须使用 PostgreSQL**，SQLite 仅用于本地开发。
3. **图片存储推荐使用阿里云 OSS**。如果使用本地存储，确保 `public/uploads` 目录有持久化存储（云服务器本地磁盘即可）。
4. **Redis 故障策略**：配置 `REDIS_URL` 后，安全敏感操作在 Redis 不可用时 fail-closed，不会退回实例内存。
5. **SSL 证书**：生产环境必须使用 HTTPS，确保证书有效。
