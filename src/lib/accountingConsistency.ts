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
