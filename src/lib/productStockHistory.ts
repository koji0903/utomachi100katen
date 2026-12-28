import type { CompositeProduction, StockConversion, StockMovement } from "./store";

export interface ProductStockHistoryDetails {
    peerId: string;
    peerQty: number;
    isTo: boolean;
}

export interface ProductStockHistoryItem {
    id: string;
    date: string;
    createdAt?: unknown;
    type: 'in' | 'out' | 'adjustment';
    quantity: number;
    /** 符号付きの在庫変動量（入庫: +N, 出庫: -N, 調整: ±N） */
    delta: number;
    /** この移動の反映後における在庫数（現在庫からの逆算） */
    stockAfter: number;
    /** この移動の反映前における在庫数 */
    stockBefore: number;
    reason: string;
    remarks?: string;
    referenceId?: string;
    source: 'movement' | 'conversion' | 'production';
    details?: ProductStockHistoryDetails;
}

export interface BuildProductStockHistoryParams {
    productId: string;
    currentStock: number;
    stockMovements: StockMovement[];
    stockConversions: StockConversion[];
    compositeProductions: CompositeProduction[];
}

export function getStockMovementDelta(type: 'in' | 'out' | 'adjustment', quantity: number): number {
    const qty = Number(quantity) || 0;
    if (type === 'in') return Math.abs(qty);
    if (type === 'out') return -Math.abs(qty);
    return qty;
}

function getDateSortKey(date?: string): number {
    if (!date) return 0;
    const ms = new Date(date).getTime();
    return Number.isNaN(ms) ? 0 : ms;
}

function getSortTimestamp(item: { createdAt?: unknown; date?: string }): number {
    const createdAt = item.createdAt as { seconds?: number; nanoseconds?: number } | string | number | Date | undefined;
    if (createdAt && typeof createdAt === 'object' && typeof (createdAt as { seconds?: number }).seconds === 'number') {
        const ts = createdAt as { seconds: number; nanoseconds?: number };
        return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
    }
    if (createdAt instanceof Date) {
        const ms = createdAt.getTime();
        if (!Number.isNaN(ms)) return ms;
    } else if (typeof createdAt === 'string' || typeof createdAt === 'number') {
        const ms = new Date(createdAt).getTime();
        if (!Number.isNaN(ms)) return ms;
    }
    if (item.date) {
        const ms = new Date(item.date).getTime();
        if (!Number.isNaN(ms)) return ms;
    }
    return 0;
}

interface RawHistoryItem {
    id: string;
    date: string;
    createdAt?: unknown;
    type: 'in' | 'out' | 'adjustment';
    quantity: number;
    delta: number;
    reason: string;
    remarks?: string;
    referenceId?: string;
    source: 'movement' | 'conversion' | 'production';
    details?: ProductStockHistoryDetails;
}

/**
 * 指定商品の在庫移動・在庫変換・商品制作の履歴を時系列降順で統合し、
 * 現在庫から逆算した各時点の在庫数（stockAfter / stockBefore）を付与する。
 */
export function buildProductStockHistory({
    productId,
    currentStock,
    stockMovements,
    stockConversions,
    compositeProductions,
}: BuildProductStockHistoryParams): ProductStockHistoryItem[] {
    const items: RawHistoryItem[] = [];
    const conversionById = new Map(stockConversions.map((c) => [c.id, c]));
    const recordedConversionIds = new Set<string>();
    const recordedProductionIds = new Set<string>();

    // 1. Stock Movements（実在庫変動の正本）
    for (const m of stockMovements) {
        if (m.isTrashed || m.productId !== productId) continue;

        let source: RawHistoryItem['source'] = 'movement';
        let details: ProductStockHistoryDetails | undefined;

        if (m.reason === 'conversion' && m.referenceId) {
            recordedConversionIds.add(m.referenceId);
            const conv = conversionById.get(m.referenceId);
            const isCancellation = typeof m.remarks === 'string' && m.remarks.includes('取消');
            if (conv && !isCancellation) {
                if (conv.inputProductId === productId && m.type === 'out') {
                    source = 'conversion';
                    details = { peerId: conv.outputProductId, peerQty: conv.outputQty, isTo: true };
                } else if (conv.outputProductId === productId && m.type === 'in') {
                    source = 'conversion';
                    details = { peerId: conv.inputProductId, peerQty: conv.inputQty, isTo: false };
                }
            }
        } else if (m.reason === 'production' && m.referenceId) {
            recordedProductionIds.add(m.referenceId);
            source = 'production';
        }

        items.push({
            id: m.id,
            date: m.date,
            createdAt: m.createdAt,
            type: m.type,
            quantity: m.quantity,
            delta: getStockMovementDelta(m.type, m.quantity),
            reason: m.reason,
            remarks: m.remarks,
            referenceId: m.referenceId,
            source,
            details,
        });
    }

    // 2. Stock Conversions（stock_movements に未記録の過去データのみ補完）
    for (const c of stockConversions) {
        if (c.isTrashed || recordedConversionIds.has(c.id)) continue;
        if (c.inputProductId !== productId && c.outputProductId !== productId) continue;

        const isInput = c.inputProductId === productId;
        const type: 'in' | 'out' = isInput ? 'out' : 'in';
        const quantity = isInput ? c.inputQty : c.outputQty;
        items.push({
            id: c.id,
            date: c.date,
            createdAt: c.createdAt,
            type,
            quantity,
            delta: getStockMovementDelta(type, quantity),
            reason: 'conversion',
            remarks: c.notes,
            referenceId: c.id,
            source: 'conversion',
            details: isInput
                ? { peerId: c.outputProductId, peerQty: c.outputQty, isTo: true }
                : { peerId: c.inputProductId, peerQty: c.inputQty, isTo: false },
        });
    }

    // 3. Composite Productions（stock_movements に未記録の過去データのみ補完）
    for (const p of compositeProductions) {
        if (p.isTrashed || recordedProductionIds.has(p.id)) continue;
        const isMain = p.productId === productId;
        const componentQty = (p.components || [])
            .filter((c) => c.productId === productId)
            .reduce((sum, c) => sum + (Number(c.quantity) || 0), 0);
        if (!isMain && componentQty === 0) continue;

        const type: 'in' | 'out' = isMain ? 'in' : 'out';
        const quantity = isMain ? p.quantity : componentQty;
        items.push({
            id: p.id,
            date: p.date,
            createdAt: p.createdAt,
            type,
            quantity,
            delta: getStockMovementDelta(type, quantity),
            reason: 'production',
            remarks: p.notes,
            referenceId: p.id,
            source: 'production',
        });
    }

    // 伝票日（date）の新しい順（降順）に並び替え、同日の場合は登録日時（createdAt）の新しい順にする
    items.sort((a, b) => {
        const dateA = getDateSortKey(a.date);
        const dateB = getDateSortKey(b.date);
        if (dateA !== dateB) return dateB - dateA;
        const valA = getSortTimestamp(a);
        const valB = getSortTimestamp(b);
        if (valA !== valB) return valB - valA;
        return (b.id || "").localeCompare(a.id || "");
    });

    // 現在庫から降順に逆算して各時点の在庫数を付与
    let runningStock = Number.isFinite(currentStock) ? currentStock : 0;
    return items.map((item) => {
        const stockAfter = runningStock;
        const stockBefore = stockAfter - item.delta;
        runningStock = stockBefore;
        return {
            ...item,
            stockAfter,
            stockBefore,
        };
    });
}
