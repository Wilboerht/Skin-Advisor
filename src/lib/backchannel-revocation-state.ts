import type { VerifiedTokenPayload } from "@nihplod/sso-verify";
import { readSharedJson, readSharedJsonMany, writeSharedJson } from "@/lib/distributed-state";

const REVOCATION_TTL_MS = 30 * 24 * 60 * 60_000;
const SUB_NAMESPACE = "sso-backchannel-sub";
const SID_NAMESPACE = "sso-backchannel-sid";

export async function markBackchannelRevoked(sub: string, sid?: string): Promise<boolean> {
    if (sid) {
        return writeSharedJson(SID_NAMESPACE, `${sub}:${sid}`, true, REVOCATION_TTL_MS);
    }
    const current = await readSharedJson<number>(SUB_NAMESPACE, sub);
    if (!current.available) return false;
    const revokedAt = typeof current.value === "number" ? Math.min(current.value, Date.now()) : Date.now();
    return writeSharedJson(SUB_NAMESPACE, sub, revokedAt, REVOCATION_TTL_MS);
}

export async function isBackchannelRevoked(payload: VerifiedTokenPayload): Promise<boolean> {
    if (!payload.sub) return true;
    if (payload.sid) {
        const markers = await readSharedJsonMany<boolean | number>([
            { namespace: SID_NAMESPACE, id: `${payload.sub}:${payload.sid}` },
            { namespace: SUB_NAMESPACE, id: payload.sub },
        ]);
        if (!markers.available) return true;
        const [sidMarker, subMarker] = markers.values;
        if (sidMarker === true) return true;
        if (typeof subMarker !== "number") return false;
        return typeof payload.auth_time !== "number" || payload.auth_time * 1000 <= subMarker;
    }

    const subMarker = await readSharedJson<number>(SUB_NAMESPACE, payload.sub);
    if (!subMarker.available) return true;
    if (typeof subMarker.value !== "number") return false;
    return typeof payload.auth_time !== "number" || payload.auth_time * 1000 <= subMarker.value;
}
