/**
 * Firestore セキュリティルールのユニットテスト
 *
 * 前提: Firebase Emulator Suite (Firestore) が起動していること
 *   npm run emulator:start
 *
 * 実行: firebase emulators:exec --only firestore --project demo-utomachi100katen
 *   "npm test -- tests/firestore.rules.test.ts"
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import {
    initializeTestEnvironment,
    RulesTestEnvironment,
    assertFails,
    assertSucceeds,
} from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, increment, serverTimestamp, setDoc, Timestamp, updateDoc } from "firebase/firestore";
import { cancelInventoryRecord, writeSupplierPayment, readInvoicePaymentRecords, runInventoryRecordTransaction } from "../src/lib/inventoryRecordTransaction";
import { getInvoicePaymentError } from "../src/lib/accountingConsistency";
import { diffInventoryEffects, getPurchaseInventoryEffects } from "../src/lib/inventoryConsistency";
import * as fs from "node:fs";
import * as path from "node:path";

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
        projectId: process.env.GCLOUD_PROJECT ?? "utomachi100katen-rules-test",
        firestore: {
            rules: fs.readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8"),
            host: "127.0.0.1",
            port: 8080,
        },
    });
});

afterAll(async () => {
    await testEnv?.cleanup();
});

beforeEach(async () => {
    await testEnv.clearFirestore();
});

describe("firestore.rules", () => {
    it("仕入支払は金額変更時に全件取り消し、確定時は入荷数を保持する", async () => {
        const db = testEnv.authenticatedContext("user").firestore();
        const first = doc(db, "inbound_shipments/a");
        const second = doc(db, "inbound_shipments/b");
        const monthly = doc(db, "payment_records/2026-12_vendor");
        const purchase = { supplierId: "vendor", status: "received" as const, receivedDate: "2026-12-01",
            totalAmount: 500, items: [{ productId: "p", quantity: 3, receivedQuantity: 0 }] };
        await setDoc(first, purchase);
        await setDoc(second, { ...purchase, totalAmount: 600 });
        const targets = [{ id: "a", ...purchase }, { id: "b", ...purchase }];
        const pay = () => writeSupplierPayment(monthly, "vendor", "2026-12", targets, "paid", "2026-12-03");
        await expect(pay()).rejects.toThrow("仕入伝票が変更");
        expect((await getDoc(first)).data()?.status).toBe("received");
        expect((await getDoc(monthly)).exists()).toBe(false);
        targets[1].totalAmount = 600;
        await pay();
        expect((await getDoc(first)).data()).toMatchObject({ status: "paid", items: purchase.items, paymentDate: "2026-12-03" });
        expect((await getDoc(monthly)).data()).toMatchObject({ totalAmount: 1100, status: "paid" });
    });

    it("同じ仕入を2端末で編集・削除しても在庫差分を二重反映しない", async () => {
        const first = testEnv.authenticatedContext("first").firestore();
        const second = testEnv.authenticatedContext("second").firestore();
        await setDoc(doc(first, "products/p1"), { name: "商品", stock: 3 });
        const initial = { status: "received", items: [{ productId: "p1", quantity: 3, receivedQuantity: 3 }] };
        await setDoc(doc(first, "inbound_shipments/purchase"), initial);
        const edit = (db: typeof first, quantity: number, isTrashed = false) => {
            const ref = doc(db, "inbound_shipments/purchase");
            return runInventoryRecordTransaction(ref, data => data as typeof initial & { isTrashed?: boolean }, (transaction, current) => {
                if (current.isTrashed) return;
                const next = { ...current, isTrashed, items: [{ productId: "p1", quantity, receivedQuantity: quantity }] };
                const effects = diffInventoryEffects(getPurchaseInventoryEffects(current), getPurchaseInventoryEffects(next));
                transaction.update(ref, next);
                for (const effect of effects) {
                    transaction.update(doc(db, "products", effect.productId), { stock: increment(effect.quantity) });
                    transaction.set(doc(collection(db, "stock_movements")), {
                        productId: effect.productId, quantity: Math.abs(effect.quantity),
                        type: effect.quantity > 0 ? "in" : "out", referenceId: ref.id,
                    });
                }
            });
        };
        await Promise.all([edit(first, 5), edit(second, 7)]);
        const saved = await getDoc(doc(first, "inbound_shipments/purchase"));
        expect((await getDoc(doc(first, "products/p1"))).data()?.stock).toBe(saved.data()?.items[0].quantity);
        await Promise.all([edit(first, 7, true), edit(second, 7, true)]);
        expect((await getDoc(doc(first, "products/p1"))).data()?.stock).toBe(0);
        const movements = await getDocs(collection(first, "stock_movements"));
        expect(movements.size).toBe(3);
    });

    it("両端末が同じ請求残高を読んでも過入金を確定できない", async () => {
        const first = testEnv.authenticatedContext("first").firestore();
        const second = testEnv.authenticatedContext("second").firestore();
        await setDoc(doc(first, "issued_documents/invoice"), { type: "invoice", status: "issued", totalAmount: 1000 });
        const pay = (db: typeof first, id: string) => {
            const ref = doc(db, "issued_documents/invoice");
            return runInventoryRecordTransaction(ref, data => data, async (transaction, invoice) => {
                const payments = await readInvoicePaymentRecords(ref.firestore, ref.id) as { id: string; amount: number }[];
                const error = getInvoicePaymentError(invoice.totalAmount, payments, 700);
                if (error) throw new Error(error);
                transaction.update(ref, { paymentUpdatedAt: serverTimestamp() });
                transaction.set(doc(db, "invoice_payments", id), { invoiceId: ref.id, amount: 700 });
            });
        };
        const results = await Promise.allSettled([pay(first, "a"), pay(second, "b")]);
        expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
        expect(results.find(result => result.status === "rejected")).toMatchObject({
            reason: { message: expect.stringContaining("請求残高") },
        });
        expect(await readInvoicePaymentRecords(doc(first, "issued_documents/invoice").firestore, "invoice")).toHaveLength(1);
    });
    it("未認証ユーザーは products を読めない", async () => {
        const unauth = testEnv.unauthenticatedContext().firestore();
        await assertFails(getDoc(doc(unauth, "products/p1")));
    });

    it("認証済みユーザーは products を読み書きできる", async () => {
        const auth = testEnv.authenticatedContext("user-001").firestore();
        await assertSucceeds(setDoc(doc(auth, "products/p1"), { name: "商品1" }));
        await assertSucceeds(getDoc(doc(auth, "products/p1")));
    });

    it("未認証ユーザーは products に書き込めない", async () => {
        const unauth = testEnv.unauthenticatedContext().firestore();
        await assertFails(setDoc(doc(unauth, "products/p1"), { name: "NG" }));
    });

    it("ルール未定義のコレクションはデフォルト deny", async () => {
        const auth = testEnv.authenticatedContext("user-001").firestore();
        await assertFails(setDoc(doc(auth, "unknown_collection/x"), { v: 1 }));
    });

    it("一般ユーザーは company_settings/main および settings/auto_report を更新できないが admin は更新できる", async () => {
        const staff = testEnv.authenticatedContext("staff-001").firestore();
        const admin = testEnv.authenticatedContext("admin-001", { role: "admin" }).firestore();

        await assertFails(setDoc(doc(staff, "company_settings/main"), { companyName: "不正社名" }));
        await assertFails(setDoc(doc(staff, "settings/auto_report"), { isEnabled: true, emailRecipient: "a@example.com" }));

        await assertSucceeds(setDoc(doc(admin, "company_settings/main"), { companyName: "ウトマチ百貨店" }));
        await assertSucceeds(setDoc(doc(admin, "settings/auto_report"), { isEnabled: true, emailRecipient: "ops@example.com" }));

        // 読み取りは一般スタッフも可能、物理削除は admin でも不可
        await assertSucceeds(getDoc(doc(staff, "company_settings/main")));
        await assertSucceeds(getDoc(doc(staff, "settings/auto_report")));
        await assertFails(updateDoc(doc(staff, "company_settings/main"), { companyName: "改ざん" }));
        await assertFails(updateDoc(doc(staff, "settings/auto_report"), { isEnabled: false }));
        await assertFails(deleteDoc(doc(admin, "company_settings/main")));
        await assertFails(deleteDoc(doc(admin, "settings/auto_report")));
    });

    it.each([
        "sales",
        "transactions",
        "transaction_items",
        "payment_records",
        "issued_documents",
        "invoice_payments",
        "expenses",
        "stock_movements",
        "store_stock_movements",
        "inventory_audits",
        "print_archives",
    ])("一般ユーザーは %s を物理削除できないが論理削除は可能で、admin は物理削除できる", async (collectionName) => {
        const staff = testEnv.authenticatedContext("staff-001").firestore();
        const admin = testEnv.authenticatedContext("admin-001", { role: "admin" }).firestore();

        const staffRef = doc(staff, collectionName, "doc-1");
        const adminRef = doc(admin, collectionName, "doc-1");

        await assertSucceeds(setDoc(staffRef, { name: "audit-target", isTrashed: false }));
        await assertSucceeds(updateDoc(staffRef, { isTrashed: true }));
        await assertFails(deleteDoc(staffRef));
        await assertSucceeds(deleteDoc(adminRef));
    });

    it("sync_locks/amazon は一般ユーザー・管理者ともに読み書き不可", async () => {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
            await setDoc(doc(ctx.firestore(), "sync_locks/amazon"), { lockedAt: serverTimestamp() });
        });

        const staff = testEnv.authenticatedContext("staff-001").firestore();
        const admin = testEnv.authenticatedContext("admin-001", { role: "admin" }).firestore();

        await assertFails(getDoc(doc(staff, "sync_locks/amazon")));
        await assertFails(setDoc(doc(staff, "sync_locks/amazon"), { locked: true }));
        await assertFails(getDoc(doc(admin, "sync_locks/amazon")));
        await assertFails(deleteDoc(doc(admin, "sync_locks/amazon")));
    });

    it("activities は他人 userId のなりすましや日時偽装を拒否し、正当な追記のみ許可する", async () => {
        const staff = testEnv.authenticatedContext("staff-001").firestore();

        // 他人 userId なりすまし -> 拒否
        await assertFails(
            setDoc(doc(staff, "activities/a-spoof"), {
                type: "update",
                category: "product",
                title: "なりすましログ",
                userId: "other-user",
                createdAt: serverTimestamp(),
            }),
        );

        // createdAt の過去日時偽装 -> 拒否
        await assertFails(
            setDoc(doc(staff, "activities/a-backdate"), {
                type: "update",
                category: "product",
                title: "日時偽装ログ",
                userId: "staff-001",
                createdAt: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")),
            }),
        );

        // 本人 userId + serverTimestamp -> 許可
        await assertSucceeds(
            setDoc(doc(staff, "activities/a-ok"), {
                type: "update",
                category: "product",
                title: "正常ログ",
                userId: "staff-001",
                createdAt: serverTimestamp(),
            }),
        );

        // userId 未設定 + serverTimestamp -> 許可
        await assertSucceeds(
            setDoc(doc(staff, "activities/a-ok-nouid"), {
                type: "update",
                category: "product",
                title: "UIDなし正常ログ",
                createdAt: serverTimestamp(),
            }),
        );
    });

    it("sync_logs は type: Amazon や日時偽装を拒否し、正当な Square 同期ログのみ許可する", async () => {
        const staff = testEnv.authenticatedContext("staff-001").firestore();

        // type: Amazon 偽装 -> 拒否
        await assertFails(
            setDoc(doc(staff, "sync_logs/s-amazon"), {
                type: "Amazon",
                status: "success",
                timestamp: serverTimestamp(),
            }),
        );

        // timestamp 偽装 -> 拒否
        await assertFails(
            setDoc(doc(staff, "sync_logs/s-backdate"), {
                type: "Square",
                status: "success",
                timestamp: Timestamp.fromDate(new Date("2020-01-01T00:00:00Z")),
            }),
        );

        // 正当な Square 同期ログ -> 許可
        await assertSucceeds(
            setDoc(doc(staff, "sync_logs/s-ok"), {
                type: "Square",
                status: "success",
                storeId: "store-1",
                productCount: 10,
                orderCount: 2,
                timestamp: serverTimestamp(),
            }),
        );
    });

    it("products は負の sellingPrice / costPrice を拒否し、0以上・未設定を許可する", async () => {
        const staff = testEnv.authenticatedContext("staff-001").firestore();

        await assertFails(setDoc(doc(staff, "products/p-neg-sell"), { name: "NG売価", sellingPrice: -1 }));
        await assertFails(setDoc(doc(staff, "products/p-neg-cost"), { name: "NG原価", costPrice: -100 }));

        await assertSucceeds(setDoc(doc(staff, "products/p-ok"), { name: "OK商品", costPrice: 0, sellingPrice: 500 }));
        await assertFails(updateDoc(doc(staff, "products/p-ok"), { sellingPrice: -10 }));
        await assertFails(updateDoc(doc(staff, "products/p-ok"), { costPrice: -1 }));
        await assertSucceeds(updateDoc(doc(staff, "products/p-ok"), { costPrice: null, sellingPrice: 0 }));
    });
});

it.each(["stock_conversions", "composite_productions"])("%s の同時取消で在庫が二重に戻らない", async collectionName => {
    const first = testEnv.authenticatedContext("first").firestore();
    const second = testEnv.authenticatedContext("second").firestore();
    await setDoc(doc(first, "products/input"), { name: "原料", stock: 5 });
    await setDoc(doc(first, "products/output"), { name: "製品", stock: 2 });
    await setDoc(doc(first, collectionName, "entry"), { isTrashed: false, inputQty: 4, outputQty: 2 });
    const cancel = (db: typeof first) => {
        const ref = doc(db, collectionName, "entry");
        return cancelInventoryRecord(ref, data => data as { isTrashed: boolean; inputQty: number; outputQty: number }, (tx, current) => {
            tx.update(doc(db, "products/input"), { stock: increment(current.inputQty) });
            tx.update(doc(db, "products/output"), { stock: increment(-current.outputQty) });
        });
    };
    await Promise.all([cancel(first), cancel(second)]);
    expect((await getDoc(doc(first, "products/input"))).data()?.stock).toBe(9);
    expect((await getDoc(doc(first, "products/output"))).data()?.stock).toBe(0);
});
