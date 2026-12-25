"use client";

import { japanDate } from "@/lib/businessDate";
import { useState, useMemo, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
    Calendar,
    Save,
    Store as StoreIcon,
    TrendingUp,
    BarChart3,
    CloudSun, Cloud, CloudRain, CloudSnow,
    Package, ChevronLeft,
    Sparkles, Edit2, Trash2, RotateCcw,
    ArrowUpDown, ChevronUp, ChevronDown, Target, RefreshCw, FileText, AlertCircle,
    Search, Filter, X, Check
} from "lucide-react";
import { useStore, Product, Sale } from "@/lib/store";
import { getHolidayName } from "@/lib/holidays";
import { SalesAnalysisTab } from "@/components/SalesAnalysisTab";
import { NumberInput } from "@/components/NumberInput";
import { showNotification } from "@/lib/notifications";
import { syncWithSquare } from "@/lib/square-sync-client";
import { resizeSaleLine, saleLineAmount, salesQuantities } from "@/lib/accountingConsistency";
import { recordHref, getSalesTab } from "@/lib/navigation";
import { apiFetch, checkIsDemoMode } from "@/lib/apiClient";
import { confirmDialog } from "@/lib/confirmDialog";

const BRAND = "#b27f79";
const BRAND_LIGHT = "#fdf5f5";

const WEATHER_ICON_SIZE_CLASS: Record<number, string> = {
    3: "w-3 h-3",
    4: "w-4 h-4",
    5: "w-5 h-5",
    6: "w-6 h-6",
    7: "w-7 h-7",
    8: "w-8 h-8",
};

// ─── Weather helpers ──────────────────────────────────────────────────────────
function WeatherIcon({ main, size = 4 }: { main?: string; size?: number }) {
    const cls = WEATHER_ICON_SIZE_CLASS[size] ?? "w-4 h-4";
    if (!main) return <CloudSun className={`${cls} text-slate-300`} aria-hidden="true" />;
    if (main.includes("Rain") || main.includes("Drizzle")) return <CloudRain className={`${cls} text-blue-400`} aria-hidden="true" />;
    if (main.includes("Snow")) return <CloudSnow className={`${cls} text-sky-300`} aria-hidden="true" />;
    if (main.includes("Cloud")) return <Cloud className={`${cls} text-slate-400`} aria-hidden="true" />;
    return <CloudSun className={`${cls} text-amber-400`} aria-hidden="true" />;
}

// ─── Sales Input Tab ──────────────────────────────────────────────────────────
function SalesInputTab({ editingSale, onClearEdit, onEditExisting }: { editingSale: Sale | null; onClearEdit: () => void; onEditExisting: (sale: Sale) => void }) {
    const { isLoaded, sales, products, brands, retailStores, spotRecipients, dailyWeather, dailyReports, addSale, updateSale, deleteSale, fetchAndSaveWeatherIfNeeded, mutateSales, mutateDailyReports, mutateTransactions, mutateTransactionItems } = useStore();


    const [selectedStoreId, setSelectedStoreId] = useState<string>(""); // Format: "type:id" (e.g. "store:xxx" or "spot:yyy")
    const [inputMode, setInputMode] = useState<'daily' | 'monthly'>('daily');
    const [targetDate, setTargetDate] = useState<string>(japanDate());
    const [targetMonth, setTargetMonth] = useState<string>(japanDate().slice(0, 7));
    const [lineQuantities, setLineQuantities] = useState<Record<number, number>>({});
    const [salesData, setSalesData] = useState<Record<string, number>>({});
    const [isSaving, setIsSaving] = useState(false);
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
    const [isSyncingSquare, setIsSyncingSquare] = useState(false);

    // Table quick filter states
    const [productSearchQuery, setProductSearchQuery] = useState<string>("");
    const [selectedBrandId, setSelectedBrandId] = useState<string>("");
    const [showEnteredOnly, setShowEnteredOnly] = useState<boolean>(false);

    // MQ states
    const [salesChannel, setSalesChannel] = useState<string>("店頭販売");
    const [shippingCost, setShippingCost] = useState<number>(0);
    const [platformFee, setPlatformFee] = useState<number>(0);
    const [packagingCost, setPackagingCost] = useState<number>(0);

    const handleSquareSync = async () => {
        if (!selectedStore?.squareLocationId) {
            showNotification("この店舗にはSquareの位置IDが設定されていません。", "error");
            return;
        }

        if (!await confirmDialog(`${selectedStore.name} のSquareデータを同期しますか？\n(全期間の注文取込と在庫の書き込みを行います)`, { confirmLabel: "同期する" })) {
            return;
        }

        setIsSyncingSquare(true);
        try {
            const result = await syncWithSquare(selectedStore.id);
            if (result.success) {
                showNotification(result.message, "success");
                // リフレッシュを強制実行
                await mutateSales();
                await mutateDailyReports();
                await mutateTransactions();
                await mutateTransactionItems();
            } else {

                let errorMessage = result.message;
                if (result.detail) errorMessage += `\n詳解: ${result.detail}`;
                throw new Error(errorMessage);
            }
        } catch (error: any) {
            console.error("Square Sync Error:", error);
            showNotification(error.message || "Square同期中にエラーが発生しました。", "error");
        } finally {
            setIsSyncingSquare(false);
        }
    };

    // For inline spot creation
    const [isCreatingSpot, setIsCreatingSpot] = useState(false);
    const [newSpotName, setNewSpotName] = useState("");
    const { addSpotRecipient } = useStore();

    useEffect(() => {
        if (editingSale) {
            setSelectedStoreId(editingSale.recipientType === 'spot' ? `spot:${editingSale.storeId}` : `store:${editingSale.storeId}`);
            setInputMode(editingSale.type || 'daily');
            if (editingSale.type === 'monthly') {
                setTargetMonth(editingSale.period);
            } else {
                setTargetDate(editingSale.period);
            }
            setLineQuantities({});
            setSalesData(salesQuantities(editingSale.items));

            // Populate MQ metadata if available
            setSalesChannel(editingSale.salesChannel || "店頭販売");
            setShippingCost(editingSale.shippingCost || 0);
            setPlatformFee(editingSale.platformFee || 0);
            setPackagingCost(editingSale.packagingCost || 0);
        } else {
            setSalesData({});
            setSalesChannel("店頭販売");
            setShippingCost(0);
            setPlatformFee(0);
            setPackagingCost(0);
        }
    }, [editingSale]);

    const selectedStoreIdRaw = selectedStoreId.includes(':') ? selectedStoreId.split(':')[1] : selectedStoreId;
    const isSpotSelection = selectedStoreId.startsWith('spot:');

    const selectableRetailStores = useMemo(() => retailStores.filter(store =>
        !store.isTrashed || (editingSale?.recipientType !== 'spot' && editingSale?.storeId === store.id)
    ), [retailStores, editingSale]);
    const selectableSpotRecipients = useMemo(() => spotRecipients.filter(spot =>
        !spot.isTrashed || (editingSale?.recipientType === 'spot' && editingSale?.storeId === spot.id)
    ), [spotRecipients, editingSale]);
    const selectableProducts = useMemo(() => {
        const historicalProductIds = new Set(editingSale?.items.map(item => item.productId) || []);
        const rows = products.filter(product => !product.isTrashed || historicalProductIds.has(product.id));
        const ids = new Set(rows.map(p => p.id));
        for (const item of editingSale?.items ?? []) {
            if (ids.has(item.productId)) continue;
            ids.add(item.productId);
            rows.push({ id: item.productId, name: item.productName || item.productId, sellingPrice: item.priceAtSale,
                stock: 0, costPrice: 0, supplierId: "", brandId: "" });
        }
        return rows;
    }, [products, editingSale]);

    const selectedStore = useMemo(() =>
        selectableRetailStores.find(s => s.id === selectedStoreIdRaw), [selectableRetailStores, selectedStoreIdRaw]
    );

    const selectedSpot = useMemo(() =>
        selectableSpotRecipients.find(s => s.id === selectedStoreIdRaw), [selectableSpotRecipients, selectedStoreIdRaw]
    );

    // Automatically derive sales channel for new entries
    useEffect(() => {
        if (!editingSale && selectedStoreId) {
            if (isSpotSelection) {
                setSalesChannel("卸販売");
            } else if (selectedStore) {
                if (selectedStore.type === 'B') {
                    setSalesChannel("卸販売");
                } else if (selectedStore.type === 'C') {
                    setSalesChannel("店頭販売");
                } else {
                    setSalesChannel("店頭販売");
                }
            }
        }
    }, [selectedStoreId, isSpotSelection, selectedStore, editingSale]);

    // Fetch weather automatically if missing
    useEffect(() => {
        if (selectedStore && selectedStore.lat && selectedStore.lng && inputMode === 'daily') {
            fetchAndSaveWeatherIfNeeded(selectedStore.id, selectedStore.lat, selectedStore.lng, targetDate);
        }
    }, [selectedStore, inputMode, targetDate, fetchAndSaveWeatherIfNeeded]);

    const weatherInfo = useMemo(() => {
        if (!selectedStoreIdRaw || inputMode !== 'daily' || isSpotSelection) return null;
        // Priority: 1. Daily Report, 2. Automated Daily Weather
        const report = dailyReports.find(r => r.storeId === selectedStoreIdRaw && r.date === targetDate);
        if (report?.temperature !== undefined) {
            return {
                temp: report.temperature,
                tempMin: report.temperatureMin,
                tempMax: report.temperatureMax,
                weather: report.weather,
                weatherMain: report.weatherMain 
            };
        }
        const auto = dailyWeather.find(w => w.storeId === selectedStoreIdRaw && w.date === targetDate);
        if (auto) {
            return {
                temp: auto.temp,
                tempMin: auto.tempMin,
                tempMax: auto.tempMax,
                weather: auto.weather,
                weatherMain: auto.weatherMain 
            };
        }
        return null;
    }, [selectedStoreId, targetDate, inputMode, dailyReports, dailyWeather]);

    const sortedProducts = useMemo(() => {
        const brandMap = new Map(brands.map(b => [b.id, b.name]));

        // Filter products based on store assignment (only for retail stores, spots can get any)
        let filteredProducts = [...selectableProducts];
        if (!isSpotSelection && selectedStore?.activeProductIds && selectedStore.activeProductIds.length > 0) {
            const historicalProductIds = new Set(editingSale?.items.map(item => item.productId) || []);
            filteredProducts = selectableProducts.filter(p => selectedStore.activeProductIds?.includes(p.id) || historicalProductIds.has(p.id));
        }

        // Apply quick search / brand / entered-only filters
        if (selectedBrandId) {
            filteredProducts = filteredProducts.filter(p => p.brandId === selectedBrandId);
        }
        if (productSearchQuery.trim()) {
            const q = productSearchQuery.trim().toLowerCase();
            filteredProducts = filteredProducts.filter(p =>
                p.name.toLowerCase().includes(q) ||
                (p.variantName?.toLowerCase().includes(q)) ||
                (p.janCode?.toLowerCase().includes(q)) ||
                (p.id.toLowerCase().includes(q))
            );
        }
        if (showEnteredOnly) {
            filteredProducts = filteredProducts.filter(p => (salesData[p.id] || 0) > 0);
        }

        const base = filteredProducts.sort((a, b) => {
            const brandA = brandMap.get(a.brandId) || "";
            const brandB = brandMap.get(b.brandId) || "";
            if (brandA !== brandB) return brandA.localeCompare(brandB);
            return a.name.localeCompare(b.name);
        });

        if (!sortConfig) return base;

        return [...base].sort((a, b) => {
            let aValue: any;
            let bValue: any;

            switch (sortConfig.key) {
                case 'name':
                    aValue = a.name;
                    bValue = b.name;
                    break;
                case 'brand':
                    aValue = brandMap.get(a.brandId) || "";
                    bValue = brandMap.get(b.brandId) || "";
                    break;
                case 'price':
                    const storePriceA = selectedStore?.type === 'B'
                        ? (a.storeWholesalePrices?.find(sp => sp.storeId === selectedStoreIdRaw)?.price
                            ?? a.storePrices?.find(sp => sp.storeId === selectedStoreIdRaw)?.price
                            ?? a.sellingPrice)
                        : (a.storePrices?.find(sp => sp.storeId === selectedStoreIdRaw)?.price ?? a.sellingPrice);
                    const storePriceB = selectedStore?.type === 'B'
                        ? (b.storeWholesalePrices?.find(sp => sp.storeId === selectedStoreIdRaw)?.price
                            ?? b.storePrices?.find(sp => sp.storeId === selectedStoreIdRaw)?.price
                            ?? b.sellingPrice)
                        : (b.storePrices?.find(sp => sp.storeId === selectedStoreIdRaw)?.price ?? b.sellingPrice);
                    aValue = storePriceA;
                    bValue = storePriceB;
                    break;
                case 'quantity':
                    aValue = salesData[a.id] || 0;
                    bValue = salesData[b.id] || 0;
                    break;
                default:
                    return 0;
            }

            if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
            if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });
    }, [selectableProducts, brands, sortConfig, salesData, selectedStoreIdRaw, isSpotSelection, selectedStore, editingSale, selectedBrandId, productSearchQuery, showEnteredOnly]);

    const currentPeriod = inputMode === 'daily' ? targetDate : targetMonth;
    const duplicateSales = useMemo(() => {
        if (!selectedStoreIdRaw) return [];
        const expectedRecipientType = isSpotSelection ? 'spot' : 'store';
        return sales.filter(s => {
            if (s.isTrashed) return false;
            if (editingSale && s.id === editingSale.id) return false;
            const recType = s.recipientType || 'store';
            return s.storeId === selectedStoreIdRaw && recType === expectedRecipientType && s.period === currentPeriod;
        });
    }, [sales, selectedStoreIdRaw, isSpotSelection, currentPeriod, editingSale]);

    const requestSort = (key: string) => {
        let direction: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        } else if (sortConfig && sortConfig.key === key && sortConfig.direction === 'desc') {
            setSortConfig(null);
            return;
        }
        setSortConfig({ key, direction });
    };

    const getSortIcon = (key: string) => {
        if (!sortConfig || sortConfig.key !== key) return <ArrowUpDown className="w-3 h-3 text-slate-300" />;
        return sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-blue-600" /> : <ChevronDown className="w-3 h-3 text-blue-600" />;
    };

    const handleQuantityChange = (productId: string, value: string) => {
        const qty = parseInt(value) || 0;
        setSalesData(prev => ({ ...prev, [productId]: Math.max(0, qty) }));
    };

    const originalLines = useMemo(() => {
        const grouped = new Map<string, { line: Sale["items"][number]; index: number }[]>();
        editingSale?.items.forEach((line, index) => {
            if (!grouped.has(line.productId)) grouped.set(line.productId, []);
            const subtotal = saleLineAmount(line);
            const commission = line.commission ?? 0;
            grouped.get(line.productId)!.push({ line: { ...line, subtotal, commission,
                priceAtSale: line.priceAtSale ?? (line.quantity ? subtotal / line.quantity : 0),
                netProfit: line.netProfit ?? subtotal - commission }, index });
        });
        return grouped;
    }, [editingSale]);

    const sameRecipient = editingSale?.storeId === selectedStoreIdRaw &&
        (editingSale.recipientType ?? "store") === (isSpotSelection ? "spot" : "store");

    const calculatedRows = useMemo(() => {
        const rows = new Map<string, Sale["items"]>();
        for (const product of selectableProducts) {
            const qty = salesData[product.id] ?? 0;
            const originals = originalLines.get(product.id);
            const storePrice = !isSpotSelection ? product.storePrices?.find(p => p.storeId === selectedStoreIdRaw)?.price : undefined;
            const wholesale = selectedStore?.type === "B" && !isSpotSelection
                ? product.storeWholesalePrices?.find(p => p.storeId === selectedStoreIdRaw)?.price : undefined;
            const price = (wholesale && wholesale > 0 ? wholesale : storePrice && storePrice > 0 ? storePrice : product.sellingPrice);
            const priceLine = (quantity: number, original?: Sale["items"][number]) => {
                if (original && sameRecipient) return resizeSaleLine(original, quantity);
                const subtotal = price * quantity;
                const commission = !isSpotSelection && selectedStore?.type === "A"
                    ? Math.floor(subtotal * ((selectedStore.commissionRate ?? 15) / 100)) : 0;
                return { productId: product.id, quantity, priceAtSale: price, subtotal, commission, netProfit: subtotal - commission,
                    ...(original?.productName ? { productName: original.productName } : {}),
                    ...(original?.catalogObjectId ? { catalogObjectId: original.catalogObjectId } : {}) };
            };
            rows.set(product.id, originals?.length
                ? originals.map(({ line, index }) => priceLine(originals.length === 1 ? qty : lineQuantities[index] ?? line.quantity, line))
                : [priceLine(qty)]);
        }
        return rows;
    }, [selectableProducts, salesData, originalLines, sameRecipient, lineQuantities, selectedStore, selectedStoreIdRaw, isSpotSelection]);

    const saleItems = useMemo(() => Array.from(calculatedRows.values()).flat().filter(line => line.quantity !== 0 || line.subtotal !== 0), [calculatedRows]);
    const totals = useMemo(() => {
        const sum = (items: Sale["items"]) => items.reduce((result, line) => ({
            totalQty: result.totalQty + line.quantity, totalAmt: result.totalAmt + saleLineAmount(line),
            totalComm: result.totalComm + (line.commission ?? 0), totalNet: result.totalNet + (line.netProfit ?? saleLineAmount(line) - (line.commission ?? 0)),
        }), { totalQty: 0, totalAmt: 0, totalComm: 0, totalNet: 0 });
        const result = sum(saleItems);
        if (editingSale) {
            const original = sum(editingSale.items);
            result.totalAmt += editingSale.totalAmount - original.totalAmt;
            result.totalComm += editingSale.totalCommission - original.totalComm;
            result.totalNet += editingSale.totalNetProfit - original.totalNet;
        }
        return result;
    }, [saleItems, editingSale]);

    const handleSave = async () => {
        if (!selectedStoreIdRaw) return;
        if (totals.totalQty === 0) { showNotification("売上個数を入力してください。", "error"); return; }
        setIsSaving(true);
        try {
            const saleData = {
                storeId: selectedStoreIdRaw,
                storeName: isSpotSelection ? selectedSpot?.name : selectedStore?.name,
                recipientType: isSpotSelection ? 'spot' as const : 'store' as const,
                type: inputMode,
                period: inputMode === 'daily' ? targetDate : targetMonth,
                items: saleItems,
                totalQuantity: totals.totalQty,
                totalAmount: totals.totalAmt,
                totalCommission: totals.totalComm,
                totalNetProfit: totals.totalNet,
                // MQ Fields
                salesChannel,
                shippingCost,
                platformFee,
                packagingCost,
                customerId: sameRecipient && editingSale?.customerId ? editingSale.customerId : isSpotSelection ? selectedStoreIdRaw : "一般消費者",
                ...(inputMode === 'daily' && weatherInfo ? {
                    weather: weatherInfo.weather,
                    weatherMain: weatherInfo.weatherMain,
                    temperature: weatherInfo.temp,
                    temperatureMin: weatherInfo.tempMin,
                    temperatureMax: weatherInfo.tempMax
                } : {})
            };

            if (editingSale) {
                await updateSale(editingSale.id, saleData);
                showNotification("売上データを更新しました。在庫は変更差分のみ調整されています。", "success");
                onClearEdit();
            } else {
                await addSale(saleData);
                showNotification("売上データを保存しました。", "success");
            }

            if (!editingSale) setSalesData({});
        } catch (error) {
            console.error("Save error:", error);
            showNotification("保存に失敗しました。", "error");
        } finally { setIsSaving(false); }
    };

    const handleDelete = async () => {
        if (!editingSale) return;
        if (!await confirmDialog("この売上データを削除してもよろしいですか？在庫数も自動的に差し戻されます。", { confirmLabel: "削除", tone: "danger" })) return;

        setIsSaving(true);
        try {
            await deleteSale(editingSale.id);
            onClearEdit();
        } catch (error) {
            console.error("Delete error:", error);
            showNotification("削除に失敗しました。", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleCreateSpot = async () => {
        if (!newSpotName.trim()) return;
        setIsSaving(true);
        try {
            const newSpot = await addSpotRecipient({ name: newSpotName.trim() });
            setSelectedStoreId(`spot:${newSpot.id}`);
            setIsCreatingSpot(false);
            setNewSpotName("");
        } catch (error) {
            console.error("Spot creation error:", error);
            showNotification("スポットの追加に失敗しました。", "error");
        } finally {
            setIsSaving(false);
        }
    };

    if (!isLoaded) return <div className="p-8">読み込み中...</div>;

    return (
        <div className="space-y-4">
            {editingSale && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 sm:px-5 sm:py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                            <div className="mt-0.5 rounded-xl bg-amber-100 p-2 text-amber-700">
                                <Edit2 className="h-4 w-4" />
                            </div>
                            <div>
                                <p className="font-black text-amber-900">入力済み売上を編集中</p>
                                <p className="mt-1 text-xs font-medium leading-relaxed text-amber-800">
                                    販売店舗・対象日・各商品の売上個数・販路や費用を変更できます。保存時は在庫を変更差分だけ自動調整します。
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={onClearEdit}
                            className="shrink-0 rounded-xl border border-amber-300 bg-white px-4 py-2 text-xs font-bold text-amber-800 transition-colors hover:bg-amber-100"
                        >
                            編集をキャンセル
                        </button>
                    </div>
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            {/* Sidebar */}
            <div className="lg:col-span-1 space-y-6">
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-6">
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                            販売店舗・事業者{editingSale ? "（変更可）" : ""}
                        </label>
                        {!isCreatingSpot && (
                            <select value={selectedStoreId} onChange={e => {
                                if (e.target.value === "new_spot") {
                                    setIsCreatingSpot(true);
                                    setSelectedStoreId("");
                                } else {
                                    setSelectedStoreId(e.target.value);
                                }
                            }}
                                className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-slate-900 font-medium">
                                <option value="">宛先を選択してください</option>
                                <optgroup label="登録店舗">
                                    {selectableRetailStores.map(store => <option key={`store:${store.id}`} value={`store:${store.id}`}>{store.name}{store.isTrashed ? '（削除済み・履歴用）' : ''}</option>)}
                                </optgroup>
                                {selectableSpotRecipients.length > 0 && (
                                    <optgroup label="スポット宛先">
                                        {selectableSpotRecipients.map(spot => <option key={`spot:${spot.id}`} value={`spot:${spot.id}`}>{spot.name}{spot.isTrashed ? '（削除済み・履歴用）' : ''}</option>)}
                                    </optgroup>
                                )}
                                <optgroup label="新規作成">
                                    <option value="new_spot">＋ 新規スポット宛先を追加</option>
                                </optgroup>
                            </select>
                        )}
                        {!isCreatingSpot && selectedStore?.squareLocationId && (
                            <button
                                type="button"
                                onClick={handleSquareSync}
                                disabled={isSyncingSquare}
                                className="w-full flex items-center justify-center gap-2 mt-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-purple-300 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95"
                            >
                                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSquare ? "animate-spin" : ""}`} />
                                {isSyncingSquare ? "Square同期中..." : "Squareから同期"}
                            </button>
                        )}
                        {isCreatingSpot && (
                            <div className="flex items-center gap-2">
                                <input
                                    type="text"
                                    value={newSpotName}
                                    onChange={e => setNewSpotName(e.target.value)}
                                    placeholder="スポット宛先名"
                                    className="w-full px-4 py-2 bg-slate-50 border border-blue-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-slate-900 text-sm font-bold"
                                    autoFocus
                                />
                                <button
                                    onClick={handleCreateSpot}
                                    disabled={!newSpotName.trim() || isSaving}
                                    className="px-3 py-2 bg-blue-600 text-white rounded-xl text-xs font-bold hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
                                >
                                    {isSaving ? "登録中..." : "登録"}
                                </button>
                                <button
                                    onClick={() => {
                                        setIsCreatingSpot(false);
                                        setNewSpotName("");
                                    }}
                                    className="px-3 py-2 bg-slate-100 text-slate-500 rounded-xl text-xs font-bold hover:bg-slate-200 whitespace-nowrap"
                                >
                                    取消
                                </button>
                            </div>
                        )}
                    </div>
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">入力モード</label>
                        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                            {(['daily', 'monthly'] as const).map(mode => (
                                <button key={mode} onClick={() => setInputMode(mode)}
                                    className={`py-2 text-xs font-bold rounded-lg transition-all ${inputMode === mode ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                                    {mode === 'daily' ? '日次' : '月次'}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                            {inputMode === 'daily' ? '対象日' : '対象月'}
                            {inputMode === 'daily' && getHolidayName(targetDate) && (
                                <span className="ml-1 text-red-500 font-black">({getHolidayName(targetDate)})</span>
                            )}
                        </label>
                        <div className="relative">
                            <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                            <input type={inputMode === 'daily' ? 'date' : 'month'}
                                value={inputMode === 'daily' ? targetDate : targetMonth}
                                onChange={e => inputMode === 'daily' ? setTargetDate(e.target.value) : setTargetMonth(e.target.value)}
                                className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-medium text-slate-900" />
                        </div>
                    </div>
                </div>

                {/* 販路・変動費設定 (MQ用) */}
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">販路・変動費設定 (MQ用)</div>
                    <div className="space-y-3">
                        <div className="space-y-1">
                            <label className="text-[10px] font-bold text-slate-500 block">販売チャネル</label>
                            <select
                                value={salesChannel}
                                onChange={e => setSalesChannel(e.target.value)}
                                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all text-slate-900 font-medium text-xs cursor-pointer"
                            >
                                <option value="店頭販売">店頭販売</option>
                                <option value="ECサイト">ECサイト</option>
                                <option value="卸販売">卸販売</option>
                                <option value="ふるさと納税">ふるさと納税</option>
                                <option value="その他">その他</option>
                            </select>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                            <div className="space-y-1">
                                <label htmlFor="sale-shipping-cost" className="text-[10px] font-bold text-slate-600 block">送料 (円)</label>
                                <NumberInput
                                    id="sale-shipping-cost"
                                    min={0}
                                    value={shippingCost}
                                    onChange={val => setShippingCost(val ?? 0)}
                                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-right text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 focus-visible:border-blue-500"
                                />
                            </div>
                            <div className="space-y-1">
                                <label htmlFor="sale-platform-fee" className="text-[10px] font-bold text-slate-600 block">手数料 (円)</label>
                                <NumberInput
                                    id="sale-platform-fee"
                                    min={0}
                                    value={platformFee}
                                    onChange={val => setPlatformFee(val ?? 0)}
                                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-right text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 focus-visible:border-blue-500"
                                />
                            </div>
                            <div className="space-y-1">
                                <label htmlFor="sale-packaging-cost" className="text-[10px] font-bold text-slate-600 block">資材費 (円)</label>
                                <NumberInput
                                    id="sale-packaging-cost"
                                    min={0}
                                    value={packagingCost}
                                    onChange={val => setPackagingCost(val ?? 0)}
                                    className="w-full p-2 bg-slate-50 border border-slate-200 rounded-lg text-right text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/30 focus-visible:border-blue-500"
                                />
                            </div>
                        </div>
                    </div>
                </div>

                {/* Totals card */}
                <div className="bg-blue-600 rounded-2xl shadow-lg p-6 text-white space-y-6 overflow-hidden relative">
                    <TrendingUp className="absolute -right-4 -bottom-4 w-32 h-32 opacity-10 pointer-events-none" />
                    <div className="relative z-10">
                        <div className="text-xs font-bold text-blue-100 uppercase tracking-wider mb-4">入力合計</div>
                        <div className="space-y-4">
                            <div className="flex justify-between items-baseline">
                                <span className="text-blue-200 text-sm">売上個数</span>
                                <span className="text-xl font-bold">{totals.totalQty}<small className="ml-1 text-xs">個</small></span>
                            </div>
                            <div className="flex justify-between items-baseline">
                                <span className="text-blue-200 text-sm">売上総額</span>
                                <span className="text-xl font-bold">¥{totals.totalAmt.toLocaleString()}</span>
                            </div>
                            <div className="h-px bg-blue-500/50 my-2" />
                            <div className="flex justify-between items-baseline">
                                <span className="text-blue-200 text-sm">
                                    店舗手数料 ({isSpotSelection || selectedStore?.type !== 'A' ? 0 : (selectedStore.commissionRate ?? 15)}%)
                                </span>
                                <span className="text-lg font-semibold text-blue-100">-¥{totals.totalComm.toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between items-baseline pt-2">
                                <span className="text-white text-sm font-bold">入金見込額</span>
                                <span className="text-2xl font-black">¥{totals.totalNet.toLocaleString()}</span>
                            </div>
                        </div>
                    </div>
                    <button onClick={handleSave} disabled={!selectedStoreIdRaw || totals.totalQty === 0 || isSaving}
                        className={`w-full mt-4 flex items-center justify-center gap-2 py-3 rounded-xl font-bold shadow-md transition-all relative z-10 ${editingSale ? 'bg-amber-100 text-amber-700 hover:bg-amber-200 border border-amber-200' : 'bg-white text-blue-600 hover:bg-blue-50'}`}>
                        {isSaving ? <div className={`w-5 h-5 border-2 border-t-transparent rounded-full animate-spin ${editingSale ? 'border-amber-700' : 'border-blue-600'}`} /> : (editingSale ? <Edit2 className="w-5 h-5" /> : <Save className="w-5 h-5" />)}
                        {isSaving ? "保存中..." : (editingSale ? "データを更新する" : "データを保存する")}
                    </button>
                    {editingSale && (
                        <div className="space-y-2 mt-4">
                            <button onClick={onClearEdit} className="w-full py-2 text-xs font-bold text-blue-100 hover:text-white transition-colors underline decoration-blue-400">
                                編集をキャンセルして新規入力に戻る
                            </button>
                            <button onClick={handleDelete} disabled={isSaving}
                                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl font-bold text-red-100 hover:text-white hover:bg-red-500/20 transition-all border border-red-400/30 text-xs">
                                <Trash2 className="w-4 h-4" />
                                この売上データを削除する
                            </button>
                        </div>
                    )}
                </div>
            </div>

            {/* Input table */}
            <div className="lg:col-span-3">
                <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden min-h-[500px] flex flex-col">
                    {!selectedStoreIdRaw ? (
                        <div className="flex-1 flex flex-col items-center justify-center p-12 text-slate-400 space-y-4">
                            <div className="p-4 bg-slate-50 rounded-full"><StoreIcon className="w-12 h-12 text-slate-200" /></div>
                            <p className="font-medium">まずは販売先（店舗またはスポット）を選択してください</p>
                        </div>
                    ) : (
                        <>
                            <div className="bg-slate-50/80 px-6 py-4 border-b border-slate-200">
                                <div className="flex justify-between items-center">
                                    <h3 className="font-bold text-slate-800 flex items-center gap-2">
                                        <StoreIcon className="w-5 h-5 text-blue-500" />{isSpotSelection ? selectedSpot?.name : selectedStore?.name}
                                    </h3>
                                    <div className="flex items-center gap-4">
                                        {weatherInfo && (
                                            <div className="flex items-center gap-2 px-3 py-1.5 bg-white rounded-lg border border-slate-200">
                                                <WeatherIcon main={weatherInfo.weatherMain} size={4} />
                                                <div className="flex flex-col items-center justify-center">
                                                    <span className="text-xs font-bold text-slate-700 leading-tight">{weatherInfo.temp}°C</span>
                                                    {(weatherInfo.tempMin !== undefined && weatherInfo.tempMax !== undefined) && (
                                                        <span className="text-[9px] font-bold leading-none mt-0.5">
                                                            <span className="text-red-400">{weatherInfo.tempMax}°</span>
                                                            <span className="text-slate-300 mx-0.5">/</span>
                                                            <span className="text-blue-400">{weatherInfo.tempMin}°</span>
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="text-[10px] font-bold text-slate-500">{weatherInfo.weather}</span>
                                            </div>
                                        )}
                                        <div className="text-xs font-bold text-slate-500 bg-white px-3 py-1.5 rounded-lg border border-slate-200">{sortedProducts.length} 商品が選択できます</div>
                                    </div>
                                </div>
                                <div className="mt-2 text-[11px] text-slate-500 font-medium flex items-center gap-1.5 bg-white/80 p-2 rounded-lg border border-slate-200/60">
                                    <AlertCircle className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                    <span>
                                        納品書・請求書を発行した取引は自動的に売上統合されます。二重計上を防ぐため、帳票発行済みの取引はここでの再入力は不要です（店頭POS・レシート等の日次売上のみ入力してください）。
                                    </span>
                                </div>

                                {duplicateSales.length > 0 && (
                                    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in duration-200">
                                        <div className="flex items-start gap-2.5">
                                            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                            <div className="text-xs text-amber-900">
                                                <p className="font-bold">
                                                    この宛先・日付には既に登録済みの売上データ（¥{duplicateSales.reduce((acc, s) => acc + s.totalAmount, 0).toLocaleString()} / {duplicateSales.length}件）があります。二重登録にご注意ください
                                                </p>
                                                <p className="text-[11px] text-amber-700 mt-0.5">
                                                    既存の売上データを修正・追記する場合は、右のボタンから編集モードで読み込めます。
                                                </p>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => onEditExisting(duplicateSales[0])}
                                            className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition-colors"
                                        >
                                            <Edit2 className="w-3.5 h-3.5" />
                                            既存データを編集する
                                        </button>
                                    </div>
                                )}

                                {/* Quick Filter Bar */}
                                <div className="mt-3 pt-3 border-t border-slate-200/70 flex flex-wrap items-center gap-2">
                                    <div className="relative flex-1 min-w-[180px]">
                                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                                        <input
                                            type="text"
                                            value={productSearchQuery}
                                            onChange={e => setProductSearchQuery(e.target.value)}
                                            placeholder="商品名・バリエーション・JANで絞り込み..."
                                            className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                                        />
                                        {productSearchQuery && (
                                            <button
                                                type="button"
                                                onClick={() => setProductSearchQuery("")}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        <Filter className="w-3.5 h-3.5 text-slate-400" />
                                        <select
                                            value={selectedBrandId}
                                            onChange={e => setSelectedBrandId(e.target.value)}
                                            className="py-1.5 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                                        >
                                            <option value="">すべてのブランド</option>
                                            {brands.filter(b => !b.isTrashed).map(b => (
                                                <option key={b.id} value={b.id}>{b.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setShowEnteredOnly(prev => !prev)}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                                            showEnteredOnly
                                                ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                                        }`}
                                    >
                                        <Check className={`w-3.5 h-3.5 ${showEnteredOnly ? "opacity-100" : "opacity-40"}`} />
                                        入力済みのみ ({Object.values(salesData).filter(q => q > 0).length})
                                    </button>
                                </div>
                            </div>
                            <div className="overflow-x-auto flex-1">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="bg-white text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-100">
                                            <th
                                                className="px-6 py-4 cursor-pointer hover:bg-slate-50 transition-colors"
                                                onClick={() => requestSort('name')}
                                            >
                                                <div className="flex items-center gap-2">
                                                    商品名 {getSortIcon('name')}
                                                </div>
                                            </th>
                                            <th
                                                className="px-6 py-4 text-right cursor-pointer hover:bg-slate-50 transition-colors"
                                                onClick={() => requestSort('price')}
                                            >
                                                <div className="flex items-center justify-end gap-2 text-right">
                                                    単価 {getSortIcon('price')}
                                                </div>
                                            </th>
                                            <th
                                                className="px-6 py-4 text-center w-32 cursor-pointer hover:bg-slate-50 transition-colors"
                                                onClick={() => requestSort('quantity')}
                                            >
                                                <div className="flex items-center justify-center gap-2">
                                                    売上個数{editingSale ? "（変更可）" : ""} {getSortIcon('quantity')}
                                                </div>
                                            </th>
                                            <th className="px-6 py-4 text-right">小計</th>
                                            <th className="px-6 py-4 text-right">差引手取額 (委託後)</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {sortedProducts.map(product => {
                                            const qty = salesData[product.id] || 0;
                                            const lines = calculatedRows.get(product.id)!;
                                            const originals = originalLines.get(product.id) ?? [];
                                            const subtotal = lines.reduce((sum, line) => sum + saleLineAmount(line), 0);
                                            const netProfit = lines.reduce((sum, line) => sum + line.netProfit, 0);
                                            const price = lines[0].priceAtSale;
                                            return (
                                                <tr key={product.id} className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors group">
                                                    <td className="px-6 py-4">
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-[10px] bg-slate-100 text-slate-500 px-1.5 py-0.5 rounded font-bold whitespace-nowrap">
                                                                {brands.find(b => b.id === product.brandId)?.name || "不明"}
                                                            </span>
                                                        </div>
                                                        <div className="font-bold text-slate-800 group-hover:text-blue-600 transition-colors mt-0.5">{product.name}</div>
                                                        {product.variantName && (
                                                            <div className="text-[10px] text-slate-500 font-medium">{product.variantName}</div>
                                                        )}
                                                    </td>
                                                    <td className="px-6 py-4 text-right"><div className="text-sm font-medium text-slate-600">{lines.length > 1 ? "明細別" : `¥${price.toLocaleString()}`}</div></td>
                                                    <td className="px-6 py-4">
                                                        {originals.length > 1 ? originals.map(({ line, index }, position) => (
                                                            <label key={index} className="flex items-center gap-2 text-xs">
                                                                {line.productName || `明細${position + 1}`} ¥{lines[position].priceAtSale}
                                                                <NumberInput min={0} value={lineQuantities[index] ?? line.quantity}
                                                                    onChange={value => {
                                                                        const quantity = Math.max(0, Math.trunc(value ?? 0));
                                                                        setLineQuantities(prev => ({ ...prev, [index]: quantity }));
                                                                        setSalesData(prev => ({ ...prev, [product.id]: qty - (lineQuantities[index] ?? line.quantity) + quantity }));
                                                                    }} className="w-20 border rounded p-2" />
                                                            </label>
                                                        )) : (
                                                        <NumberInput
                                                            min={0}
                                                            value={salesData[product.id]}
                                                            onChange={val => handleQuantityChange(product.id, val !== undefined ? val.toString() : "")}
                                                            className={`w-full px-3 py-2 text-center font-black rounded-lg border transition-all ${qty > 0 ? 'bg-blue-50 border-blue-200 text-blue-600 ring-2 ring-blue-500/10' : 'bg-white border-slate-200 text-slate-400 focus:border-blue-400 focus:text-slate-900'} focus:outline-none`}
                                                            placeholder="0"
                                                        />
                                                        )}
                                                    </td>
                                                    <td className="px-6 py-4 text-right"><div className={`text-sm font-bold ${qty > 0 ? 'text-slate-900' : 'text-slate-300'}`}>¥{subtotal.toLocaleString()}</div></td>
                                                    <td className="px-6 py-4 text-right"><div className={`text-sm font-black ${qty > 0 ? 'text-blue-600' : 'text-slate-200'}`}>¥{netProfit.toLocaleString()}</div></td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            {/* Sticky Bottom Action Bar */}
                            <div className="sticky bottom-0 z-20 bg-white/95 backdrop-blur-sm border-t border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-[0_-4px_12px_rgba(0,0,0,0.04)]">
                                <div className="flex flex-wrap items-center gap-4 sm:gap-6">
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase block">合計点数</span>
                                        <span className="text-lg font-black text-slate-800">{totals.totalQty.toLocaleString()}<small className="text-xs font-bold text-slate-500 ml-0.5">個</small></span>
                                    </div>
                                    <div className="h-6 w-px bg-slate-200" />
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase block">売上総額</span>
                                        <span className="text-lg font-black text-slate-800">¥{totals.totalAmt.toLocaleString()}</span>
                                    </div>
                                    <div className="h-6 w-px bg-slate-200 hidden sm:block" />
                                    <div className="hidden sm:block">
                                        <span className="text-[10px] font-bold text-slate-400 uppercase block">入金見込額</span>
                                        <span className="text-lg font-black text-blue-600">¥{totals.totalNet.toLocaleString()}</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 ml-auto">
                                    {totals.totalQty > 0 && !editingSale && (
                                        <button
                                            type="button"
                                            onClick={() => setSalesData({})}
                                            className="px-3 py-2 text-xs font-bold text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
                                        >
                                            入力をクリア
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleSave}
                                        disabled={!selectedStoreIdRaw || totals.totalQty === 0 || isSaving}
                                        className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all disabled:opacity-40 ${
                                            editingSale
                                                ? "bg-amber-600 text-white hover:bg-amber-700"
                                                : "bg-blue-600 text-white hover:bg-blue-700"
                                        }`}
                                    >
                                        {isSaving ? (
                                            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                        ) : editingSale ? (
                                            <Edit2 className="w-4 h-4" />
                                        ) : (
                                            <Save className="w-4 h-4" />
                                        )}
                                        {isSaving ? "保存中..." : (editingSale ? "売上データを更新" : "売上を保存")}
                                    </button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
        </div>
    );
}

// ─── Daily Log Tab ────────────────────────────────────────────────────────────
function DailyLogTab({ onEdit, filterDate }: { onEdit: (sale: Sale) => void, filterDate?: string }) {

    const { isLoaded, sales, unifiedSales, products, brands, retailStores, spotRecipients, dailyReports, dailyWeather, deleteSale, restoreSale, permanentlyDeleteSale, mutateSales, mutateDailyReports, mutateTransactions, mutateTransactionItems } = useStore();


    // Filter controls
    const [selectedLogType, setLogType] = useState<'daily' | 'monthly'>('daily');
    const [filterStoreId, setFilterStoreId] = useState<string>("");
    const [filterMonth, setFilterMonth] = useState<string>(japanDate().slice(0, 7));
    const [filterYear, setFilterYear] = useState<string>(new Date().getFullYear().toString());
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
    const [showSalesTrash, setShowTrash] = useState(false);
    const [transposeLog, setIsTransposed] = useState(false);
    const [isSyncingSquare, setIsSyncingSquare] = useState(false);
    const searchParams = useSearchParams();
    const highlightId = searchParams.get("id");
    const isTransposed = !highlightId && transposeLog;
    const linkedSale = highlightId
        ? unifiedSales.find(sale => sale.id === highlightId && !sale.isTrashed) ?? sales.find(sale => sale.id === highlightId)
        : undefined;
    const logType = linkedSale?.type ?? (filterDate ? 'daily' : selectedLogType);
    const showTrash = highlightId ? Boolean(linkedSale?.isTrashed) : showSalesTrash;

    const handleSquareSync = async () => {
        if (!filterStoreId) return;
        const filterParts = filterStoreId.split(':');
        if (filterParts[0] !== 'store') return;
        const storeId = filterParts[1];
        const store = retailStores.find(s => s.id === storeId);

        if (!store?.squareLocationId) {
            showNotification("この店舗にはSquareの位置IDが設定されていません。", "error");
            return;
        }

        if (!await confirmDialog(`${store.name} のSquareデータを同期しますか？\n(全期間の注文取込と在庫の書き込みを行います)`, { confirmLabel: "同期する" })) {
            return;
        }

        setIsSyncingSquare(true);
        try {
            const result = await syncWithSquare(store.id);
            if (result.success) {
                showNotification(result.message, "success");
                // リフレッシュを強制実行
                await mutateSales();
                await mutateDailyReports();
                await mutateTransactions();
                await mutateTransactionItems();
            } else {
                let errorMessage = result.message;
                if (result.detail) errorMessage += `\n詳解: ${result.detail}`;
                throw new Error(errorMessage);
            }
        } catch (error: any) {
            console.error("Square Sync Error:", error);
            showNotification(error.message || "Square同期中にエラーが発生しました。", "error");
        } finally {
            setIsSyncingSquare(false);
        }
    };

    const handleDiagnostics = () => {
        console.log("--- SQUARE 同期・未連携商品の診断レポート ---");
        const unlinkedSales = sales.filter(s => s.items.some(i => i.productId === 'SQUARE_UNLINKED'));
        
        if (unlinkedSales.length === 0) {
            console.log("未連携の商品は現在見つかりませんでした。");
            showNotification("未連携の商品は現在見つかりませんでした。再度「Square同期」をやり直してからお試しください。", "info");
            return;
        }

        const report: any[] = [];
        const uniqueItems = new Set();

        unlinkedSales.forEach(s => {
            s.items.filter(i => i.productId === 'SQUARE_UNLINKED').forEach(i => {
                const key = `${i.productName}|${i.catalogObjectId}`;
                if (!uniqueItems.has(key)) {
                    uniqueItems.add(key);
                    report.push({
                        "商品名(Square)": i.productName || "不明",
                        "カタログID": i.catalogObjectId || "N/A",
                        "推定金額": i.subtotal / (i.quantity || 1),
                        "最終確認日": s.period,
                        "店舗": s.storeName || s.storeId
                    });
                }
            });
        });

        console.table(report);
        console.log("--- 抽出完了 ---");
        console.log("上記カタログIDを、Firestoreのproductsコレクション内の商品データの squareVariantId フィールドに設定してください。");
        showNotification("ブラウザのコンソール（F12）に診断レポートを出力しました。未連携商品のカタログIDを確認できます。", "info");
    };



    useEffect(() => {
        if (filterDate) {
            setLogType('daily');
            setFilterMonth(filterDate.slice(0, 7));
        }
    }, [filterDate]);

    // Build product name map
    const productMap = useMemo(() => {
        const m: Record<string, string> = {};
        products.forEach(p => { m[p.id] = p.variantName ? `${p.name} (${p.variantName})` : p.name; });
        m["SQUARE_UNLINKED"] = "【未連携商品】(Square)";
        return m;

    }, [products]);

    const storeMap = useMemo(() => {
        const m: Record<string, string> = {};
        retailStores.forEach(s => { m[s.id] = s.name; });
        spotRecipients.forEach(s => { m[s.id] = s.name; });
        return m;
    }, [retailStores, spotRecipients]);

    // Filter sales to selected logType + selected filters
    const filteredSales = useMemo(() => {
        if (highlightId) return linkedSale ? [linkedSale] : [];
        const sourceSales = showTrash
            ? sales.filter(s => !!s.isTrashed)
            : unifiedSales.filter(s => !s.isTrashed);
        return sourceSales
            .filter(s => s.type === logType || (!s.type && logType === 'daily'))
            .filter(s => {
                if (!filterStoreId) return true;
                const filterParts = filterStoreId.split(':');
                if (filterParts.length === 2) {
                    // Treat undefined recipientType as 'store' for backward compatibility
                    const recordType = s.recipientType || 'store';
                    return s.storeId === filterParts[1] && recordType === filterParts[0];
                }
                return s.storeId === filterStoreId; // fallback for old data without prefix
            })
            .filter(s => {
                if (filterDate) {
                    return s.period === filterDate;
                }
                const p = s.period || '';
                if (logType === 'daily') {
                    return p.startsWith(filterMonth);
                } else {
                    return p.startsWith(filterYear);
                }
            });
    }, [sales, unifiedSales, logType, filterStoreId, filterMonth, filterYear, filterDate, showTrash, highlightId, linkedSale]);

    useEffect(() => {
        if (highlightId && filteredSales.length > 0) {
            setTimeout(() => {
                const el = document.getElementById(`sale-${highlightId}`);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 100);
        }
    }, [highlightId, filteredSales.length]);

    const sortedSales = useMemo(() => {
        // When transposed, user wants chronological order (oldest -> newest) for columns
        if (isTransposed) {
            return [...filteredSales].sort((a, b) => a.period.localeCompare(b.period));
        }

        const base = [...filteredSales].sort((a, b) => b.period.localeCompare(a.period));

        if (!sortConfig) return base;

        return [...filteredSales].sort((a, b) => {
            let aValue: any;
            let bValue: any;

            switch (sortConfig.key) {
                case 'period':
                    aValue = a.period;
                    bValue = b.period;
                    break;
                case 'store':
                    aValue = storeMap[a.storeId] || "";
                    bValue = storeMap[b.storeId] || "";
                    break;
                case 'totalQuantity':
                    aValue = a.totalQuantity;
                    bValue = b.totalQuantity;
                    break;
                case 'totalAmount':
                    aValue = a.totalAmount;
                    bValue = b.totalAmount;
                    break;
                case 'totalNetProfit':
                    aValue = a.totalNetProfit;
                    bValue = b.totalNetProfit;
                    break;
                default:
                    return 0;
            }

            if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
            if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });
    }, [filteredSales, sortConfig, storeMap, isTransposed]);

    // Build weather lookup: key = "YYYY-MM-DD|storeId"
    const weatherMap = useMemo(() => {
        const m: Record<string, { temp?: number; tempMin?: number; tempMax?: number; weather?: string; weatherMain?: string; humidity?: number; windSpeed?: number }> = {};
        // 1. Process dailyWeather (Automated)
        dailyWeather.forEach(w => {
            const key = `${w.date}|${w.storeId}`;
            m[key] = { temp: w.temp, tempMin: w.tempMin, tempMax: w.tempMax, weather: w.weather, weatherMain: w.weatherMain, humidity: w.humidity, windSpeed: w.windSpeed };
        });
        // 2. Process dailyReports (Manual entry - overrides automated if exists)
        dailyReports.filter(r => r.type === 'store' && r.storeId && r.date).forEach(r => {
            const key = `${r.date}|${r.storeId}`;
            if (r.temperature !== undefined) {
                m[key] = { temp: r.temperature, tempMin: r.temperatureMin, tempMax: r.temperatureMax, weather: r.weather, weatherMain: r.weatherMain, humidity: r.humidity, windSpeed: r.windSpeed };
            }
        });
        return m;
    }, [dailyReports, dailyWeather]);

    const saleQuantities = useMemo(() => new Map(filteredSales.map(sale => [sale.id, salesQuantities(sale.items)])), [filteredSales]);
    // All product IDs that appear in filtered sales (for column headers)
    const usedProductIds = useMemo(() => {
        const ids = new Set<string>();
        filteredSales.forEach(s => s.items.forEach(item => ids.add(item.productId)));
        return [...ids].sort((a, b) => (productMap[a] ?? a).localeCompare(productMap[b] ?? b));
    }, [filteredSales, productMap]);

    const summary = useMemo(() => {
        const productStats: Record<string, number> = {};
        let totalAmt = 0;
        let totalQty = 0;
        let totalNet = 0;
        const entryDays = new Set<string>();

        filteredSales.forEach(sale => {
            totalAmt += sale.totalAmount;
            totalQty += sale.totalQuantity;
            totalNet += sale.totalNetProfit || 0;
            entryDays.add(sale.period);
            sale.items.forEach(item => {
                productStats[item.productId] = (productStats[item.productId] || 0) + item.quantity;
            });
        });

        const daysInPeriod = entryDays.size || 1;
        const avgDailySales = totalAmt / daysInPeriod;

        // Achievement rate if store selected
        let achievementRate = 0;
        let storeGoal = 0;
        if (filterStoreId && logType === 'daily') {
            const filterParts = filterStoreId.split(':');
            const targetId = filterParts.length === 2 ? filterParts[1] : filterStoreId;
            const store = retailStores.find(s => s.id === targetId);
            storeGoal = store?.dailySalesGoal || 0;
            if (storeGoal > 0) {
                // 分子は日毎の平均売上、分母は、日毎の売上目標
                achievementRate = (avgDailySales / storeGoal) * 100;
            }
        }

        // Convert to array and sort by quantity desc
        const sortedProductStats = Object.entries(productStats)
            .map(([id, qty]) => ({ id, name: productMap[id] || id, qty }))
            .sort((a, b) => b.qty - a.qty);

        return { totalAmt, totalQty, totalNet, sortedProductStats, avgDailySales, achievementRate, storeGoal, daysInPeriod };
    }, [filteredSales, productMap, logType, filterMonth, filterStoreId, retailStores]);

    const requestSort = (key: string) => {
        let direction: 'asc' | 'desc' = 'asc';
        if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        } else if (sortConfig && sortConfig.key === key && sortConfig.direction === 'desc') {
            setSortConfig(null);
            return;
        }
        setSortConfig({ key, direction });
    };

    const getSortIcon = (key: string) => {
        if (!sortConfig || sortConfig.key !== key) return <ArrowUpDown className="w-3 h-3 text-slate-300" />;
        return sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-blue-600" /> : <ChevronDown className="w-3 h-3 text-blue-600" />;
    };

    if (!isLoaded) {
        return <p role="status" className="p-8 text-center text-slate-500 animate-pulse">売上記録を読み込み中…</p>;
    }

    if (highlightId && !linkedSale) {
        return <p role="status" className="p-6 text-slate-600">指定された売上記録が見つかりません。</p>;
    }

    if (filteredSales.length === 0 && sales.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-24 text-center">
                <div className="w-20 h-20 rounded-3xl flex items-center justify-center mb-4" style={{ backgroundColor: BRAND_LIGHT }}>
                    <BarChart3 className="w-10 h-10" style={{ color: BRAND }} />
                </div>
                <h3 className="text-base font-bold text-slate-700 mb-2">実績データがありません</h3>
                <p className="text-sm text-slate-400 max-w-sm">「売上入力」タブからデータを登録してください。</p>
            </div>
        );
    }

    return (
        <div className="space-y-5">
            {/* Filter bar */}
            <div className="flex flex-wrap gap-4 bg-white rounded-2xl border border-slate-200 p-4">
                <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl">
                    {(['daily', 'monthly'] as const).map(type => (
                        <button key={type} onClick={() => setLogType(type)}
                            className={`px-4 py-1.5 text-xs font-bold rounded-lg transition-all ${logType === type ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                            {type === 'daily' ? '日次実績' : '月次実績'}
                        </button>
                    ))}
                </div>

                <div className="h-8 w-px bg-slate-200 self-center hidden sm:block" />

                <div className="flex items-center gap-2">
                    <StoreIcon className="w-4 h-4 text-slate-400" />
                    <select value={filterStoreId} onChange={e => setFilterStoreId(e.target.value)}
                        className="text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 font-medium text-slate-700">
                        <option value="">すべての宛先</option>
                        <optgroup label="登録店舗">
                            {retailStores.filter(s => !s.isTrashed).map(s => <option key={`store:${s.id}`} value={`store:${s.id}`}>{s.name}</option>)}
                        </optgroup>
                        {spotRecipients.filter(s => !s.isTrashed).length > 0 && (
                            <optgroup label="スポット宛先">
                                {spotRecipients.filter(s => !s.isTrashed).map(s => <option key={`spot:${s.id}`} value={`spot:${s.id}`}>{s.name}</option>)}
                            </optgroup>
                        )}
                    </select>
                </div>
                <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-slate-400" />
                    {logType === 'daily' ? (
                        <input type="month" value={filterMonth} onChange={e => setFilterMonth(e.target.value)}
                            className="text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 font-medium text-slate-700" />
                    ) : (
                        <select value={filterYear} onChange={e => setFilterYear(e.target.value)}
                            className="text-sm bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 font-medium text-slate-700">
                            {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map(y => (
                                <option key={y} value={y.toString()}>{y}年</option>
                            ))}
                        </select>
                    )}
                </div>

                <div className="h-8 w-px bg-slate-200 self-center hidden sm:block" />

                <button
                    onClick={() => setIsTransposed(!isTransposed)}
                    className={`flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-xl transition-all border ${isTransposed ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300'}`}
                    title="行列を入れ替えて表示"
                >
                    <ArrowUpDown className={`w-4 h-4 transition-transform ${isTransposed ? 'rotate-90' : ''}`} />
                    縦横切替
                </button>

                <div className="h-8 w-px bg-slate-200 self-center hidden sm:block" />

                {retailStores.find(s => `store:${s.id}` === filterStoreId)?.squareLocationId && (
                    <>
                        <button
                            onClick={handleSquareSync}
                            disabled={isSyncingSquare}
                            className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 disabled:bg-purple-300 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95"
                        >
                            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingSquare ? "animate-spin" : ""}`} />
                            {isSyncingSquare ? "同期中..." : "Square同期"}
                        </button>
                        {!isSyncingSquare && (
                            <button
                                onClick={handleDiagnostics}
                                className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all shadow-sm active:scale-95"
                                title="未連携商品の詳細をコンソールに出力します"
                            >
                                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                                連携診断
                            </button>
                        )}
                    </>
                )}



                <button
                    onClick={() => setShowTrash(!showTrash)}
                    disabled={Boolean(highlightId)}
                    className={`flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-xl transition-all border ${showTrash ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-slate-300'}`}
                >
                    <Trash2 className="w-4 h-4" />
                    {showTrash ? "ゴミ箱を非表示" : "ゴミ箱を表示"}
                </button>

                <div className="ml-auto flex items-center text-xs text-slate-400 font-medium self-center">
                    {filteredSales.length}件 / {usedProductIds.length}商品
                </div>
            </div>

            {!showTrash && !isTransposed && filteredSales.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-xs font-medium leading-relaxed text-blue-800">
                    <Edit2 className="mt-0.5 h-4 w-4 shrink-0" />
                    店舗や売上個数を変更する場合は、対象行の右端にある「編集」を押してください。編集後の保存時に、在庫も変更差分だけ自動調整されます。
                </div>
            )}

            {/* Summary Dashboard */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">期間売上総額</div>
                    <div className="flex items-baseline justify-between mb-1">
                        <div className="text-2xl font-black" style={{ color: BRAND }}>
                            ¥{summary.totalAmt.toLocaleString()}
                        </div>
                        <div className="text-[10px] font-bold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
                            差引手取額: ¥{summary.totalNet.toLocaleString()}
                        </div>
                    </div>
                    <div className="text-[10px] text-slate-400 font-bold border-t border-slate-50 pt-1.5 flex justify-between">
                        <span>{logType === 'monthly' ? '記録月あたり売上' : '記録日あたり売上'}</span>
                        <span className="text-slate-600">¥{Math.round(summary.avgDailySales).toLocaleString()}</span>
                    </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">目標達成状況</div>
                    {summary.storeGoal > 0 ? (
                        <>
                            <div className="flex items-end justify-between mb-1.5">
                                <div className="text-2xl font-black text-slate-800">
                                    {Math.round(summary.achievementRate)}<small className="ml-1 text-xs text-slate-400">%</small>
                                </div>
                                <div className="text-[10px] font-bold text-slate-400 pb-1">目標: ¥{summary.storeGoal.toLocaleString()}/日</div>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className="h-full rounded-full transition-all duration-1000"
                                    style={{
                                        width: `${Math.min(summary.achievementRate, 100)}%`,
                                        backgroundColor: summary.achievementRate >= 100 ? '#10b981' : BRAND
                                    }}
                                />
                            </div>
                        </>
                    ) : (
                        <div className="flex flex-col items-center justify-center h-full pt-1 opacity-40">
                            <Target className="w-5 h-5 text-slate-300 mb-1" />
                            <span className="text-[10px] font-bold text-slate-400">{logType === 'monthly' ? '日次集計で表示' : '目標未設定'}</span>
                        </div>
                    )}
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">期間販売合計</div>
                    <div className="text-2xl font-black text-slate-800">
                        {summary.totalQty.toLocaleString()}<small className="ml-1 text-xs text-slate-400">個</small>
                    </div>
                    <div className="text-[10px] text-slate-400 font-bold border-t border-slate-50 pt-1.5 flex justify-between">
                        <span>{logType === 'monthly' ? '記録月あたり' : '記録日あたり'}</span>
                        <span className="text-slate-600">{(summary.totalQty / summary.daysInPeriod).toFixed(1)}個</span>
                    </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                    <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">商品別売上</div>
                    <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1 custom-scrollbar">
                        {summary.sortedProductStats.map(stat => (
                            <div key={stat.id} className="flex items-center gap-1 bg-slate-50 border border-slate-100 px-2 py-0.5 rounded-lg">
                                <span className="text-[10px] font-bold text-slate-700 truncate max-w-[60px]">{stat.name}</span>
                                <span className="text-[11px] font-black text-blue-600">{stat.qty}</span>
                            </div>
                        ))}
                        {summary.sortedProductStats.length === 0 && <span className="text-[10px] text-slate-300">なし</span>}
                    </div>
                </div>
            </div>

            {filteredSales.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center bg-white rounded-2xl border border-slate-200">
                    <Package className="w-10 h-10 text-slate-200 mb-3" />
                    <p className="text-sm text-slate-400">選択した条件に一致するデータがありません</p>
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    <div className="overflow-x-auto">
                        {!isTransposed ? (
                            <table className="w-full text-sm border-collapse min-w-[700px]">
                                <thead>
                                    {/* Row 1: date / store / weather + product group header */}
                                    <tr className="bg-slate-50 border-b border-slate-200">
                                        <th
                                            className="px-4 py-3 text-left text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap w-28 cursor-pointer hover:bg-slate-100 transition-colors"
                                            onClick={() => requestSort('period')}
                                        >
                                            <div className="flex items-center gap-2">
                                                {logType === 'daily' ? '日付' : '対象月'} {getSortIcon('period')}
                                            </div>
                                        </th>
                                        <th
                                            className="px-4 py-3 text-left text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap cursor-pointer hover:bg-slate-100 transition-colors"
                                            onClick={() => requestSort('store')}
                                        >
                                            <div className="flex items-center gap-2">
                                                店舗 / 宛先 {getSortIcon('store')}
                                            </div>
                                        </th>
                                        {logType === 'daily' && <th className="px-4 py-3 text-center text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap w-40">天気</th>}
                                        {usedProductIds.map(pid => (
                                            <th key={pid} className="px-3 py-3 text-center text-xs font-bold text-slate-600 whitespace-nowrap min-w-[90px]">
                                                {productMap[pid] ?? pid.slice(0, 8)}
                                            </th>
                                        ))}
                                        <th
                                            className="px-4 py-3 text-right text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap cursor-pointer hover:bg-slate-100 transition-colors"
                                            onClick={() => requestSort('totalQuantity')}
                                        >
                                            <div className="flex items-center justify-end gap-2">
                                                個数 {getSortIcon('totalQuantity')}
                                            </div>
                                        </th>
                                        <th
                                            className="px-4 py-3 text-right text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap cursor-pointer hover:bg-slate-100 transition-colors"
                                            onClick={() => requestSort('totalAmount')}
                                        >
                                            <div className="flex items-center justify-end gap-2">
                                                売上額 {getSortIcon('totalAmount')}
                                            </div>
                                        </th>
                                        <th
                                            className="px-4 py-3 text-right text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap cursor-pointer hover:bg-slate-100 transition-colors"
                                            onClick={() => requestSort('totalNetProfit')}
                                        >
                                            <div className="flex items-center justify-end gap-2 text-right">
                                                差引手取額 {getSortIcon('totalNetProfit')}
                                            </div>
                                        </th>
                                        <th className="px-4 py-3 text-center text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap w-24">操作</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {sortedSales.map((sale, idx) => {
                                        const weatherKey = `${sale.period}|${sale.storeId}`;
                                        const mw = weatherMap[weatherKey];
                                        // Priority: 1. Sale record's weather fields, 2. Fallback to weatherMap
                                        const w = sale.temperature !== undefined 
                                            ? { 
                                                temp: sale.temperature, 
                                                tempMin: sale.temperatureMin ?? mw?.tempMin, 
                                                tempMax: sale.temperatureMax ?? mw?.tempMax, 
                                                weather: sale.weather ?? mw?.weather, 
                                                weatherMain: sale.weatherMain ?? mw?.weatherMain
                                              }
                                            : mw;
                                        const itemQtyMap = saleQuantities.get(sale.id)!;

                                        const dateObj = new Date(sale.period);
                                        const dayOfWeek = dateObj.getDay();
                                        const holidayName = getHolidayName(sale.period);

                                        let bgClass = idx % 2 === 0 ? '' : 'bg-slate-50/30';
                                        if (dayOfWeek === 0 || !!holidayName) bgClass = 'bg-red-50/40';
                                        else if (dayOfWeek === 6) bgClass = 'bg-blue-50/40';

                                        const dayLabels = ["日", "月", "火", "水", "木", "金", "土"];
                                        const dayLabel = dayLabels[dayOfWeek];

                                        return (
                                            <tr 
                                                key={sale.id} 
                                                id={`sale-${sale.id}`}
                                                className={`border-b transition-all duration-500 ${
                                                    highlightId === sale.id 
                                                        ? "bg-blue-100/50 border-blue-200 ring-2 ring-blue-500/20" 
                                                        : `border-slate-100 hover:bg-slate-50/60 ${bgClass}`
                                                }`}
                                            >
                                                <td className="px-4 py-3 font-bold text-slate-800 whitespace-nowrap text-xs">
                                                    <div className="flex items-center gap-1.5">
                                                        <span>{sale.period.replace(/-/g, "/")}</span>
                                                        <span className={`text-[9px] px-1 py-0.5 rounded ${dayOfWeek === 0 || !!holidayName ? "text-red-600 bg-red-100" : dayOfWeek === 6 ? "text-blue-600 bg-blue-100" : "text-slate-400 bg-slate-100"}`}>
                                                            {dayLabel}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 text-slate-600 whitespace-nowrap text-[11px] font-medium leading-tight">
                                                    {storeMap[sale.storeId] ?? sale.storeId}
                                                    {sale.recipientType === 'spot' && <span className="ml-1 text-[9px] bg-amber-100 text-amber-700 px-1 py-0.5 rounded">スポット</span>}
                                                    {(sale as any).isInvoice && <span className="ml-1 text-[9px] bg-blue-100 text-blue-700 px-1 py-0.5 rounded font-black">請求書</span>}
                                                    {(sale as any).isDeliveryNote && <span className="ml-1 text-[9px] bg-rose-100 text-rose-700 px-1 py-0.5 rounded font-black">納品書</span>}
                                                </td>
                                                {logType === 'daily' && (
                                                    <td className="px-4 py-3">
                                                        {w ? (
                                                            <div className="flex items-center gap-1.5 justify-center">
                                                                <WeatherIcon main={w.weatherMain} size={4} />
                                                                <div className="text-center">
                                                                    <div className="font-bold text-slate-800 text-[10px] leading-none">{w.temp}°C</div>
                                                                    {(w.tempMin !== undefined && w.tempMax !== undefined) && (
                                                                        <div className="flex items-center gap-0.5 mt-0.5 justify-center">
                                                                            <span className="text-[9px] font-bold text-red-500">{w.tempMax}°</span>
                                                                            <span className="text-[8px] text-slate-300">/</span>
                                                                            <span className="text-[9px] font-bold text-blue-500">{w.tempMin}°</span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        ) : <div className="text-center text-[9px] text-slate-300">なし</div>}
                                                    </td>
                                                )}
                                                {usedProductIds.map(pid => {
                                                    const qty = itemQtyMap[pid] ?? 0;
                                                    return (
                                                        <td key={pid} className="px-3 py-3 text-center">
                                                            {qty > 0 ? (
                                                                <span className="inline-flex items-center justify-center min-w-[1.8rem] px-1.5 py-0.5 rounded-lg font-black text-xs"
                                                                    style={{ backgroundColor: BRAND_LIGHT, color: BRAND }}>
                                                                    {qty}
                                                                </span>
                                                            ) : <span className="text-slate-100 text-[10px]">—</span>}
                                                        </td>
                                                    );
                                                })}
                                                <td className="px-4 py-3 text-right font-bold text-slate-800 whitespace-nowrap text-xs">
                                                    {sale.totalQuantity}
                                                </td>
                                                <td className="px-4 py-3 text-right font-semibold text-slate-700 whitespace-nowrap text-xs">
                                                    ¥{sale.totalAmount.toLocaleString()}
                                                </td>
                                                <td className="px-4 py-3 text-right font-black whitespace-nowrap text-xs" style={{ color: BRAND }}>
                                                    ¥{sale.totalNetProfit.toLocaleString()}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {showTrash ? (
                                                        <div className="flex items-center justify-center gap-1">
                                                            <button
                                                                type="button"
                                                                onClick={() => restoreSale(sale.id)}
                                                                className="p-1.5 text-green-600 hover:bg-green-50 rounded-lg"
                                                                title="売上を復元"
                                                                aria-label={`${sale.period}の売上を復元`}
                                                            >
                                                                <RotateCcw className="w-4 h-4" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={async () => {
                                                                    if (await confirmDialog("この売上データを完全に削除しますか？この操作は取り消せません。", { confirmLabel: "完全に削除", tone: "danger" })) {
                                                                        permanentlyDeleteSale(sale.id);
                                                                    }
                                                                }}
                                                                className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg"
                                                                title="完全に削除"
                                                                aria-label={`${sale.period}の売上を完全削除`}
                                                            >
                                                                <Trash2 className="w-4 h-4" />
                                                            </button>
                                                        </div>
                                                    ) : ((sale as any).isInvoice || (sale as any).isDeliveryNote) ? (
                                                        <Link
                                                            href={recordHref('/documents', sale.id)}
                                                            className="p-1.5 text-blue-400 hover:bg-slate-50 rounded-lg inline-block"
                                                            title={(sale as any).isDeliveryNote ? "納品書詳細を表示" : "請求書詳細を表示"}
                                                        >
                                                            <FileText className="w-4 h-4" />
                                                        </Link>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => onEdit(sale)}
                                                            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-black text-blue-700 transition-colors hover:bg-blue-100"
                                                            title="店舗・日付・売上個数などを編集"
                                                            aria-label={`${sale.period}の売上を編集`}
                                                        >
                                                            <Edit2 className="w-3.5 h-3.5" />
                                                            編集
                                                        </button>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr className="border-t-2 border-slate-200 bg-slate-50/80">
                                        <td colSpan={logType === 'daily' ? 3 : 2} className="px-4 py-3 text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                            商品別合計
                                        </td>
                                        {usedProductIds.map(pid => {
                                            const total = filteredSales.reduce((sum, s) => sum + (saleQuantities.get(s.id)?.[pid] ?? 0), 0);
                                            return (
                                                <td key={pid} className="px-3 py-3 text-center">
                                                    {total > 0 ? <span className="text-sm font-black text-slate-700">{total}</span> : <span className="text-slate-200 text-xs">—</span>}
                                                </td>
                                            );
                                        })}
                                        <td colSpan={4} className="bg-slate-50/20"></td>
                                    </tr>
                                </tfoot>
                            </table>
                        ) : (
                            /* ──────── Transposed Table (Product Rows, Date Columns) ──────── */
                            <table className="w-full text-sm border-collapse min-w-[700px]">
                                <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200">
                                        <th className="px-6 py-4 text-left text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                                            商品名 / 日付
                                        </th>
                                        {sortedSales.map(sale => {
                                            const dateObj = new Date(sale.period);
                                            const dayOfWeek = dateObj.getDay();
                                            const holidayName = getHolidayName(sale.period);
                                            const dayLabels = ["日", "月", "火", "水", "木", "金", "土"];
                                            const dayLabel = dayLabels[dayOfWeek];
                                            const isSun = dayOfWeek === 0 || !!holidayName;
                                            const isSat = dayOfWeek === 6;

                                            const weatherKey = `${sale.period}|${sale.storeId}`;
                                            const mw = weatherMap[weatherKey];
                                            const w = sale.temperature !== undefined 
                                                ? { 
                                                    temp: sale.temperature, 
                                                    tempMin: sale.temperatureMin ?? mw?.tempMin, 
                                                    tempMax: sale.temperatureMax ?? mw?.tempMax, 
                                                    weather: sale.weather ?? mw?.weather, 
                                                    weatherMain: sale.weatherMain ?? mw?.weatherMain
                                                  }
                                                : mw;
                                            return (
                                                <th key={sale.id} className="px-3 py-3 text-center whitespace-nowrap min-w-[80px]">
                                                    <div className="text-[10px] font-bold text-slate-500 mb-0.5 leading-none">
                                                        {sale.period.split('-').slice(1).join('/')}
                                                    </div>
                                                    <div className={`text-[10px] inline-block px-1 rounded font-black ${isSun ? 'text-red-500' : isSat ? 'text-blue-500' : 'text-slate-400'}`}>
                                                        {dayLabel}
                                                    </div>
                                                    {logType === 'daily' && w && (
                                                        <div className="mt-1 flex flex-col items-center">
                                                            <div className="flex items-center gap-1 justify-center">
                                                                <WeatherIcon main={w.weatherMain} size={3} />
                                                                <span className="text-[9px] font-bold text-slate-700">{w.temp}°</span>
                                                            </div>
                                                            {(w.tempMin !== undefined && w.tempMax !== undefined) && (
                                                                <div className="flex items-center justify-center gap-0.5 mt-0.5">
                                                                    <span className="text-[8px] font-bold text-red-500">{w.tempMax}°</span>
                                                                    <span className="text-[8px] text-slate-300">/</span>
                                                                    <span className="text-[8px] font-bold text-blue-500">{w.tempMin}°</span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </th>
                                            );
                                        })}
                                        <th className="px-6 py-4 text-right text-xs font-black text-slate-500 uppercase tracking-wider whitespace-nowrap bg-slate-50 border-l border-slate-200">
                                            合計個数
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {usedProductIds.map((pid, idx) => {
                                        let rowQtyTotal = 0;
                                        return (
                                            <tr key={pid} className={`border-b border-slate-100 hover:bg-slate-50/50 transition-colors ${idx % 2 === 0 ? '' : 'bg-slate-50/30'}`}>
                                                <td className="px-6 py-3 font-bold text-slate-700 whitespace-nowrap sticky left-0 bg-white z-10 border-r border-slate-100">
                                                    <div className="text-[10px] text-slate-400 leading-tight mb-0.5">
                                                        {brands.find(b => b.id === products.find(p => p.id === pid)?.brandId)?.name || ""}
                                                    </div>
                                                    <div className="text-xs truncate max-w-[150px]">{productMap[pid] ?? pid}</div>
                                                </td>
                                                {sortedSales.map(sale => {
                                                    const qty = saleQuantities.get(sale.id)?.[pid] ?? 0;
                                                    rowQtyTotal += qty;
                                                    return (
                                                        <td key={`${sale.id}-${pid}`} className="px-3 py-3 text-center">
                                                            {qty > 0 ? (
                                                                <span className="inline-flex items-center justify-center min-w-[1.8rem] px-1.5 py-0.5 rounded-lg font-black text-xs"
                                                                    style={{ backgroundColor: BRAND_LIGHT, color: BRAND }}>
                                                                    {qty}
                                                                </span>
                                                            ) : <span className="text-slate-100 text-[10px]">—</span>}
                                                        </td>
                                                    );
                                                })}
                                                <td className="px-6 py-3 text-right bg-slate-50/30 border-l border-slate-100 font-black text-slate-800 text-sm">
                                                    {rowQtyTotal}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr className="border-t-2 border-slate-200 bg-slate-100/50">
                                        <td className="px-6 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest sticky left-0 bg-slate-100 z-10 border-r border-slate-200">
                                            日毎売上合計 (個)
                                        </td>
                                        {sortedSales.map(sale => (
                                            <td key={`total-${sale.id}`} className="px-3 py-4 text-center font-black text-slate-700">
                                                {sale.totalQuantity}
                                            </td>
                                        ))}
                                        <td className="px-6 py-4 text-right font-black text-blue-600 bg-blue-50/50 border-l border-slate-200">
                                            {filteredSales.reduce((s, r) => s + r.totalQuantity, 0)}
                                        </td>
                                    </tr>
                                    <tr className="bg-slate-50/80">
                                        <td className="px-6 py-3 text-[10px] font-black text-slate-400 uppercase tracking-widest sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                                            差引手取額 (¥)
                                        </td>
                                        {sortedSales.map(sale => (
                                            <td key={`net-${sale.id}`} className="px-3 py-3 text-center text-[10px] font-bold text-slate-500">
                                                ¥{sale.totalNetProfit.toLocaleString()}
                                            </td>
                                        ))}
                                        <td className="px-6 py-3 text-right font-black text-blue-700 bg-blue-100/30 border-l border-slate-200">
                                            ¥{filteredSales.reduce((s, r) => s + (r.totalNetProfit || 0), 0).toLocaleString()}
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

import { convertToCSV, downloadCSV } from "@/lib/csvUtils";

// ─── Page ─────────────────────────────────────────────────────────────────────
function SalesPageContent() {
    const searchParams = useSearchParams();
    useEffect(() => {
        if (!checkIsDemoMode()) void apiFetch("/api/amazon/sync", { method: "POST" }).catch(() => {});
    }, []);
    const filterDate = searchParams.get('date');
    const highlightId = searchParams.get('id');
    return <SalesView key={searchParams.toString()} filterDate={filterDate} highlightId={highlightId}
        initialTab={getSalesTab(searchParams.get('tab'), filterDate, highlightId)} />;
}

function SalesView({ filterDate, highlightId, initialTab }: {
    filterDate: string | null;
    highlightId: string | null;
    initialTab: 'input' | 'log' | 'analysis';
}) {
    const [activeTab, setActiveTab] = useState(initialTab);
    const [editingSale, setEditingSale] = useState<Sale | null>(null);
    const { sales, unifiedSales, products, retailStores } = useStore();

    const handleExport = () => {
        // Build export rows from sales data
        const exportRows: any[] = [];

        unifiedSales.forEach(sale => {
            const store = retailStores.find(s => s.id === sale.storeId);
            sale.items.forEach(item => {
                const product = products.find(p => p.id === item.productId);
                exportRows.push({
                    ID: sale.id,
                    日付: sale.period,
                    区分: sale.type === 'daily' ? '日次' : '月次',
                    店舗名: store?.name || '不明',
                    商品ID: item.productId,
                    商品名: product?.name || '不明',
                    バリエーション: product?.variantName || '',
                    単価: item.priceAtSale,
                    数量: item.quantity,
                    小計: item.subtotal,
                    店舗手数料: item.commission,
                    差引手取額: item.netProfit
                });
            });
        });

        const csv = convertToCSV(exportRows);
        downloadCSV(csv, `sales_export_${japanDate()}.csv`);
    };

    // Show success toast from input tab — handled inside SalesInputTab
    const tabs = [
        { id: 'input', label: '売上入力', icon: Save },
        { id: 'log', label: '実績ログ', icon: BarChart3 },
        { id: 'analysis', label: '販売分析', icon: Sparkles },
    ] as const;

    return (
        <div className="p-4 sm:p-8 max-w-6xl mx-auto">
            {/* Header */}
            <div className="flex flex-wrap justify-between items-center mb-6 gap-4">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        {(filterDate || highlightId) && (
                            <Link href="/sales?tab=log" aria-label="売上実績一覧に戻る" className="p-1 hover:bg-slate-100 rounded-lg text-slate-400 hover:text-slate-600 transition-colors">
                                <ChevronLeft className="w-4 h-4" />
                            </Link>
                        )}
                        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                            {filterDate ? `${filterDate.replace(/-/g, "/")} の売上実績` : "売上管理"}
                        </h1>
                    </div>
                    <p className="text-slate-500 text-sm">売上の入力と日別実績・天気の確認</p>
                </div>

                <div className="flex items-center gap-3 w-full sm:w-auto">
                    <button
                        onClick={handleExport}
                        className="flex items-center justify-center gap-2 bg-white text-slate-700 px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors shadow-sm font-medium w-full sm:w-auto"
                    >
                        <Save className="w-4 h-4 text-slate-400" />
                        実績CSV出力
                    </button>
                </div>
            </div>

            {/* Tab bar */}
            {!filterDate && !highlightId && (
                <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl mb-6 w-full sm:w-fit overflow-x-auto">
                    {tabs.map(tab => {
                        const Icon = tab.icon;
                        return (
                            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
                                className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold transition-all ${activeTab === tab.id ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}>
                                <Icon className="w-4 h-4" />
                                {tab.label}
                                {tab.id === 'log' && unifiedSales.filter(s => s.type === 'daily').length > 0 && (
                                    <span className="ml-0.5 text-[10px] font-black px-1.5 py-0.5 rounded-full text-white" style={{ backgroundColor: BRAND }}>
                                        {unifiedSales.filter(s => s.type === 'daily').length}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Tab content */}
            {activeTab === 'input' && (!filterDate || editingSale) && (
                <SalesInputTab
                    editingSale={editingSale}
                    onClearEdit={() => {
                        setEditingSale(null);
                        if (filterDate || highlightId) setActiveTab('log');
                    }}
                    onEditExisting={(sale) => {
                        setEditingSale(sale);
                        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                />
            )}
            {activeTab === 'log' && (
                <DailyLogTab
                    filterDate={filterDate || undefined}
                    onEdit={(sale) => {
                        setEditingSale(sale);
                        setActiveTab('input');
                        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                />
            )}
            {activeTab === 'analysis' && !filterDate && <SalesAnalysisTab />}
        </div>
    );
}

export default function SalesPage() {
    return (
        <Suspense fallback={<div className="p-8">読み込み中...</div>}>
            <SalesPageContent />
        </Suspense>
    );
}
