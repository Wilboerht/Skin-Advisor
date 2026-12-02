import { createBackchannelLogoutRouteHandler } from "@nihplod/sso-sdk/next";
import {
    revokeAllLocalSessionsAndInvalidateAccess,
    revokeLocalSessionBySid,
} from "@/lib/auth";
import { SSO_INSECURE_LOCAL_DEV } from "@/lib/sso-config";
import { consumeOnce, exists, release } from "@/lib/distributed-state";
import { logger } from "@/lib/logger";
import { markBackchannelRevoked } from "@/lib/backchannel-revocation-state";

const JTI_NAMESPACE = "backchannel-logout-jti";

export const POST = createBackchannelLogoutRouteHandler({
    clientId: process.env.NEXT_PUBLIC_SSO_CLIENT_ID!,
    ssoBaseUrl: process.env.NEXT_PUBLIC_SSO_BASE_URL!,
    insecureLocalDev: SSO_INSECURE_LOCAL_DEV,
    jtiStore: {
        has: (key) => exists(JTI_NAMESPACE, key),
        add: async (key, ttlSeconds) => {
            const stored = await consumeOnce(JTI_NAMESPACE, key, ttlSeconds * 1000);
            if (!stored) throw new Error("Unable to store backchannel logout JTI");
        },
        addIfAbsent: (key, ttlSeconds) => consumeOnce(JTI_NAMESPACE, key, ttlSeconds * 1000),
        remove: (key) => release(JTI_NAMESPACE, key),
    },
    onLogout: async ({ sub, sid }) => {
        if (!sub) {
            logger.warn("[backchannel-logout] logout_token 缺少 sub，跳过本地会话清理");
            return;
        }
        if (!(await markBackchannelRevoked(sub, sid))) {
            throw new Error("Unable to persist backchannel revocation watermark");
        }
        if (sid) {
            const revoked = await revokeLocalSessionBySid(sub, sid);
            logger.info("[backchannel-logout] 已撤销指定本地会话", { userId: sub, sid, revoked });
            return;
        }
        const revoked = await revokeAllLocalSessionsAndInvalidateAccess(sub);
        logger.info("[backchannel-logout] 已撤销全部本地会话并使 access token 失效", {
            userId: sub,
            revoked,
        });
    },
});
