// src/app/api/shopify/sync/route.ts

import { NextResponse } from "next/server";
import { adminDb, FieldValue } from "@/lib/firebase-admin";
import { getShopifyProduct, getShopifyOrders, updateShopifyInventory } from "@/lib/shopify";
import { buildShopifyPreloadContext, processShopifyOrder } from "@/lib/shopify-processor";
import { withAuth, internalError, logError } from "@/lib/apiAuth";

export const POST = withAuth(async (_req, { uid }) => {
    try {
        if (!adminDb) {
            logError("Shopify Sync", new Error("adminDb is not initialized"));
            return internalError();
        }
        const db = adminDb;

        // 1. まずShopifyからの受注を取り込み、ローカル在庫を減算する（店舗・商品マスタを事前ロードしてN+1を解消）
        const [orders, preloadContext] = await Promise.all([
            getShopifyOrders(),
            buildShopifyPreloadContext(),
        ]);
        let newOrdersCount = 0;
        const processedOrders = [];

        for (const order of orders) {
            const result = await processShopifyOrder(order, preloadContext);
            if (result.success) {
                newOrdersCount++;
                processedOrders.push(result.orderId);
            }
        }

        // 2. 最新のローカル在庫を取得し、Shopifyへ在庫数をプッシュする
        const productsRef = db.collection("products");
        const querySnapshot = await productsRef.where("shopifySyncEnabled", "==", true).get();

        const syncResults = [];

        for (const productDoc of querySnapshot.docs) {
            const product = productDoc.data();
            if (product.isTrashed === true) continue;
            const variantIds = product.shopifyVariantIds || (product.shopifyVariantId ? [product.shopifyVariantId] : []);

            if (variantIds.length > 0) {
                const currentStock = product.stock || 0;
                let allSuccess = true;
                const syncedIds = [];

                for (const variantId of variantIds) {
                    try {
                        const success = await updateShopifyInventory(variantId, currentStock);
                        if (success) {
                            syncedIds.push(variantId);
                        } else {
                            allSuccess = false;
                        }
                    } catch (err) {
                        logError("Shopify Sync:variant", err, { productId: productDoc.id, variantId });
                        allSuccess = false;
                    }
                }

                if (syncedIds.length > 0) {
                    await productDoc.ref.update({
                        lastShopifySyncAt: FieldValue.serverTimestamp(),
                    });

                    syncResults.push({
                        id: productDoc.id,
                        name: product.name,
                        variantIds: syncedIds,
                        status: allSuccess ? "Synced" : "Partially Synced"
                    });
                }
            }
        }

        const logData = {
            type: 'Shopify',
            timestamp: FieldValue.serverTimestamp(),
            status: 'success',
            productCount: syncResults.length,
            orderCount: newOrdersCount,
            triggeredBy: uid,
            details: {
                syncedProducts: syncResults.map(p => p.name),
                newOrderIds: processedOrders
            }
        };
        await db.collection("sync_logs").add(logData);

        return NextResponse.json({
            success: true,
            syncedProducts: syncResults,
            newOrdersCount: newOrdersCount,
            newOrderIds: processedOrders,
            message: `Shopify同期が完了しました。${syncResults.length}件の商品と${newOrdersCount}件の注文を処理しました。`
        });

    } catch (error) {
        logError("Shopify Sync", error, { uid });
        return internalError();
    }
});
