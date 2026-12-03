import { saleLineAmount } from "./accountingConsistency";
export type InventoryEffect = {
    scope: "main" | "store";
    productId: string;
    quantity: number;
    storeId?: string;
};

export const PURCHASE_STATUS_ORDER = [
    'ordered_pending',
    'ordered',
    'waiting',
    'partially_received',
    'received',
    'paid',
] as const;

type QuantityBearingPurchaseItem = {
    quantity: number;
    receivedQuantity: number;
};

export function mergePurchaseItemUpdate<T extends QuantityBearingPurchaseItem>(
    item: T,
    updates: Partial<T>,
    isFullyReceived: boolean,
): T {
    const next = { ...item, ...updates } as T;

    if (isFullyReceived && updates.quantity !== undefined && updates.receivedQuantity === undefined
        && (item.receivedQuantity == null || item.receivedQuantity === item.quantity)) {
        next.receivedQuantity = next.quantity;
    } else if (next.receivedQuantity > next.quantity) {
        next.receivedQuantity = next.quantity;
    }

    return next;
}

type PurchaseLike = {
    status: string;
    isTrashed?: boolean;
    items?: Array<{
        productId: string;
        quantity: number;
        receivedQuantity?: number;
    }>;
};

type ProductLike = {
    id: string;
    name?: string;
    variantName?: string;
    isComposite?: boolean;
    components?: Array<{ productId: string; quantity: number }>;
};

type StoreLike = {
    id: string;
    type?: string;
};

type SaleLike = {
    storeId: string;
    isTrashed?: boolean;
    items?: Array<{ productId: string; quantity: number }>;
    inventoryEffects?: InventoryEffect[];
};

type DeliveryNoteLike = {
    type: string;
    status: string;
    storeId?: string;
    linkedConsignmentStoreId?: string;
    skipInventoryAdjustment?: boolean;
    isTrashed?: boolean;
    details?: Array<{ productId?: string; label?: string; quantity: number }>;
    inventoryEffects?: InventoryEffect[];
};

type SaleTotalsLike = {
    items?: Array<{
        quantity?: number;
        subtotal?: number;
        priceAtSale?: number;
        commission?: number;
        netProfit?: number;
    }>;
    totalQuantity?: number;
    totalAmount?: number;
    totalCommission?: number;
    totalNetProfit?: number;
};

type DailyReportLike = {
    type: string;
    storeId?: string;
    isTrashed?: boolean;
    restocking?: Array<{ productId: string; qty: number }>;
    promotions?: Array<{ productId: string; qty: number }>;
};

const effectKey = (effect: InventoryEffect) =>
    `${effect.scope}:${effect.storeId || "main"}:${effect.productId}`;

export function mergeInventoryEffects(effects: InventoryEffect[]): InventoryEffect[] {
    const merged = new Map<string, InventoryEffect>();

    for (const effect of effects) {
        if (!effect.productId || !Number.isFinite(effect.quantity) || effect.quantity === 0) continue;
        const key = effectKey(effect);
        const current = merged.get(key);
        merged.set(key, current
            ? { ...current, quantity: current.quantity + effect.quantity }
            : { ...effect });
    }

    return [...merged.values()].filter(effect => effect.quantity !== 0);
}

export function getPurchaseInventoryEffects(purchase?: PurchaseLike | null): InventoryEffect[] {
    if (!purchase || purchase.isTrashed) return [];
    if (!['partially_received', 'received', 'paid'].includes(purchase.status)) return [];

    return mergeInventoryEffects((purchase.items || []).map(item => {
        const isFullyReceived = purchase.status === 'received' || purchase.status === 'paid';
        // received/paid時は未設定(undefined)の場合のみ発注数(quantity)を全数反映し、明示的な0(欠品)は尊重する
        const receivedQuantity = isFullyReceived
            ? (item.receivedQuantity ?? item.quantity)
            : (item.receivedQuantity ?? 0);
        return { scope: 'main' as const, productId: item.productId, quantity: receivedQuantity };
    }));
}

export function getSaleInventoryEffects(
    sale: SaleLike | null | undefined,
    products: ProductLike[],
    stores: StoreLike[],
): InventoryEffect[] {
    if (!sale || sale.isTrashed) return [];
    // 空配列も「在庫調整を意図的に行わなかった」という確定スナップショットとして扱う
    if (sale.inventoryEffects) return mergeInventoryEffects(sale.inventoryEffects);

    const store = stores.find(item => item.id === sale.storeId);
    const isConsignment = store?.type === 'A' || store?.type === 'consignment';
    const scope = isConsignment ? 'store' as const : 'main' as const;

    const effects: InventoryEffect[] = [];
    for (const item of sale.items || []) {
        const product = products.find(candidate => candidate.id === item.productId);
        if (!product) continue;

        if (product.isComposite && product.components?.length) {
            for (const component of product.components) {
                effects.push({
                    scope,
                    storeId: isConsignment ? sale.storeId : undefined,
                    productId: component.productId,
                    quantity: -(component.quantity * item.quantity),
                });
            }
        } else {
            effects.push({
                scope,
                storeId: isConsignment ? sale.storeId : undefined,
                productId: product.id,
                quantity: -item.quantity,
            });
        }
    }

    return mergeInventoryEffects(effects);
}

export function getDeliveryNoteInventoryEffects(
    document: DeliveryNoteLike | null | undefined,
    products: ProductLike[],
    stores: Array<StoreLike & { linkedConsignmentStoreId?: string }>,
): InventoryEffect[] {
    if (!document || document.isTrashed || document.type !== 'delivery_note' || document.status !== 'issued') return [];
    // 保存済みスナップショットを優先し、後日のセット商品構成変更による差し戻し誤差を防ぐ。
    if (document.inventoryEffects) return mergeInventoryEffects(document.inventoryEffects);

    const recipientStore = document.storeId
        ? stores.find(store => store.id === document.storeId)
        : undefined;
    const isLinkedConsignment = Boolean(
        document.linkedConsignmentStoreId || recipientStore?.linkedConsignmentStoreId,
    );
    const shouldSkip = document.skipInventoryAdjustment ?? isLinkedConsignment;
    if (shouldSkip) return [];

    const effects: InventoryEffect[] = [];
    for (const item of document.details || []) {
        if (!Number.isFinite(item.quantity) || item.quantity <= 0) continue;
        const product = products.find(candidate =>
            (item.productId && candidate.id === item.productId) ||
            (item.label && (
                candidate.name === item.label ||
                (candidate.variantName && `${candidate.name} (${candidate.variantName})` === item.label) ||
                (candidate.variantName && `${candidate.name}(${candidate.variantName})` === item.label)
            ))
        );
        if (!product) continue;

        if (product.isComposite && product.components?.length) {
            for (const component of product.components) {
                effects.push({
                    scope: 'main',
                    productId: component.productId,
                    quantity: -(component.quantity * item.quantity),
                });
            }
        } else {
            effects.push({ scope: 'main', productId: product.id, quantity: -item.quantity });
        }
    }

    return mergeInventoryEffects(effects);
}

export function getPersistedDeliveryNoteInventoryEffects(
    document: DeliveryNoteLike,
    products: ProductLike[],
    stores: Array<StoreLike & { linkedConsignmentStoreId?: string }>,
    hasInventoryHistory: boolean,
): InventoryEffect[] {
    if (document.inventoryEffects !== undefined || hasInventoryHistory) {
        return getDeliveryNoteInventoryEffects(document, products, stores);
    }
    return [];
}

export function diffInventoryEffects(
    previous: InventoryEffect[],
    next: InventoryEffect[],
): InventoryEffect[] {
    return mergeInventoryEffects([
        ...previous.map(effect => ({ ...effect, quantity: -effect.quantity })),
        ...next,
    ]);
}

export function getUpdatedSaleInventoryEffects(
    previous: SaleLike,
    next: SaleLike,
    products: ProductLike[],
    stores: StoreLike[],
): InventoryEffect[] {
    const countItems = (sale: SaleLike) => mergeInventoryEffects((sale.items ?? []).map(item => ({
        scope: 'main',
        productId: item.productId,
        quantity: item.quantity,
    })));
    if (previous.storeId === next.storeId && diffInventoryEffects(countItems(previous), countItems(next)).length === 0) {
        return getSaleInventoryEffects(previous, products, stores);
    }
    return getSaleInventoryEffects(next, products, stores);
}

export function getDailyReportInventoryEffects(
    report: DailyReportLike | null | undefined,
    stores: StoreLike[],
    products: ProductLike[] = [],
): InventoryEffect[] {
    if (!report || report.isTrashed) return [];
    const effects: InventoryEffect[] = [];
    const store = report.storeId ? stores.find(item => item.id === report.storeId) : undefined;
    const isConsignment = store?.type === 'A' || store?.type === 'consignment';

    if (report.type === 'store' && report.storeId && isConsignment) {
        for (const item of report.restocking || []) {
            const product = products.find(candidate => candidate.id === item.productId);
            if (product?.isComposite && product.components?.length) {
                for (const component of product.components) {
                    const compQty = component.quantity * item.qty;
                    effects.push({ scope: 'main', productId: component.productId, quantity: -compQty });
                    effects.push({ scope: 'store', storeId: report.storeId, productId: component.productId, quantity: compQty });
                }
            } else {
                effects.push({ scope: 'main', productId: item.productId, quantity: -item.qty });
                effects.push({ scope: 'store', storeId: report.storeId, productId: item.productId, quantity: item.qty });
            }
        }
    }
    for (const item of report.promotions || []) {
        const product = products.find(candidate => candidate.id === item.productId);
        if (product?.isComposite && product.components?.length) {
            for (const component of product.components) {
                effects.push({ scope: 'main', productId: component.productId, quantity: -(component.quantity * item.qty) });
            }
        } else {
            effects.push({ scope: 'main', productId: item.productId, quantity: -item.qty });
        }
    }

    return mergeInventoryEffects(effects);
}

export function normalizeSaleTotals<T extends SaleTotalsLike>(sale: T): T & Required<Pick<SaleTotalsLike,
    'totalQuantity' | 'totalAmount' | 'totalCommission' | 'totalNetProfit'
>> {
    const items = sale.items || [];
    const totalQuantity = sale.totalQuantity ?? items.reduce((sum, item) => sum + (item.quantity || 0), 0);
    const totalAmount = sale.totalAmount ?? items.reduce((sum, item) => sum + saleLineAmount(item), 0);
    const totalCommission = sale.totalCommission ?? items.reduce((sum, item) => sum + (item.commission || 0), 0);
    const totalNetProfit = sale.totalNetProfit ?? items.reduce(
        (sum, item) => sum + (item.netProfit ?? (saleLineAmount(item) - (item.commission || 0))),
        0,
    );

    return { ...sale, totalQuantity, totalAmount, totalCommission, totalNetProfit };
}
