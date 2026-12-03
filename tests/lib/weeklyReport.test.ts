import { describe, expect, it } from "vitest";
import { generateReportData } from "@/lib/reportUtils";
import { resizeSaleLine, salesQuantities } from "@/lib/accountingConsistency";
import { matchesPurchaseDate } from "@/lib/navigation";
import type { Product, Sale } from "@/lib/store";

describe("週次サマリー", () => {
    const now = new Date("2026-12-02T15:01:00Z"); // 日本時間 12月3日
    const sale = (period: string, totalAmount: number) =>
        ({ period, totalAmount, type: "daily", items: [], storeId: "s" } as unknown as Sale);

    it("当日を含む7日間と直前7日間だけを比較する", () => {
        const sales = [sale("2026-11-19", 800), sale("2026-11-20", 30), sale("2026-11-26", 70),
            sale("2026-11-27", 150), sale("2026-12-03", 50), sale("2026-12-04", 500),
            { ...sale("2026-12-02", 999), isTrashed: true }, { ...sale("2026-12", 700), type: "monthly" as const }];
        const report = generateReportData(sales, [], [], [], now);
        expect(report.period).toEqual({ start: "2026-11-27", end: "2026-12-03" });
        expect(report.weeklySales).toEqual({ currentAmount: 200, previousAmount: 100, growthRate: 100 });
        expect(report.storeRanking[0].amount).toBe(200);
    });
    it("前週売上ゼロ、販売履歴なし、負在庫、閾値ゼロを区別する", () => {
        const products = [1, 2, -1].map((stock, i) => ({ id: String(i), stock, alertThreshold: i === 0 ? 0 : 5 }) as Product);
        const report = generateReportData([], products, [], [], now);
        expect(report.weeklySales.growthRate).toBeNull();
        expect(report.forecast.trend).toBe("unknown");
        expect(report.restockingRecommendations.map(r => [r.productId, r.estimatedDaysLeft])).toEqual([["2", 0], ["1", null]]);
    });
    it("同一商品の複数単価と値引き・手数料を保持する", () => {
        const line = { productId: "p", quantity: 4, subtotal: 360, priceAtSale: 100, commission: 36, netProfit: 324 };
        expect(salesQuantities([line, { ...line, quantity: 2, priceAtSale: 80 }])).toEqual({ p: 6 });
        expect(resizeSaleLine(line, 4)).toBe(line);
        expect(resizeSaleLine(line, 2)).toMatchObject({ quantity: 2, subtotal: 180, commission: 18, netProfit: 162 });
    });
    it("支払済みでも元の入荷日をたどれ、日付が同じ別区分を除外する", () => {
        const purchase = { orderDate: "2026-11-01", arrivalDate: "2026-11-05", paymentDate: "2026-12-01", status: "paid" };
        expect(matchesPurchaseDate(purchase, purchase.arrivalDate, "received")).toBe(true);
        expect(matchesPurchaseDate(purchase, purchase.arrivalDate, "ordered")).toBe(false);
        expect(matchesPurchaseDate(purchase, purchase.paymentDate, "paid")).toBe(true);
        expect(matchesPurchaseDate({ ...purchase, status: "ordered" }, purchase.paymentDate, "paid")).toBe(false);
    });
});
