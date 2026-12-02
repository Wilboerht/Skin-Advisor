import { compareAndSwapSharedJson, readSharedJson } from "@/lib/distributed-state";

export interface VersionedValue<T> {
    version: number;
    poisoned: boolean;
    found: boolean;
    value: T | null;
}

export async function readVersionedValue<T>(
    namespace: string,
    id: string
): Promise<{ available: boolean; state: VersionedValue<T> }> {
    const raw = await readSharedJson<{
        __version?: number;
        poisoned?: boolean;
        hasValue?: boolean;
        value?: T | null;
    }>(namespace, id);
    return {
        available: raw.available,
        state: {
            version: raw.value?.__version ?? 0,
            poisoned: raw.value?.poisoned === true,
            found: raw.value?.hasValue === true,
            value: raw.value?.value ?? null,
        },
    };
}

export async function writeVersionedValue<T>(
    namespace: string,
    id: string,
    expectedVersion: number,
    value: { poisoned: boolean; hasValue: boolean; value: T | null },
    ttlMs: number
): Promise<{ success: boolean; version: number }> {
    return compareAndSwapSharedJson(namespace, id, expectedVersion, value, ttlMs);
}

export async function poisonVersionedValue<T>(
    namespace: string,
    id: string,
    ttlMs: number
): Promise<{ success: boolean; previous: VersionedValue<T> | null; version: number }> {
    for (let attempt = 0; attempt < 5; attempt++) {
        const current = await readVersionedValue<T>(namespace, id);
        if (!current.available) return { success: false, previous: null, version: 0 };
        const written = await writeVersionedValue(
            namespace,
            id,
            current.state.version,
            { poisoned: true, hasValue: true, value: null },
            ttlMs
        );
        if (written.success) {
            return { success: true, previous: current.state, version: written.version };
        }
    }
    return { success: false, previous: null, version: 0 };
}
