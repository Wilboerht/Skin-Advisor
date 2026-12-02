import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { getJwtSecret } from "@/lib/auth-config";

const PREFIX = "enc:v1:";

function keyFor(purpose: string): Buffer {
    return createHash("sha256")
        .update(`standalone-shared-json-v1:${purpose}:`)
        .update(getJwtSecret())
        .digest();
}

export function encodeSharedSecret(value: unknown, purpose: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", keyFor(purpose), iv);
    const plaintext = Buffer.from(JSON.stringify(value), "utf8");
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const payload = [iv, cipher.getAuthTag(), encrypted]
        .map((part) => part.toString("base64url"))
        .join(".");
    return `${PREFIX}${payload}`;
}

export function decodeSharedSecret<T>(value: string, purpose: string): T {
    if (!value.startsWith(PREFIX)) throw new Error("Invalid shared secret format");
    const [iv, tag, encrypted] = value.slice(PREFIX.length).split(".");
    if (!iv || !tag || !encrypted) throw new Error("Invalid shared secret payload");
    const decipher = createDecipheriv("aes-256-gcm", keyFor(purpose), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plaintext = Buffer.concat([
        decipher.update(Buffer.from(encrypted, "base64url")),
        decipher.final(),
    ]).toString("utf8");
    return JSON.parse(plaintext) as T;
}
