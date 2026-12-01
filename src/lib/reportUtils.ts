// src/lib/reportUtils.ts
import { isOperatingExpense, saleLineAmount } from "@/lib/accountingConsistency";
import { Sale, Product, RetailStore, DailyReport, SpotRecipient } from "./store";
import { Expense } from "./types/expense";

export interface ReportData {
    period: {
        start: string;
        end: string;
    };
    weeklySales: {
        currentAmount: number;
        previousAmount: number;
        growthRate: number;
    };
    storeRanking: {
        name: string;
        amount: number;
    }[];
    productRanking: {
        name: string;
        quantity: number;
    }[];
    forecast: {
        nextWeekPredictedAmount: number;
        trend: 'up' | 'down' | 'stable';
    };
    restockingRecommendations: {
        productId: string;
        productName: string;
        currentStock: number;
        estimatedDaysLeft: number;
        recommendedQty: number;
    }[];
}

function getLocalDateString(d: Date = new Date()): string {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

export function generateReportData(
    sales: Sale[],
    products: Product[],
    retailStores: RetailStore[],
    dailyReports: DailyReport[],
    spotRecipients: SpotRecipient[]
): ReportData {
    const now = new Date();
    const todayStr = getLocalDateString(now);

    // 1. Weekly Sales Calculation
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(now.getDate() - 7);
    const sevenDaysAgoStr = getLocalDateString(sevenDaysAgo);

    const fourteenDaysAgo = new Date(now);
    fourteenDaysAgo.setDate(now.getDate() - 14);
    const fourteenDaysAgoStr = getLocalDateString(fourteenDaysAgo);

    const currentWeekSales = sales.filter(s => !s.isTrashed && s.type === 'daily' && s.period >= sevenDaysAgoStr && s.period <= todayStr);
    const previousWeekSales = sales.filter(s => !s.isTrashed && s.type === 'daily' && s.period >= fourteenDaysAgoStr && s.period < sevenDaysAgoStr);

    const currentAmount = currentWeekSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const previousAmount = previousWeekSales.reduce((sum, s) => sum + s.totalAmount, 0);
    const growthRate = previousAmount === 0 ? 0 : ((currentAmount - previousAmount) / previousAmount) * 100;

    // 2. Store Ranking
    const storeTotals: Record<string, number> = {};
    currentWeekSales.forEach(s => {
        storeTotals[s.storeId] = (storeTotals[s.storeId] || 0) + s.totalAmount;
    });
    const storeRanking = Object.entries(storeTotals)
        .map(([id, amount]) => {
            const store = retailStores.find(rs => rs.id === id);
            const spot = !store ? spotRecipients.find(sr => sr.id === id) : null;
            return {
                name: store?.name || spot?.name || "Unknown Store",
                amount
            };
        })
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 5);

    // 3. Product Ranking
    const productTotals: Record<string, number> = {};
    currentWeekSales.forEach(s => {
        s.items.forEach(item => {
            productTotals[item.productId] = (productTotals[item.productId] || 0) + item.quantity;
        });
    });
    const productRanking = Object.entries(productTotals)
        .map(([id, quantity]) => ({
            name: products.find(p => p.id === id)?.name || "Unknown Product",
            quantity
        }))
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 5);

    // 4. Forecast Logic (Simple 4-week MA)
    const twentyEightDaysAgo = new Date();
    twentyEightDaysAgo.setDate(now.getDate() - 28);
    const twentyEightDaysAgoStr = getLocalDateString(twentyEightDaysAgo);

    const lastFourWeeksSales = sales.filter(s => !s.isTrashed && s.type === 'daily' && s.period >= twentyEightDaysAgoStr && s.period < todayStr);
    const avgWeeklyAmount = lastFourWeeksSales.reduce((sum, s) => sum + s.totalAmount, 0) / 4;

    // Trend detection
    let trend: 'up' | 'down' | 'stable' = 'stable';
    if (growthRate > 5) trend = 'up';
    else if (growthRate < -5) trend = 'down';

    const nextWeekPredictedAmount = Math.round(avgWeeklyAmount * (1 + growthRate / 100));

    // 5. Restocking Recommendations
    // Calculate daily velocity (last 14 days)
    const velocityMap: Record<string, number> = {};
    const last14DaysSales = sales.filter(s => !s.isTrashed && s.type === 'daily' && s.period >= fourteenDaysAgoStr && s.period < todayStr);

    last14DaysSales.forEach(s => {
        s.items.forEach(item => {
            velocityMap[item.productId] = (velocityMap[item.productId] || 0) + (item.quantity / 14);
        });
    });

    const restockingRecommendations = products
        .filter(p => !p.isTrashed)
        .map(p => {
            const velocity = velocityMap[p.id] || 0;
            const currentStock = p.stock || 0;
            const estimatedDaysLeft = velocity === 0 ? 999 : Math.round(currentStock / velocity);

            // Recommend if stock is below threshold or runs out in < 10 days
            const threshold = p.alertThreshold || 10;
            const needsRestock = currentStock <= threshold || estimatedDaysLeft < 10;

            if (needsRestock) {
                return {
                    productId: p.id,
                    productName: p.name,
                    currentStock,
                    estimatedDaysLeft,
                    recommendedQty: Math.max(0, Math.round(velocity * 14) - currentStock) // Aim for 14 days of stock
                };
            }
            return null;
        })
        .filter((r): r is NonNullable<typeof r> => r !== null)
        .sort((a, b) => a.estimatedDaysLeft - b.estimatedDaysLeft)
        .slice(0, 10);

    return {
        period: {
            start: sevenDaysAgoStr,
            end: todayStr
        },
        weeklySales: {
            currentAmount,
            previousAmount,
            growthRate
        },
        storeRanking,
        productRanking,
        forecast: {
            nextWeekPredictedAmount,
            trend
        },
        restockingRecommendations
    };
}

export interface MonthlySalesReportData {
    month: string; // YYYY-MM
    totals: {
        storeId: string;
        storeName: string;
        items: {
            productId: string;
            productName: string;
            quantity: number;
            amount: number;
        }[];
        storeTotalAmount: number;
        storeTotalQuantity: number;
    }[];
    grandTotalAmount: number;
    grandTotalQuantity: number;
    
    // 【NEW】損益関連フィールドの追加
    totalCost: number;
    totalCommissions: number;
    totalExpenses: number;
    expenseDetails: { category: string; amount: number }[];
    netProfit: number;
}

export function generateMonthlySalesReport(
    targetMonth: string, // YYYY-MM
    sales: Sale[],
    products: Product[],
    retailStores: RetailStore[],
    spotRecipients: SpotRecipient[],
    expenses: Expense[] = []
): MonthlySalesReportData {
    const monthSales = sales.filter(s => (s.period || '').startsWith(targetMonth) && !s.isTrashed);
    
    const storeMap: Record<string, { 
        storeName: string; 
        items: Record<string, { productName: string; quantity: number; amount: number }>;
        storeTotalAmount: number;
        storeTotalQuantity: number;
    }> = {};

    let totalCost = 0;
    let totalCommissions = 0;
    monthSales.forEach(sale => {
        const store = retailStores.find(rs => rs.id === sale.storeId);
        const spot = !store ? spotRecipients.find(sr => sr.id === sale.storeId) : null;
        const storeId = sale.storeId;
        const storeName = store?.name || spot?.name || "未知の店舗";

        if (!storeMap[storeId]) {
            storeMap[storeId] = { storeName, items: {}, storeTotalAmount: 0, storeTotalQuantity: 0 };
        }

        storeMap[storeId].storeTotalAmount += sale.totalAmount;
        totalCommissions += sale.totalCommission;
        sale.items.forEach(item => {
            const product = products.find(p => p.id === item.productId);
            totalCost += item.quantity * (product?.costPrice ?? 0);
            const productId = item.productId;
            const productName = product ? `${product.name}${product.variantName ? " " + product.variantName : ""}` : "未知の商品";

            if (!storeMap[storeId].items[productId]) {
                storeMap[storeId].items[productId] = { productName, quantity: 0, amount: 0 };
            }

            storeMap[storeId].items[productId].quantity += item.quantity;
            storeMap[storeId].items[productId].amount += saleLineAmount(item);
            storeMap[storeId].storeTotalQuantity += item.quantity;
        });
    });

    const totals = Object.entries(storeMap).map(([storeId, data]) => ({
        storeId,
        storeName: data.storeName,
        items: Object.entries(data.items).map(([productId, itemData]) => ({
            productId,
            productName: itemData.productName,
            quantity: itemData.quantity,
            amount: itemData.amount
        })).sort((a, b) => b.amount - a.amount),
        storeTotalAmount: data.storeTotalAmount,
        storeTotalQuantity: data.storeTotalQuantity
    })).sort((a, b) => b.storeTotalAmount - a.storeTotalAmount);

    const grandTotalAmount = totals.reduce((sum, t) => sum + t.storeTotalAmount, 0);
    const grandTotalQuantity = totals.reduce((sum, t) => sum + t.storeTotalQuantity, 0);

    // 【NEW】経費集計ロジックの組み込み
    const monthExpenses = expenses.filter(e => 
        (e.date || '').startsWith(targetMonth) && 
        isOperatingExpense(e)
    );
    const totalExpenses = monthExpenses.reduce((sum, e) => sum + e.amount, 0);

    // カテゴリ別経費の集計
    const expenseCategoryMap: Record<string, number> = {};
    monthExpenses.forEach(e => {
        const cat = e.category || "その他";
        expenseCategoryMap[cat] = (expenseCategoryMap[cat] || 0) + e.amount;
    });
    const expenseDetails = Object.entries(expenseCategoryMap)
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount);

    const netProfit = grandTotalAmount - totalCommissions - totalCost - totalExpenses;

    return {
        month: targetMonth,
        totals,
        grandTotalAmount,
        grandTotalQuantity,
        totalCost,
        totalCommissions,
        totalExpenses,
        expenseDetails,
        netProfit
    };
}
