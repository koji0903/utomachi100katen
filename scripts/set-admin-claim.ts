/**
 * Firebase Auth Custom Claims (RBAC: role = "admin" | "staff") 設定スクリプト
 *
 * 使用例:
 *   # 管理者ロールを付与
 *   npx tsx scripts/set-admin-claim.ts --email admin@example.com --role admin
 *
 *   # 一般スタッフへ戻す
 *   npx tsx scripts/set-admin-claim.ts --email staff@example.com --role staff
 *
 *   # 現在の全ユーザーのロール一覧を表示
 *   npx tsx scripts/set-admin-claim.ts --list
 *
 * 注意:
 *   firestore.rules で RBAC を有効化した本番環境へルールをデプロイする前に、
 *   最低1名以上の管理者アカウントに --role admin を付与し、対象ユーザーに再ログインしてもらってください。
 */
import { getAdminAuth } from "../src/lib/firebase-admin";

type Role = "admin" | "staff";

function parseArgs(argv: string[]) {
    const args: { email?: string; role?: Role; list: boolean } = { list: false };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--list") {
            args.list = true;
        } else if (arg === "--email" && argv[i + 1]) {
            args.email = argv[++i];
        } else if (arg === "--role" && argv[i + 1]) {
            const val = argv[++i];
            if (val !== "admin" && val !== "staff") {
                throw new Error(`Invalid --role value: ${val}. Must be "admin" or "staff".`);
            }
            args.role = val;
        }
    }
    return args;
}

async function main() {
    const { email, role, list } = parseArgs(process.argv.slice(2));
    const auth = getAdminAuth();
    if (!auth) {
        throw new Error("Firebase Admin Auth の初期化に失敗しました。認証環境変数を確認してください。");
    }

    if (list) {
        const res = await auth.listUsers(1000);
        console.log(`登録ユーザー一覧 (${res.users.length}名):`);
        for (const u of res.users) {
            const currentRole = (u.customClaims?.role as string | undefined) || "(未設定)";
            console.log(`  - ${u.email ?? u.uid} | role=${currentRole} | disabled=${u.disabled}`);
        }
        return;
    }

    if (!email || !role) {
        console.error("Usage: npx tsx scripts/set-admin-claim.ts --email <email> --role <admin|staff>");
        console.error("   or: npx tsx scripts/set-admin-claim.ts --list");
        process.exit(1);
    }

    const user = await auth.getUserByEmail(email);
    const mergedClaims = { ...(user.customClaims || {}), role };
    await auth.setCustomUserClaims(user.uid, mergedClaims);
    console.log(`Updated role for ${user.email} (${user.uid}) -> role="${role}"`);
    console.log("※ 反映には対象ユーザーの再ログイン（または ID トークンの強制更新）が必要です。");
}

main().catch((err) => {
    console.error("[set-admin-claim] Error:", err instanceof Error ? err.message : err);
    process.exit(1);
});
