import { adminDb } from "@/lib/firebase-admin";

/**
 * Verifies that the given recipient is allowed to receive automated mail.
 * Source of truth: company_settings/main.notificationEmails (string[]).
 * Falls back to GMAIL_USER if the list is empty or the doc is missing,
 * so initial setup works without manual config.
 */
export async function isRecipientAllowed(recipient: string): Promise<boolean> {
    const target = recipient.trim().toLowerCase();
    if (!target) return false;

    // 非本番環境かつエミュレータ起動時のみテストを容易にするため制限をスキップ（本番では絶対禁止）
    if (process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_USE_EMULATOR === "true") {
        return true;
    }

    const list = new Set<string>();
    
    // GMAIL_USER (送信元) および環境変数 DEFAULT_NOTIFICATION_EMAILS（未設定時は運用デフォルト）を許可
    if (process.env.GMAIL_USER) {
        list.add(process.env.GMAIL_USER.trim().toLowerCase());
    }
    const envDefaults = (process.env.DEFAULT_NOTIFICATION_EMAILS ?? "info@matching-k.jp")
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
    for (const email of envDefaults) {
        list.add(email);
    }

    if (adminDb) {
        try {
            const snap = await adminDb.collection("company_settings").doc("main").get();
            const data = snap.exists ? snap.data() : null;
            const emails = Array.isArray(data?.notificationEmails) ? data!.notificationEmails : [];
            for (const e of emails) {
                if (typeof e === "string") list.add(e.trim().toLowerCase());
            }
        } catch {
            // fall through
        }
    }

    return list.has(target);
}
