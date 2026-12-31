import { registerInstance, unregisterInstance, stopHeartbeat } from './instance-check';
import prisma from './prisma';
import { logger } from './logger';
import { sendAlert } from './alerting';

export async function initNode() {
    logger.info('[init] Application starting...');

    // 注册实例检测（心跳 + 优雅关闭）
    try {
        await registerInstance();
    } catch (e) {
        logger.warn('[init] Instance check registration failed', { error: String(e) });
    }

    // 统一的优雅关闭处理（合并为单个 handler，避免竞态）
    const gracefulShutdown = async (signal: string) => {
        logger.info(`[init] ${signal} received, shutting down gracefully...`);
        try {
            stopHeartbeat();
            await unregisterInstance();
        } catch (e) {
            logger.warn('[init] Instance unregister failed', { error: String(e) });
        }
        // 留出短暂窗口让在途请求收尾；PM2 的 kill_timeout=15s 仍会在超时后强制结束
        await new Promise((resolve) => setTimeout(resolve, 2000));
        try {
            await prisma.$disconnect();
            logger.info('[init] Prisma disconnected');
        } catch (e) {
            logger.warn('[init] Prisma disconnect failed', { error: String(e) });
        }
        process.exit(0);
    };

    process.on('SIGTERM', () => { gracefulShutdown('SIGTERM'); });
    process.on('SIGINT', () => { gracefulShutdown('SIGINT'); });

    // 兜底未处理异常 / Promise 拒绝：Node 22 默认会因 unhandledRejection 退出进程，
    // 进程重启期间边缘会返回 Cloudflare 520；这里记录日志并告警，不让单个后台任务异常拖垮整站。
    const reportProcessError = (kind: string, err: unknown) => {
        const detail = err instanceof Error ? (err.stack || err.message) : String(err);
        try {
            logger.error(`[process] ${kind}`, { error: detail.slice(0, 1500) });
        } catch {
            /* ignore logging failure */
        }
        try {
            void sendAlert({
                key: `process-${kind}`,
                level: 'error',
                title: `服务进程异常：${kind}`,
                message: detail.slice(0, 800),
            });
        } catch {
            /* ignore alert failure */
        }
    };
    process.on('unhandledRejection', (reason) => reportProcessError('unhandledRejection', reason));
    process.on('uncaughtException', (error) => reportProcessError('uncaughtException', error));

    logger.info('[init] Node initialization complete');
}
