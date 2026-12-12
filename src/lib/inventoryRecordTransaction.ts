import type { Purchase } from "./store";
import { collection, doc, serverTimestamp, getDocsFromServer, query, runTransaction, where, type DocumentData, type DocumentReference, type Firestore, type Transaction } from 'firebase/firestore';

export function runInventoryRecordTransaction<T, Result>(
    ref: DocumentReference,
    readRecord: (data: DocumentData, id: string) => T,
    applyChange: (transaction: Transaction, current: T) => Result | Promise<Result>,
): Promise<Result | null> {
    return runTransaction(ref.firestore, async transaction => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) return null;
        return applyChange(transaction, readRecord(snapshot.data(), snapshot.id));
    });
}

export function cancelInventoryRecord<T extends { isTrashed?: boolean }, Result>(
    ref: DocumentReference,
    readRecord: (data: DocumentData, id: string) => T,
    reverse: (transaction: Transaction, record: T) => Result,
) {
    return runInventoryRecordTransaction(ref, readRecord, (transaction, current) => {
        if (current.isTrashed) return null;
        transaction.update(ref, { isTrashed: true });
        return reverse(transaction, current);
    });
}

export async function readInvoicePaymentRecords(db: Firestore, invoiceId: string) {
    const snapshot = await getDocsFromServer(query(collection(db, 'invoice_payments'), where('invoiceId', '==', invoiceId)));
    return snapshot.docs.map(record => ({ ...record.data(), id: record.id }));
}

export function writeSupplierPayment(
    ref: DocumentReference, supplierId: string, month: string,
    shipments: Pick<Purchase, "id" | "status" | "totalAmount">[], status: "paid" | "unpaid", date: string,
) {
    const db = ref.firestore;
    return runTransaction(db, async transaction => {
        const monthly = await transaction.get(ref);
        const snapshots = await Promise.all(shipments.map(p => transaction.get(doc(db, "inbound_shipments", p.id))));
        let totalAmount = 0;
        snapshots.forEach((snapshot, i) => {
            const p = snapshot.data();
            if (!p || !["received", "paid"].includes(p.status) || p.isTrashed || p.supplierId !== supplierId || p.status !== shipments[i].status
                || (p.totalAmount ?? p.totalCost ?? 0) !== shipments[i].totalAmount
                || !(p.receivedDate || p.arrivalDate || p.orderDate)?.startsWith(month)) {
                throw new Error("仕入伝票が変更されました。最新の金額と支払状況を確認してください。");
            }
            totalAmount += p.totalAmount ?? p.totalCost ?? 0;
            const next = status === "paid" ? "paid" : "received";
            if (p.status !== next) transaction.update(snapshot.ref, { status: next, paymentDate: status === "paid" ? date : "" });
        });
        transaction.set(ref, {
            supplierId, month, totalAmount, status, paidDate: status === "paid" ? date : "",
            ...(!monthly.exists() ? { createdAt: serverTimestamp() } : {}),
        }, { merge: true });
    });
}
