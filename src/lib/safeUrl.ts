const ALLOWED_STORAGE_HOSTS = new Set([
    "firebasestorage.googleapis.com",
    "storage.googleapis.com",
]);

const ALLOWED_STORAGE_PREFIXES = new Set([
    "products",
    "print-archives",
    "settings",
    "stores",
    "invoices",
    "delivery_notes",
    "receipts",
    "summaries",
    "estimates",
    "reports",
]);

/**
 * Firebase Storage 上のオブジェクトパスが許可されたフォルダ配下かつ
 * パストラバーサルを含まない安全な相対パスかどうかを検証する。
 */
export function isAllowedStoragePath(rawPath: string | undefined | null): boolean {
    if (!rawPath || typeof rawPath !== "string") return false;
    const trimmed = rawPath.trim();
    if (!trimmed || trimmed.length > 500) return false;
    if (trimmed.startsWith("/") || trimmed.includes("\\") || trimmed.includes("\0")) return false;
    const segments = trimmed.split("/");
    if (segments.length < 2) return false;
    if (segments.some((seg) => !seg || seg === "." || seg === "..")) return false;
    return ALLOWED_STORAGE_PREFIXES.has(segments[0]);
}

/**
 * http: または https: スキームの安全な外部URLかどうかを検証する。
 * javascript:, data:, vbscript: 等を遮断する。
 */
export function isSafeHttpUrl(rawUrl: string | undefined | null): boolean {
    if (!rawUrl || typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}

/**
 * 安全な http/https URL ならそのまま返し、不正なら "#" にフォールバックする。
 */
export function toSafeHttpUrl(rawUrl: string | undefined | null): string | undefined {
    if (!rawUrl || typeof rawUrl !== "string") return undefined;
    const trimmed = rawUrl.trim();
    return isSafeHttpUrl(trimmed) ? trimmed : undefined;
}

/**
 * 信頼された Firebase Storage（または開発用ローカルエミュレータ）のファイルURLかどうかを検証する。
 */
export function isTrustedStorageUrl(rawUrl: string | undefined | null): boolean {
    if (!rawUrl || typeof rawUrl !== "string") return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:" && ALLOWED_STORAGE_HOSTS.has(parsed.hostname)) {
            return true;
        }
        if (
            process.env.NODE_ENV !== "production" &&
            (parsed.protocol === "http:" || parsed.protocol === "https:") &&
            (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
        ) {
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

/**
 * Base64文字列（Data URLプレフィックス可）が有効なPDF（先頭マジックバイト "%PDF-"）であるかを検証する。
 */
export function isValidPdfBase64(rawBase64: string): boolean {
    if (!rawBase64 || typeof rawBase64 !== "string") return false;
    const cleaned = (rawBase64.includes("base64,") ? rawBase64.split("base64,")[1] : rawBase64).replace(/\s+/g, "");
    if (!cleaned || cleaned.length < 8) return false;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) return false;
    try {
        const prefix = Buffer.from(cleaned.slice(0, 16), "base64");
        // "%PDF-" = 0x25 0x50 0x44 0x46 0x2D
        return (
            prefix.length >= 5 &&
            prefix[0] === 0x25 &&
            prefix[1] === 0x50 &&
            prefix[2] === 0x44 &&
            prefix[3] === 0x46 &&
            prefix[4] === 0x2d
        );
    } catch {
        return false;
    }
}
