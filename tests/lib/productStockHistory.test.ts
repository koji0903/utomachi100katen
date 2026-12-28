import { describe, expect, it } from "vitest";
import { buildProductStockHistory, getStockMovementDelta } from "@/lib/productStockHistory";
import type { CompositeProduction, StockConversion, StockMovement } from "@/lib/store";

describe("getStockMovementDelta", () => {
    it("入庫は正・出庫は負・調整は符号付きのまま返す", () => {
        expect(getStockMovementDelta("in", 5)).toBe(5);
        expect(getStockMovementDelta("out", 3)).toBe(-3);
        expect(getStockMovementDelta("adjustment", 4)).toBe(4);
        expect(getStockMovementDelta("adjustment", -2)).toBe(-2);
    });
});

describe("buildProductStockHistory", () => {
    it("現在庫から逆算して各履歴時点の在庫数を算出する", () => {
        const movements: StockMovement[] = [
            {
                id: "m1",
                productId: "p1",
                productName: "商品A",
                type: "in",
                quantity: 10,
                reason: "purchase",
                date: "2026-12-10",
                createdAt: "2026-12-10T10:00:00Z",
            },
            {
                id: "m2",
                productId: "p1",
                productName: "商品A",
                type: "adjustment",
                quantity: -2,
                reason: "audit",
                date: "2026-12-15",
                createdAt: "2026-12-15T10:00:00Z",
            },
            {
                id: "m3",
                productId: "p1",
                productName: "商品A",
                type: "in",
                quantity: 10,
                reason: "purchase",
                date: "2026-12-20",
                createdAt: "2026-12-20T10:00:00Z",
            },
            {
                id: "m4",
                productId: "p1",
                productName: "商品A",
                type: "out",
                quantity: 3,
                reason: "sale",
                date: "2026-12-25",
                createdAt: "2026-12-25T10:00:00Z",
            },
        ];

        const history = buildProductStockHistory({
            productId: "p1",
            currentStock: 15,
            stockMovements: movements,
            stockConversions: [],
            compositeProductions: [],
        });

        expect(history.map((h) => ({ id: h.id, delta: h.delta, stockAfter: h.stockAfter, stockBefore: h.stockBefore }))).toEqual([
            { id: "m4", delta: -3, stockAfter: 15, stockBefore: 18 },
            { id: "m3", delta: 10, stockAfter: 18, stockBefore: 8 },
            { id: "m2", delta: -2, stockAfter: 8, stockBefore: 10 },
            { id: "m1", delta: 10, stockAfter: 10, stockBefore: 0 },
        ]);
    });

    it("stock_movements に記録済みの在庫変換・商品制作は二重計上せず、相手商品情報を維持する", () => {
        const movements: StockMovement[] = [
            {
                id: "m-conv",
                productId: "p1",
                productName: "原料A",
                type: "out",
                quantity: 5,
                reason: "conversion",
                referenceId: "conv-1",
                date: "2026-12-20",
                remarks: "在庫変換: 小分け",
                createdAt: "2026-12-20T09:00:00Z",
            },
            {
                id: "m-prod",
                productId: "p1",
                productName: "原料A",
                type: "out",
                quantity: 2,
                reason: "production",
                referenceId: "prod-1",
                date: "2026-12-21",
                remarks: "商品制作: セットB",
                createdAt: "2026-12-21T09:00:00Z",
            },
        ];
        const conversions: StockConversion[] = [
            {
                id: "conv-1",
                date: "2026-12-20",
                inputProductId: "p1",
                inputQty: 5,
                outputProductId: "p2",
                outputQty: 10,
                notes: "小分け",
                createdAt: "2026-12-20T09:00:00Z",
            },
        ];
        const productions: CompositeProduction[] = [
            {
                id: "prod-1",
                date: "2026-12-21",
                productId: "p-set",
                productName: "セットB",
                quantity: 1,
                components: [{ productId: "p1", productName: "原料A", quantity: 2 }],
                createdAt: "2026-12-21T09:00:00Z",
            },
        ];

        const history = buildProductStockHistory({
            productId: "p1",
            currentStock: 13,
            stockMovements: movements,
            stockConversions: conversions,
            compositeProductions: productions,
        });

        expect(history).toHaveLength(2);
        expect(history[0]).toMatchObject({
            id: "m-prod",
            delta: -2,
            stockAfter: 13,
            stockBefore: 15,
            source: "production",
        });
        expect(history[1]).toMatchObject({
            id: "m-conv",
            delta: -5,
            stockAfter: 15,
            stockBefore: 20,
            source: "conversion",
            details: { peerId: "p2", peerQty: 10, isTo: true },
        });
    });

    it("stock_movements に未記録の過去の在庫変換・商品制作は補完して在庫数を逆算する", () => {
        const conversions: StockConversion[] = [
            {
                id: "legacy-conv",
                date: "2026-11-01",
                inputProductId: "p0",
                inputQty: 1,
                outputProductId: "p1",
                outputQty: 6,
                notes: "旧変換",
                createdAt: "2026-11-01T10:00:00Z",
            },
        ];
        const productions: CompositeProduction[] = [
            {
                id: "legacy-prod",
                date: "2026-11-02",
                productId: "p1",
                productName: "商品A",
                quantity: 4,
                components: [{ productId: "p0", productName: "原料", quantity: 4 }],
                createdAt: "2026-11-02T10:00:00Z",
            },
        ];

        const history = buildProductStockHistory({
            productId: "p1",
            currentStock: 10,
            stockMovements: [],
            stockConversions: conversions,
            compositeProductions: productions,
        });

        expect(history.map((h) => ({ id: h.id, delta: h.delta, stockAfter: h.stockAfter, stockBefore: h.stockBefore }))).toEqual([
            { id: "legacy-prod", delta: 4, stockAfter: 10, stockBefore: 6 },
            { id: "legacy-conv", delta: 6, stockAfter: 6, stockBefore: 0 },
        ]);
        expect(history[1].details).toEqual({ peerId: "p0", peerQty: 1, isTo: false });
    });

    it("ゴミ箱データや他商品のレコードを除外し、マイナス在庫もそのまま算出する", () => {
        const movements: StockMovement[] = [
            {
                id: "other",
                productId: "p2",
                productName: "他商品",
                type: "in",
                quantity: 100,
                reason: "purchase",
                date: "2026-12-20",
                createdAt: "2026-12-20T10:00:00Z",
            },
            {
                id: "trashed",
                productId: "p1",
                productName: "商品A",
                type: "in",
                quantity: 50,
                reason: "purchase",
                date: "2026-12-21",
                createdAt: "2026-12-21T10:00:00Z",
                isTrashed: true,
            },
            {
                id: "valid",
                productId: "p1",
                productName: "商品A",
                type: "out",
                quantity: 4,
                reason: "sale",
                date: "2026-12-22",
                createdAt: "2026-12-22T10:00:00Z",
            },
        ];

        const history = buildProductStockHistory({
            productId: "p1",
            currentStock: -2,
            stockMovements: movements,
            stockConversions: [],
            compositeProductions: [],
        });

        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({
            id: "valid",
            delta: -4,
            stockAfter: -2,
            stockBefore: 2,
        });
    });

    it("Firestore Timestamp 形式の createdAt でもナノ秒を含めて降順に並べる", () => {
        const movements: StockMovement[] = [
            {
                id: "first",
                productId: "p1",
                productName: "商品A",
                type: "in",
                quantity: 5,
                reason: "purchase",
                date: "2026-12-25",
                createdAt: { seconds: 1766620800, nanoseconds: 100_000_000 },
            },
            {
                id: "second",
                productId: "p1",
                productName: "商品A",
                type: "out",
                quantity: 2,
                reason: "sale",
                date: "2026-12-25",
                createdAt: { seconds: 1766620800, nanoseconds: 500_000_000 },
            },
        ];

        const history = buildProductStockHistory({
            productId: "p1",
            currentStock: 3,
            stockMovements: movements,
            stockConversions: [],
            compositeProductions: [],
        });

        expect(history.map((h) => ({ id: h.id, stockAfter: h.stockAfter }))).toEqual([
            { id: "second", stockAfter: 3 },
            { id: "first", stockAfter: 5 },
        ]);
    });

    it("後日登録（登録日時が後）の入庫があっても、伝票日順に残高を逆算する", () => {
        const movements: StockMovement[] = [
            {
                id: "m-in-late-registered",
                productId: "p1",
                productName: "商品A",
                type: "in",
                quantity: 10,
                reason: "purchase",
                date: "2026-12-23",
                createdAt: "2026-12-25T10:00:00Z",
            },
            {
                id: "m-out",
                productId: "p1",
                productName: "商品A",
                type: "out",
                quantity: 4,
                reason: "sale",
                date: "2026-12-24",
                createdAt: "2026-12-24T10:00:00Z",
            },
        ];

        const history = buildProductStockHistory({
            productId: "p1",
            currentStock: 6,
            stockMovements: movements,
            stockConversions: [],
            compositeProductions: [],
        });

        expect(history.map((h) => ({
            id: h.id,
            date: h.date,
            delta: h.delta,
            stockAfter: h.stockAfter,
            stockBefore: h.stockBefore,
        }))).toEqual([
            { id: "m-out", date: "2026-12-24", delta: -4, stockAfter: 6, stockBefore: 10 },
            { id: "m-in-late-registered", date: "2026-12-23", delta: 10, stockAfter: 10, stockBefore: 0 },
        ]);
    });
});
