# 不固定 dockerfile frontend 镜像：国内网络/镜像源下 docker.io 拉取
# docker/dockerfile:1 常失败，而本文件未使用 frontend 专属语法。
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_* 会在构建期内联到客户端 bundle，必须通过 build args 注入
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_BASE_URL
ARG NEXT_PUBLIC_SSO_CLIENT_ID
ARG NEXT_PUBLIC_SSO_BASE_URL
ARG NEXT_PUBLIC_SSO_REDIRECT_URI
ARG NEXT_PUBLIC_SSO_SCOPES
ARG NEXT_PUBLIC_ALI_OSS_REGION
ARG NEXT_PUBLIC_GA_ID
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL \
    NEXT_PUBLIC_SSO_CLIENT_ID=$NEXT_PUBLIC_SSO_CLIENT_ID \
    NEXT_PUBLIC_SSO_BASE_URL=$NEXT_PUBLIC_SSO_BASE_URL \
    NEXT_PUBLIC_SSO_REDIRECT_URI=$NEXT_PUBLIC_SSO_REDIRECT_URI \
    NEXT_PUBLIC_SSO_SCOPES=$NEXT_PUBLIC_SSO_SCOPES \
    NEXT_PUBLIC_ALI_OSS_REGION=$NEXT_PUBLIC_ALI_OSS_REGION \
    NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID
RUN npx prisma generate
RUN npm run build

# 生产迁移镜像：复用完整依赖中的 Prisma CLI；由 docker-compose 的 migrate 服务一次性执行
FROM node:22-alpine AS migrator
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
# 服务端证书海报（sharp/SVG）需要中文字体
RUN apk add --no-cache font-noto-cjk \
    && addgroup -S nodejs -g 1001 && adduser -S nextjs -u 1001

# postbuild 已把 public/、.next/static 复制进 standalone
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
# 上传目录必须是真实目录：
# copy-standalone-assets.js 为宿主机部署创建的是相对软链接（../../../public/uploads），
# Docker 把 standalone 展平到 /app 后该链接会解析到 /public/uploads，导致上传失败。
# 容器内改用真实目录，配合 compose 的 ./public/uploads:/app/public/uploads 持久化。
RUN rm -rf /app/public/uploads \
    && mkdir -p /app/public/uploads \
    && chown -R nextjs:nodejs /app/public

USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
