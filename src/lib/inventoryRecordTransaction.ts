import { collection, getDocsFromServer, query, runTransaction, where, type DocumentData, type DocumentReference, type Firestore, type Transaction } from 'firebase/firestore';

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

export async function readInvoicePaymentRecords(db: Firestore, invoiceId: string) {
    const snapshot = await getDocsFromServer(query(collection(db, 'invoice_payments'), where('invoiceId', '==', invoiceId)));
    return snapshot.docs.map(record => ({ ...record.data(), id: record.id }));
}
