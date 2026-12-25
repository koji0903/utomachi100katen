"use client";

import { apiFetch } from "@/lib/apiClient";
import { isAllowedStoragePath, isTrustedStorageUrl } from "@/lib/safeUrl";

/**
 * ストレージファイル閲覧用URLを解決する。
 * storagePath が有効な場合は認証付き API (/api/storage/signed-url) から短命 Signed URL を取得し、
 * 取得できない場合や旧データの場合は信頼済み fileUrl へフォールバックする。
 */
export async function resolveStorageFileUrl(target: {
    storagePath?: string | null;
    fileUrl?: string | null;
}): Promise<string | null> {
    if (target.storagePath && isAllowedStoragePath(target.storagePath)) {
        try {
            const res = await apiFetch("/api/storage/signed-url", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ storagePath: target.storagePath }),
            });
            if (res.ok) {
                const data = await res.json();
                if (typeof data?.url === "string" && isTrustedStorageUrl(data.url)) {
                    return data.url;
                }
            }
        } catch {
            // 既存 fileUrl フォールバックへ
        }
    }

    if (target.fileUrl && isTrustedStorageUrl(target.fileUrl)) {
        return target.fileUrl;
    }

    return null;
}
