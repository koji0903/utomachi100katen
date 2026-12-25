import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAdminStorage, getStorageBucket } from "@/lib/firebase-admin";
import { withAuth, parseJson, internalError, logError } from "@/lib/apiAuth";
import { isAllowedStoragePath } from "@/lib/safeUrl";

const SIGNED_URL_TTL_SECONDS = 600; // 10分有効

const bodySchema = z.object({
    storagePath: z.string().min(1).max(500),
});

/**
 * 認証済みユーザー向けに、指定ストレージパスの短命 Signed URL（10分有効）を発行する。
 * 永続・無認証の downloadToken URL への依存を排除するための閲覧用エンドポイント。
 */
export const POST = withAuth(async (req: NextRequest, { uid }) => {
    const parsed = await parseJson(req, bodySchema);
    if (parsed instanceof NextResponse) return parsed;
    const storagePath = parsed.storagePath.trim();

    if (!isAllowedStoragePath(storagePath)) {
        return NextResponse.json({ error: "許可されていないストレージパスです。" }, { status: 400 });
    }

    try {
        const storage = getAdminStorage();
        if (!storage) {
            logError("storage/signed-url", new Error("Firebase Admin Storage is not initialized"), { uid });
            return internalError();
        }

        const bucket = storage.bucket(getStorageBucket());
        const file = bucket.file(storagePath);
        const [exists] = await file.exists();
        if (!exists) {
            return NextResponse.json({ error: "ファイルが見つかりません。" }, { status: 404 });
        }

        const expiresAt = Date.now() + SIGNED_URL_TTL_SECONDS * 1000;
        const [signedUrl] = await file.getSignedUrl({
            version: "v4",
            action: "read",
            expires: expiresAt,
        });

        return NextResponse.json({
            url: signedUrl,
            expiresAt: new Date(expiresAt).toISOString(),
            expiresInSeconds: SIGNED_URL_TTL_SECONDS,
        });
    } catch (error) {
        logError("storage/signed-url", error, { uid, storagePath });
        return internalError();
    }
});
