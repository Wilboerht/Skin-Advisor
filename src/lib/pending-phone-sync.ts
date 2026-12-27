import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { decodeSharedSecret, encodeSharedSecret } from "@/lib/shared-crypto";

const PENDING_PHONE_KEY_PREFIX = "pending_phone_sync:";
const PHONE_RE = /^1[3-9]\d{9}$/;
const PHONE_SECRET_PURPOSE = "pending-phone-sync";

function keyFor(userId: string): string {
    return `${PENDING_PHONE_KEY_PREFIX}${userId}`;
}

function settingStoreAvailable(): boolean {
    const store = (prisma as unknown as { setting?: { upsert?: unknown; findUnique?: unknown; deleteMany?: unknown } }).setting;
    return Boolean(store?.upsert && store?.findUnique && store?.deleteMany);
}

function encryptPhone(phone: string): string | null {
    try {
        return encodeSharedSecret({ phone }, PHONE_SECRET_PURPOSE);
    } catch (error) {
        logger.warn("[PendingPhoneSync] 加密待同步手机号失败（请检查 JWT_SECRET）", {
            error: String(error),
        });
        return null;
    }
}

function decryptPhone(encrypted: string): string | null {
    try {
        const parsed = decodeSharedSecret<{ phone?: unknown }>(encrypted, PHONE_SECRET_PURPOSE);
        return typeof parsed?.phone === "string" && PHONE_RE.test(parsed.phone) ? parsed.phone : null;
    } catch {
        return null;
    }
}

/** 本地用户尚未创建时暂存主站 profile webhook 下发的真实手机号，待首登建号时回填（AES-GCM 加密存储） */
export async function storePendingPhone(userId: string, phone: string): Promise<void> {
    if (!PHONE_RE.test(phone) || !settingStoreAvailable()) return;
    const encrypted = encryptPhone(phone);
    if (!encrypted) return; // 无加密能力时宁可不暂存，避免明文手机号落库
    try {
        await prisma.setting.upsert({
            where: { key: keyFor(userId) },
            create: { key: keyFor(userId), value: { encrypted } },
            update: { value: { encrypted } },
        });
    } catch (error) {
        logger.warn("[PendingPhoneSync] 暂存待同步手机号失败", {
            userId,
            error: String(error),
        });
    }
}

export async function getPendingPhone(userId: string): Promise<string | null> {
    if (!settingStoreAvailable()) return null;
    try {
        const row = await prisma.setting.findUnique({ where: { key: keyFor(userId) } });
        const value = row?.value as { encrypted?: unknown; phone?: unknown } | null;
        if (!value) return null;
        if (typeof value.encrypted === "string") {
            return decryptPhone(value.encrypted);
        }
        // 兼容升级前已落库的明文暂存行：读取成功后尽力原地加密迁移，读取逻辑不受影响
        if (typeof value.phone === "string" && PHONE_RE.test(value.phone)) {
            const encrypted = encryptPhone(value.phone);
            if (encrypted) {
                await prisma.setting
                    .upsert({
                        where: { key: keyFor(userId) },
                        create: { key: keyFor(userId), value: { encrypted } },
                        update: { value: { encrypted } },
                    })
                    .catch(() => undefined);
            }
            return value.phone;
        }
        return null;
    } catch {
        return null;
    }
}

export async function clearPendingPhone(userId: string): Promise<void> {
    if (!settingStoreAvailable()) return;
    try {
        await prisma.setting.deleteMany({ where: { key: keyFor(userId) } });
    } catch {
        // 清理失败不影响主流程，下次 upsert 会继续尝试同一手机号（幂等）
    }
}
