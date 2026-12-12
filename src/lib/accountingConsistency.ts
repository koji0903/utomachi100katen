import type { IssuedDocument, Sale } from "./store";
import type { Expense } from "./types/expense";

export function isOperatingExpense(expense: Pick<Expense, "type" | "isTrashed">) {
    return !expense.isTrashed && (!expense.type || expense.type === "支払");
}

export function getSalesDocuments(documents: IssuedDocument[]) {
    const issued = documents.filter(d => !d.isTrashed && d.status === "issued" && d.recipientType !== "supplier");
    const billed = new Set(issued.filter(d => d.type === "invoice")
        .flatMap(d => [d.sourceDocId, ...(d.sourceDocIds ?? [])]));
    return issued.filter(d => d.type === "invoice" || (d.type === "delivery_note" && !billed.has(d.id)));
}

type SaleMatch = Pick<Sale, "transactionId" | "storeId" | "recipientType" | "period" | "totalAmount">;

export function findManualSaleMatch(manual: SaleMatch[], document: SaleMatch, used: ReadonlySet<number>) {
    if (document.transactionId) {
        const linked = manual.findIndex((sale, i) => !used.has(i) && sale.transactionId === document.transactionId);
        if (linked !== -1) return linked;
    }
    return manual.findIndex((sale, i) => !used.has(i)
        && !(sale.transactionId && document.transactionId)
        && (sale.recipientType ?? "store") === (document.recipientType ?? "store")
        && sale.storeId === document.storeId && sale.period === document.period
        && Math.abs(sale.totalAmount - document.totalAmount) < 2);
}

export function saleLineAmount(item: { subtotal?: number; quantity?: number; priceAtSale?: number }, defaultPrice = 0) {
    return item.subtotal ?? ((item.quantity ?? 0) * (item.priceAtSale ?? defaultPrice));
}

export type PaymentLike = {
    id?: string;
    amount: number;
    isTrashed?: boolean;
};

export function getTransactionPaymentSummary(
    totalAmount: number,
    legacyPaidAmount: number,
    payments: Array<PaymentLike & { invoiceId: string }>,
    activeInvoiceIds: ReadonlySet<string>,
) {
    const paidAmount = payments.length === 0 ? legacyPaidAmount : payments
        .filter(payment => !payment.isTrashed && activeInvoiceIds.has(payment.invoiceId))
        .reduce((sum, payment) => sum + payment.amount, 0);
    return { paidAmount, balanceAmount: Math.max(0, totalAmount - paidAmount) };
}

export function getInvoicePaymentError(
    invoiceTotal: number,
    payments: PaymentLike[],
    amount: number,
    excludePaymentId?: string,
): string | null {
    if (!Number.isFinite(amount) || amount <= 0) {
        return '入金額は0円より大きい金額を入力してください。';
    }
    const alreadyPaid = payments
        .filter(payment => !payment.isTrashed && (excludePaymentId === undefined || payment.id !== excludePaymentId))
        .reduce((sum, payment) => sum + payment.amount, 0);
    const remaining = Math.max(0, invoiceTotal - alreadyPaid);
    if (amount > remaining) {
        return `入金額が請求残高（¥${remaining.toLocaleString()}）を上回っています。`;
    }
    return null;
}


export function salesQuantities(items: Pick<Sale["items"][number], "productId" | "quantity">[]) {
    const quantities: Record<string, number> = Object.create(null);
    for (const item of items) quantities[item.productId] = (quantities[item.productId] ?? 0) + item.quantity;
    return quantities;
}

export function resizeSaleLine(line: Sale["items"][number], quantity: number) {
    if (quantity === line.quantity) return line;
    const scale = (value: number) => Math.round(value * quantity / line.quantity);
    const subtotal = line.quantity ? scale(saleLineAmount(line)) : line.priceAtSale * quantity;
    const commission = line.quantity ? scale(line.commission ?? 0) : 0;
    return {
        ...line, quantity, subtotal, commission, netProfit: subtotal - commission,
        ...(line.quantity && line.variableCostAmount != null ? { variableCostAmount: scale(line.variableCostAmount) } : {}),
        ...(line.quantity && line.mqAmount != null ? { mqAmount: scale(line.mqAmount) } : {}),
    };
}

export function monthlyInvoicePayments(
    documents: Pick<IssuedDocument, "id" | "type" | "status" | "isTrashed">[],
    payments: Array<PaymentLike & { invoiceId: string; date: string }>,
    month: string,
) {
    const issued = new Set(documents.filter(d => !d.isTrashed && d.type === "invoice" && d.status === "issued").map(d => d.id));
    return payments.reduce((sum, payment) =>
        !payment.isTrashed && issued.has(payment.invoiceId) && payment.date?.startsWith(month)
            ? sum + payment.amount : sum, 0);
}
