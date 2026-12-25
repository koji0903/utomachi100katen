// src/lib/shopify-processor.ts

import { adminDb, FieldValue } from "@/lib/firebase-admin";
import { ShopifyOrder } from "./shopify";

export interface ShopifyPreloadProduct {
    id: string;
    ref: FirebaseFirestore.DocumentReference;
    data: FirebaseFirestore.DocumentData;
}

export interface ShopifyPreloadContext {
    shopifyStore: { id: string; name: string } | null;
    productsByVariantId: Map<string, ShopifyPreloadProduct>;
    productsById: Map<string, ShopifyPreloadProduct>;
}

/**
 * Shopify 同期バッチ用に店舗・商品マスタを事前ロードし、注文ループ内の N+1 クエリを解消します。
 */
export async function buildShopifyPreloadContext(): Promise<ShopifyPreloadContext> {
    if (!adminDb) {
        throw new Error("adminDb is not initialized");
    }
    const [storeSnap, productsSnap] = await Promise.all([
        adminDb.collection("retailStores").where("name", "==", "Shopify").get(),
        adminDb.collection("products").get(),
    ]);

    const activeStoreDoc = storeSnap.docs.find(candidate => candidate.data().isTrashed !== true);
    const shopifyStore = activeStoreDoc
        ? { id: activeStoreDoc.id, name: activeStoreDoc.data().name }
        : null;

    const productsByVariantId = new Map<string, ShopifyPreloadProduct>();
    const productsById = new Map<string, ShopifyPreloadProduct>();

    for (const pDoc of productsSnap.docs) {
        const pData = pDoc.data();
        if (pData.isTrashed === true) continue;
        const entry: ShopifyPreloadProduct = { id: pDoc.id, ref: pDoc.ref, data: pData };
        productsById.set(pDoc.id, entry);

        if (Array.isArray(pData.shopifyVariantIds)) {
            for (const vid of pData.shopifyVariantIds) {
                if (typeof vid === "string" && vid && !productsByVariantId.has(vid)) {
                    productsByVariantId.set(vid, entry);
                }
            }
        }
        if (typeof pData.shopifyVariantId === "string" && pData.shopifyVariantId && !productsByVariantId.has(pData.shopifyVariantId)) {
            productsByVariantId.set(pData.shopifyVariantId, entry);
        }
    }

    return { shopifyStore, productsByVariantId, productsById };
}

/**
 * Shopify の注文データを本システムの Firestore に反映します
 */
export async function processShopifyOrder(order: ShopifyOrder, preload?: ShopifyPreloadContext) {
    console.log(`[Shopify Processor] Processing order: ${order.shopifyOrderId}`);

    if (!adminDb) {
        throw new Error("adminDb is not initialized");
    }
    const db = adminDb;

    // 1. 販売店舗「Shopify」を取得
    let shopifyStore: { id: string, name: string } | null = null;
    if (preload) {
        shopifyStore = preload.shopifyStore;
    } else {
        const storesRef = db.collection("retailStores");
        const storeSnap = await storesRef
            .where("name", "==", "Shopify")
            .get();

        const activeStoreDoc = storeSnap.docs.find(candidate => candidate.data().isTrashed !== true);
        if (activeStoreDoc) {
            shopifyStore = { id: activeStoreDoc.id, name: activeStoreDoc.data().name };
        }
    }

    if (!shopifyStore) {
        console.warn(`[Shopify Processor] Retail store 'Shopify' not found. Skipping order ${order.shopifyOrderId} without inventory deduction.`);
        return { success: false, reason: "store_not_found" };
    }

    // 2. 重複チェック（決定論的IDを先に1 Readで確認し、無ければ旧ランダムID互換検索）
    const deterministicTxRef = db.collection("transactions").doc(`shopify_${order.shopifyOrderId}`);
    const deterministicSnap = await deterministicTxRef.get();
    if (deterministicSnap.exists) {
        console.log(`[Shopify Processor] Order ${order.shopifyOrderId} already exists. Skipping.`);
        return { success: false, reason: "duplicate" };
    }
    const existingDocs = await db.collection("transactions")
        .where("shopifyOrderId", "==", order.shopifyOrderId)
        .limit(1)
        .get();

    if (!existingDocs.empty) {
        console.log(`[Shopify Processor] Order ${order.shopifyOrderId} already exists. Skipping.`);
        return { success: false, reason: "duplicate" };
    }

    const orderDate = (() => {
        const d = order.createdAt ? new Date(order.createdAt) : new Date();
        const ts = Number.isNaN(d.getTime()) ? Date.now() : d.getTime();
        return new Date(ts + 9 * 60 * 60 * 1000).toISOString().split('T')[0];
    })();

    const customerNameStr = order.customer
        ? `${order.customer.lastName} ${order.customer.firstName}`.trim() || order.customer.email
        : (shopifyStore ? shopifyStore.name : "Shopify Customer");

    // リピーター判定 (Firestore count() 集計クエリでドキュメント実体 Read を回避)
    let ordersCount = 1;
    if (order.customer?.id) {
        const countSnap = await db.collection("transactions")
            .where("shopifyCustomerId", "==", order.customer.id)
            .count()
            .get();
        ordersCount = countSnap.data().count + 1;
    } else if (order.customer?.email) {
        const countSnap = await db.collection("transactions")
            .where("customerEmail", "==", order.customer.email)
            .count()
            .get();
        ordersCount = countSnap.data().count + 1;
    }

    const newTransactionRef = deterministicTxRef;
    const transactionData = {
        customerName: customerNameStr,
        customerEmail: order.customer?.email || null,
        shopifyCustomerId: order.customer?.id || null,
        isRepeatCustomer: ordersCount > 1,
        shopifyOrdersCount: ordersCount,
        storeId: shopifyStore?.id || null,
        storeName: shopifyStore?.name || null,
        recipientType: "store",
        channel: "EC",
        transactionType: "Shopify注文",
        orderDate: orderDate,
        transactionStatus: "受注",
        subtotal: order.totalPrice,
        tax: 0,
        totalAmount: order.totalPrice,
        paidAmount: order.financialStatus === "paid" ? order.totalPrice : 0,
        balanceAmount: order.financialStatus === "paid" ? 0 : order.totalPrice,
        remarks: `Shopify Order ID: ${order.shopifyOrderId}`,
        shopifyOrderId: order.shopifyOrderId,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
    };

    // 3. 必要な商品情報をトランザクションの前に取得し、同一商品の数量を集約する
    const productUpdatesMap = new Map<string, {
        docRef: FirebaseFirestore.DocumentReference;
        productId: string;
        productName: string;
        quantity: number;
    }>();
    const saleItems: any[] = [];
    
    for (const item of order.lineItems) {
        if (!item.variantId) continue;

        let resolvedProduct: ShopifyPreloadProduct | undefined;
        if (preload) {
            resolvedProduct = preload.productsByVariantId.get(item.variantId);
        } else {
            // 1. shopifyVariantIds の配列に含まれるか検索
            let pSnap = await db.collection("products")
                .where("shopifyVariantIds", "array-contains", item.variantId)
                .get();

            let productDoc = pSnap.docs.find(candidate => candidate.data().isTrashed !== true);

            // 2. 有効な商品が見つからなければ、後方互換性のため従来の shopifyVariantId (等価) で検索
            if (!productDoc) {
                pSnap = await db.collection("products")
                    .where("shopifyVariantId", "==", item.variantId)
                    .get();
                productDoc = pSnap.docs.find(candidate => candidate.data().isTrashed !== true);
            }
            if (productDoc) {
                resolvedProduct = { id: productDoc.id, ref: productDoc.ref, data: productDoc.data() };
            }
        }

        if (resolvedProduct) {
            const pData = resolvedProduct.data;
            const isComposite = pData.isComposite === true && Array.isArray(pData.components) && pData.components.length > 0;

            if (isComposite) {
                for (const comp of pData.components) {
                    const compProductId = typeof comp?.productId === "string" ? comp.productId : "";
                    const compQty = Number(comp?.quantity) || 0;
                    if (!compProductId || compQty <= 0) continue;

                    let compEntry: ShopifyPreloadProduct | undefined;
                    if (preload) {
                        compEntry = preload.productsById.get(compProductId);
                    } else {
                        const compSnap = await db.collection("products").doc(compProductId).get();
                        if (compSnap.exists && compSnap.data()?.isTrashed !== true) {
                            compEntry = { id: compSnap.id, ref: compSnap.ref, data: compSnap.data() || {} };
                        }
                    }
                    if (!compEntry) {
                        console.warn(`[Shopify Processor] Component product ${compProductId} for composite ${resolvedProduct.id} not found or trashed. Skipping.`);
                        continue;
                    }
                    const deductQty = compQty * item.quantity;
                    const existing = productUpdatesMap.get(compProductId);
                    if (existing) {
                        existing.quantity += deductQty;
                    } else {
                        productUpdatesMap.set(compProductId, {
                            docRef: compEntry.ref,
                            productId: compProductId,
                            productName: String(compEntry.data.name || pData.name || "不明な商品"),
                            quantity: deductQty
                        });
                    }
                }
            } else {
                const existing = productUpdatesMap.get(resolvedProduct.id);
                if (existing) {
                    existing.quantity += item.quantity;
                } else {
                    productUpdatesMap.set(resolvedProduct.id, {
                        docRef: resolvedProduct.ref,
                        productId: resolvedProduct.id,
                        productName: pData.name,
                        quantity: item.quantity
                    });
                }
            }

            saleItems.push({
                productId: resolvedProduct.id,
                quantity: item.quantity,
                priceAtSale: item.price,
                subtotal: item.quantity * item.price,
                commission: 0,
                netProfit: item.quantity * item.price
            });
        }
    }

    // 4. 取引(Transaction)登録、明細登録、在庫減算、売上(Sales)登録をアトミックに書き込み
    const isDuplicateInTx = await db.runTransaction(async (txn: any) => {
        const existingTxDoc = await txn.get(newTransactionRef);
        if (existingTxDoc.exists) {
            return true;
        }

        txn.set(newTransactionRef, transactionData);

        for (const item of order.lineItems) {
            const itemRef = db.collection("transaction_items").doc();
            txn.set(itemRef, {
                transactionId: newTransactionRef.id,
                productName: `Shopify商品 (${item.sku || item.variantId})`,
                quantity: item.quantity,
                unitPrice: item.price,
                amount: item.quantity * item.price,
                taxRate: 10,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            });
        }

        for (const update of productUpdatesMap.values()) {
            // アトミックな在庫減算
            txn.update(update.docRef, {
                stock: FieldValue.increment(-update.quantity),
                updatedAt: FieldValue.serverTimestamp()
            });

            // 在庫移動記録
            const movementRef = db.collection("stock_movements").doc();
            txn.set(movementRef, {
                productId: update.productId,
                productName: update.productName,
                type: 'out',
                quantity: update.quantity,
                reason: 'sale',
                remarks: 'Shopify注文による自動減算',
                referenceId: newTransactionRef.id,
                date: orderDate,
                createdAt: FieldValue.serverTimestamp()
            });
        }

        if (shopifyStore && saleItems.length > 0) {
            const saleRef = db.collection("sales").doc(`shopify_${order.shopifyOrderId}`);
            const saleData = {
                storeId: shopifyStore.id,
                storeName: shopifyStore.name,
                recipientType: 'store',
                type: 'daily',
                period: orderDate,
                items: saleItems,
                totalQuantity: saleItems.reduce((sum, item) => sum + item.quantity, 0),
                totalAmount: order.totalPrice,
                totalCommission: 0,
                totalNetProfit: order.totalPrice,
                inventoryEffects: [...productUpdatesMap.values()].map(update => ({
                    scope: 'main',
                    productId: update.productId,
                    quantity: -update.quantity,
                })),
                isTrashed: false,
                transactionId: newTransactionRef.id,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            };
            txn.set(saleRef, saleData);
        }

        return false;
    });

    if (isDuplicateInTx) {
        console.log(`[Shopify Processor] Order ${order.shopifyOrderId} already exists in transaction. Skipping.`);
        return { success: false, reason: "duplicate" };
    }

    return { success: true, transactionId: newTransactionRef.id, orderId: order.shopifyOrderId };
}
