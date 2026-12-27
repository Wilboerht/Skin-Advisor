#!/usr/bin/env node
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env.production') });

const DEFAULT_TIMEOUT_MS = 100_000;

function timeoutFromEnv() {
    const value = Number(process.env.CRON_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
    return Number.isFinite(value) && value > 0
        ? Math.min(300_000, Math.max(1000, Math.floor(value)))
        : DEFAULT_TIMEOUT_MS;
}

async function runCron(path, options = {}) {
    if (typeof path !== 'string' || !path.startsWith('/api/')) {
        throw new Error('Usage: node scripts/run-cron.js /api/cron/<task>');
    }
    const secret = options.secret ?? process.env.CRON_SECRET;
    const configuredBaseUrl = options.baseUrl
        ?? process.env.CRON_BASE_URL
        ?? process.env.NEXT_PUBLIC_SITE_URL;
    if (!secret) throw new Error('[Cron] CRON_SECRET environment variable is not set');
    if (!configuredBaseUrl) {
        throw new Error('[Cron] CRON_BASE_URL or NEXT_PUBLIC_SITE_URL environment variable is not set');
    }

    const baseUrl = configuredBaseUrl.replace(/\/+$/, '');
    const timeoutMs = options.timeoutMs ?? timeoutFromEnv();
    const url = `${baseUrl}${path}`;
    const startTime = Date.now();

    try {
        const res = await fetch(url, {
            headers: { Authorization: `Bearer ${secret}` },
            signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await res.json().catch(() => ({}));
        const duration = Date.now() - startTime;
        console.log(`[${new Date().toISOString()}] ${path} (${duration}ms):`, JSON.stringify(data));
        if (!res.ok) throw new Error(`[Cron] ${path} returned HTTP ${res.status}`);
        return data;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`[${new Date().toISOString()}] ${path} failed: ${message}`);
    }
}

async function main() {
    try {
        await runCron(process.argv[2]);
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    }
}

if (require.main === module) {
    void main();
}

module.exports = { runCron };
