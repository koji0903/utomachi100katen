import { describe, expect, it } from 'vitest';
import { generateMonthlySalesReport } from "@/lib/reportUtils";
import type { IssuedDocument, Product, Sale, RetailStore } from "@/lib/store";
import type { Expense } from "@/lib/types/expense";
import { monthlyInvoicePayments, findManualSaleMatch, getSalesDocuments, saleLineAmount, getInvoicePaymentError, getTransactionPaymentSummary } from '@/lib/accountingConsistency';

describe('accountingConsistency', () => {
    it('同じ日の同額売上が複数あれば取引IDを優先し、別取引や別区分は置き換えない', () => {
        const same = { storeId: 's', period: '2026-12-01', totalAmount: 500 };
        const linked = { ...same, transactionId: 'A' };
        const other = { ...same, transactionId: 'B' };
        expect(findManualSaleMatch([same, other, linked], linked, new Set())).toBe(2);
        expect(findManualSaleMatch([other, linked], linked, new Set([1]))).toBe(-1);
        expect(findManualSaleMatch([{ ...same, recipientType: 'spot' }], linked, new Set())).toBe(-1);
    });

    it('請求書の下書き・発行・削除を通じて納品済みの売上を一度だけ計上する', () => {
        const notes = ['a', 'b'].map(id => ({ id, type: 'delivery_note', status: 'issued' } as IssuedDocument));
        const invoice = { id: 'i', type: 'invoice', sourceDocId: 'a', sourceDocIds: ['b'], status: 'draft' } as IssuedDocument;
        expect(getSalesDocuments([...notes, invoice])).toEqual(notes);
        const issued = { ...invoice, status: 'issued' as const };
        expect(getSalesDocuments([...notes, issued])).toEqual([issued]);
        expect(getSalesDocuments([...notes, { ...issued, isTrashed: true }])).toEqual(notes);
    });

    it('保存済みの明細小計・単価が0円なら維持し、未設定のときだけ補完する', () => {
        expect(saleLineAmount({ quantity: 3, priceAtSale: 500, subtotal: 0 })).toBe(0);
        expect(saleLineAmount({ quantity: 3, priceAtSale: 0 }, 500)).toBe(0);
        expect(saleLineAmount({ quantity: 3 }, 500)).toBe(1500);
    });

    it('月次損益に値引後の伝票合計・記録済み手数料・原価・営業経費を反映する', () => {
        const sale = { period: '2026-11-01', storeId: 's', totalAmount: 900, totalCommission: 40,
            items: [{ productId: 'p', quantity: 2, subtotal: 1000 }] } as Sale;
        const expenses = [undefined, '支払', '移管', '補充'].map(type =>
            ({ date: sale.period, type, amount: 50 } as Expense));
        const report = generateMonthlySalesReport('2026-11', [sale], [{ id: 'p', costPrice: 100 } as Product],
            [{ id: 's', commissionRate: 30 } as RetailStore], [], [...expenses, { ...expenses[1], isTrashed: true }]);
        expect(report).toMatchObject({ grandTotalAmount: 900, totalCommissions: 40, totalCost: 200,
            totalExpenses: 100, netProfit: 560 });
    });

    it('最後の入金を削除しても旧取引の入金額に戻らない', () => {
        expect(getTransactionPaymentSummary(8000, 8000, [
            { invoiceId: 'invoice', amount: 8000, isTrashed: true },
        ], new Set(['invoice']))).toEqual({ paidAmount: 0, balanceAmount: 8000 });
    });

    it('削除済み請求書の入金は除外し、履歴のない旧取引の金額は保持する', () => {
        expect(getTransactionPaymentSummary(8000, 8000, [
            { invoiceId: 'invoice', amount: 8000 },
        ], new Set())).toEqual({ paidAmount: 0, balanceAmount: 8000 });
        expect(getTransactionPaymentSummary(8000, 5000, [], new Set()))
            .toEqual({ paidAmount: 5000, balanceAmount: 3000 });
    });
    it('ID未付与の入金も請求残高に反映する', () => {
        expect(getInvoicePaymentError(10000, [{ amount: 9000 }], 2000)).not.toBeNull();
    });
    it('請求残高を超える入金を拒否する', () => {
        expect(getInvoicePaymentError(10000, [{ id: 'p1', amount: 7000 }], 4000))
            .toBe('入金額が請求残高（¥3,000）を上回っています。');
    });

    it('入金編集時は編集中の金額を二重計上しない', () => {
        expect(getInvoicePaymentError(10000, [
            { id: 'p1', amount: 7000 },
            { id: 'p2', amount: 3000 },
        ], 3000, 'p2')).toBeNull();
    });

    it('削除済み入金を残高計算から除外する', () => {
        expect(getInvoicePaymentError(10000, [{ id: 'p1', amount: 9000, isTrashed: true }], 10000)).toBeNull();
    });

    it('0円・負数・非数値を拒否する', () => {
        expect(getInvoicePaymentError(10000, [], 0)).not.toBeNull();
        expect(getInvoicePaymentError(10000, [], -1)).not.toBeNull();
        expect(getInvoicePaymentError(10000, [], Number.NaN)).not.toBeNull();
    });
});

it("今月入金は発行済み請求書の当月有効入金のみを合算する", () => {
    const invoice = { id: "a", type: "invoice", status: "issued", isTrashed: false } as const;
    const payment = { invoiceId: "a", date: "2026-12-01", amount: 100 };
    expect(monthlyInvoicePayments([
        invoice, { ...invoice, id: "b", isTrashed: true }, { ...invoice, id: "c", status: "draft" },
        { ...invoice, id: "d", type: "estimate" },
    ], [
        payment, { ...payment, amount: 50 }, { ...payment, date: "2026-11-30" },
        { ...payment, isTrashed: true }, ...["b", "c", "d", "missing"].map(invoiceId => ({ ...payment, invoiceId })),
    ], "2026-12")).toBe(150);
});
