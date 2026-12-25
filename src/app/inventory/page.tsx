"use client";

import { useState, useMemo } from "react";
import { useStore, StoreStockMovement } from "@/lib/store";
import { showNotification } from "@/lib/notifications";
import { syncWithSquare, resetSquareData } from "@/lib/square-sync-client";
import { apiFetch, DemoModeError } from "@/lib/apiClient";

import {
    Package,
    History,
    AlertTriangle,
    ArrowUpRight,
    ArrowDownRight,
    Search,
    ClipboardList,
    Plus,
    Filter,
    ChevronUp,
    ChevronDown,
    ArrowUpDown,
    Settings,
    X,
    RefreshCw,
    Store,
    ArrowRight,
    Building2,
    FileSpreadsheet,
    Layers,
    Sparkles,
    Clock,
    Box
} from "lucide-react";
import Link from "next/link";
import { recordHref } from "@/lib/navigation";
import { NumberInput } from "@/components/NumberInput";
import { japanDate } from "@/lib/businessDate";
import { confirmDialog } from "@/lib/confirmDialog";
import { buildProductStockHistory, type ProductStockHistoryItem } from "@/lib/productStockHistory";
import { useDialogA11y } from "@/lib/useDialogA11y";

export default function InventoryPage() {
    const { isLoaded, products, stockMovements, suppliers, storeStocks, retailStores, loadingProducts, updateStoreStock, mutateSales, mutateProducts, mutateStockMovements, sales } = useStore();

    const [viewType, setViewType] = useState<'global' | 'store' | 'delivery'>('global');
    const [selectedStoreId, setSelectedStoreId] = useState<string>("");
    const [searchTerm, setSearchTerm] = useState("");
    const [selectedSupplierId, setSelectedSupplierId] = useState<string>("all");
    const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
    const [adjustmentTarget, setAdjustmentTarget] = useState<{ storeId: string; productId: string; productName: string; currentStock: number } | null>(null);
    const [historyProductId, setHistoryProductId] = useState<string | null>(null);
    const [isSquareSyncing, setIsSquareSyncing] = useState(false);
    const [isAmazonSyncing, setIsAmazonSyncing] = useState(false);

    // Get low stock products
    const lowStockProducts = products.filter(p => !p.isTrashed && (p.stock || 0) <= (p.alertThreshold || 5));
    const negativeStockProducts = products.filter(p => !p.isTrashed && (p.stock || 0) < 0);

    // Get recent stock movements
    const recentMovements = [...stockMovements]
        .filter(m => !m.isTrashed)
        .sort((a, b) => {
            const getVal = (m: any) => {
                if (m.createdAt?.seconds) return m.createdAt.seconds * 1000;
                if (m.createdAt) return new Date(m.createdAt).getTime();
                if (m.date) return new Date(m.date).getTime();
                return 0;
            };
            return getVal(b) - getVal(a);
        })
        .slice(0, 10);

    // Filter and Sort products
    const filteredProducts = products
        .filter(p => {
            const matchesSearch = !p.isTrashed &&
                (p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                    p.amazonSku?.toLowerCase().includes(searchTerm.toLowerCase()));

            const matchesSupplier = selectedSupplierId === "all" || p.supplierId === selectedSupplierId;

            return matchesSearch && matchesSupplier;
        })
        .sort((a, b) => {
            if (!sortConfig) return 0;

            let valA: any = a[sortConfig.key as keyof typeof a];
            let valB: any = b[sortConfig.key as keyof typeof b];

            // Handle numeric values
            if (typeof valA === 'number' && typeof valB === 'number') {
                return sortConfig.direction === 'asc' ? valA - valB : valB - valA;
            }

            // Handle string values
            valA = (valA || "").toString().toLowerCase();
            valB = (valB || "").toString().toLowerCase();

            if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
            if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
            return 0;
        });

    const handleSort = (key: string) => {
        setSortConfig(prev => {
            if (prev?.key === key) {
                return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
            }
            return { key, direction: 'asc' };
        });
    };

    const getReasonLabel = (reason: string) => {
        switch (reason) {
            case 'sale': return '売上';
            case 'purchase': return '仕入';
            case 'audit': return '棚卸調整';
            case 'amazon_sync': return 'Amazon同期';
            case 'square_sync': return 'Square同期';
            case 'manual': return '手動調整';
            case 'return': return '返品';
            case 'waste': return '廃棄';
            case 'promotion': return '販促提供';
            case 'production': return '制作加工';
            case 'conversion': return '在庫変換';
            default: return reason;
        }
    };

    const handleSquareSync = async () => {
        const squareStores = retailStores.filter(s => !s.isTrashed && s.type === 'C' && s.squareLocationId);
        if (squareStores.length === 0) {
            showNotification("Square連携設定が有効な直営店が見つかりません。", "error");
            return;
        }
        let targetStore = squareStores.find(s => s.id === selectedStoreId);
        if (!targetStore) targetStore = squareStores[0];

        if (!await confirmDialog(`${targetStore.name} のSquareデータを同期しますか？\n(直近1週間の注文取込と在庫の書き込みを行います)`, { confirmLabel: "同期する" })) {
            return;
        }

        setIsSquareSyncing(true);
        try {
            const result = await syncWithSquare(targetStore.id);
            if (result.success) {
                showNotification(result.message, "success");
                await mutateSales();
                await mutateProducts();
                await mutateStockMovements();
            } else {

                let errorMessage = result.message;
                if (result.detail) errorMessage += `\n詳解: ${result.detail}`;
                throw new Error(errorMessage);
            }
        } catch (error: any) {
            console.error("Square Sync Error:", error);
            showNotification(error.message || "Square同期中にエラーが発生しました。", "error");
        } finally {
            setIsSquareSyncing(false);
        }
    };

    // Calculate weekly sales for replenishment view
    const weeklySalesData = useMemo(() => {
        if (viewType !== 'delivery' || !selectedStoreId) return [{}, {}, {}, {}] as Record<string, number>[];

        // Define this week (Mon-Sun) and last week (Mon-Sun)
        const now = new Date();
        const monday = new Date(now);
        monday.setDate(now.getDate() - (now.getDay() === 0 ? 6 : now.getDay() - 1));
        monday.setHours(0, 0, 0, 0);

        const mondays: Date[] = [];
        for (let i = 0; i < 4; i++) {
            const m = new Date(monday);
            m.setDate(monday.getDate() - (i * 7));
            mondays.push(m);
        }

        const stats: Record<string, number>[] = [{}, {}, {}, {}];

        sales.filter(s => !s.isTrashed).forEach(sale => {
            if (sale.storeId !== selectedStoreId) return;
            const saleDate = new Date(sale.period);
            
            for (let i = 0; i < 4; i++) {
                const currentMon = mondays[i];
                const nextMon = i === 0 ? new Date(now.getTime() + 86400000 * 7) : mondays[i-1];

                if (saleDate >= currentMon && (i === 0 || saleDate < nextMon)) {
                    sale.items.forEach(item => {
                        stats[i][item.productId] = (stats[i][item.productId] || 0) + item.quantity;
                    });
                    break;
                }
            }
        });

        return stats;
    }, [viewType, selectedStoreId, sales]);
    


    if (!isLoaded) {
        return <div role="status" className="p-4 sm:p-8 text-slate-500 animate-pulse">在庫データを読み込み中...</div>;
    }

    return (
        <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6 pb-20">
            {/* 業務導線クイックハブ（在庫を増減させる全オペレーションへの直接タブ） */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide border-b border-slate-200/80">
                <Link
                    href="/inventory"
                    className="px-4 py-2 bg-[#1e3a8a] text-white rounded-xl text-xs font-black shadow-sm flex items-center gap-2 whitespace-nowrap"
                >
                    <Package className="w-3.5 h-3.5" /> 在庫・配置管理
                </Link>
                <Link
                    href="/products/composite-production"
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                    <Sparkles className="w-3.5 h-3.5 text-orange-500" /> セット商品制作
                </Link>
                <Link
                    href="/products/conversion"
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                    <Layers className="w-3.5 h-3.5 text-blue-600" /> 小分け・在庫変換
                </Link>
                <Link
                    href="/work-logs"
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                    <Clock className="w-3.5 h-3.5 text-indigo-600" /> 製造工数記録
                </Link>
                <Link
                    href="/products"
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                    <Box className="w-3.5 h-3.5 text-slate-500" /> 商品マスタ
                </Link>
                <Link
                    href="/inventory/fiscal-report"
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-amber-600" /> 決算在庫レポート
                </Link>
            </div>

            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-black text-slate-900 tracking-tight flex items-center gap-3">
                        <Package className="w-8 h-8 text-[#1e3a8a]" />
                        在庫・製造・配置
                    </h1>
                    <p className="text-slate-500 font-medium mt-1">
                        在庫状況の確認、セット制作・小分け変換、履歴の追跡、および棚卸しを行います。
                    </p>
                </div>
                <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 w-full md:w-auto">
                    <Link
                        href="/products/composite-production"
                        className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2.5 bg-orange-500 text-white font-bold rounded-xl hover:bg-orange-600 transition-all shadow-md shadow-orange-900/10 whitespace-nowrap active:scale-95"
                    >
                        <Sparkles className="w-4 h-4" />
                        セット商品制作
                    </Link>
                    <Link
                        href="/products/conversion"
                        className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 py-2.5 bg-white border border-blue-200 text-blue-700 font-bold rounded-xl hover:bg-blue-50 transition-all shadow-sm whitespace-nowrap active:scale-95"
                    >
                        <Layers className="w-4 h-4" />
                        小分け・在庫変換
                    </Link>
                    <Link
                        href="/inventory/audits"
                        className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 sm:px-5 py-2.5 bg-white border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-all shadow-sm whitespace-nowrap"
                    >
                        <ClipboardList className="w-5 h-5" />
                        棚卸し履歴
                    </Link>
                    {retailStores.some(s => !s.isTrashed && s.type === 'C' && s.squareLocationId) && (
                        <div className="flex items-center gap-2">
                            <button
                                onClick={handleSquareSync}
                                disabled={isSquareSyncing || isAmazonSyncing}
                                className="flex items-center gap-2 px-5 py-2.5 bg-purple-600 text-white font-bold rounded-xl hover:bg-purple-700 disabled:bg-purple-300 transition-all shadow-lg shadow-purple-900/10 active:scale-95"
                            >
                                <RefreshCw className={`w-5 h-5 ${isSquareSyncing ? 'animate-spin' : ''}`} />
                                {isSquareSyncing ? 'Square同期中' : 'Square同期'}
                            </button>
                        </div>
                    )}

                    <button
                        onClick={async () => {
                            if (isAmazonSyncing || isSquareSyncing) return;
                            setIsAmazonSyncing(true);
                            try {
                                const res = await apiFetch("/api/amazon/sync", { method: "POST" });
                                const data = await res.json();
                                if (data.success) {
                                    showNotification(data.message, "success");
                                    await mutateProducts();
                                    await mutateStockMovements();
                                } else {
                                    throw new Error(data.message || data.error);
                                }
                            } catch (error: any) {
                                if (error instanceof DemoModeError) {
                                    showNotification("デモ中はAmazon同期をご利用いただけません。", "error");
                                } else {
                                    showNotification("同期に失敗しました。", "error");
                                }
                            } finally {
                                setIsAmazonSyncing(false);
                            }
                        }}
                        disabled={isAmazonSyncing || isSquareSyncing}
                        className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 sm:px-5 py-2.5 bg-[#FF9900] text-white font-bold rounded-xl hover:bg-[#e68a00] disabled:bg-[#ffcc80] transition-all shadow-lg shadow-orange-900/10 active:scale-95 whitespace-nowrap"
                    >
                        <RefreshCw className={`w-5 h-5 ${isAmazonSyncing ? 'animate-spin' : ''}`} />
                        {isAmazonSyncing ? 'Amazon同期中' : 'Amazon同期'}
                    </button>

                    <Link
                        href="/inventory/fiscal-report"
                        className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 sm:px-5 py-2.5 bg-amber-600 text-white font-bold rounded-xl hover:bg-amber-700 transition-all shadow-lg shadow-amber-900/10 whitespace-nowrap active:scale-95"
                    >
                        <Building2 className="w-5 h-5" />
                        決算在庫レポート
                    </Link>

                    <Link
                        href="/inventory/audits/new"
                        className="flex flex-1 sm:flex-none items-center justify-center gap-2 px-4 sm:px-5 py-2.5 bg-[#1e3a8a] text-white font-bold rounded-xl hover:bg-blue-800 transition-all shadow-lg shadow-blue-900/10 whitespace-nowrap"
                    >
                        <Plus className="w-5 h-5" />
                        新規棚卸し
                    </Link>
                </div>
            </div>

            {/* Summary Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 rounded-3xl border border-slate-200/60 shadow-sm space-y-4">
                    <div className="flex items-center justify-between">
                        <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center text-[#1e3a8a]">
                            <Package className="w-6 h-6" />
                        </div>
                        {lowStockProducts.length > 0 && (
                            <div className="px-3 py-1 bg-red-50 text-red-600 text-xs font-black rounded-full flex items-center gap-1">
                                <AlertTriangle className="w-3 h-3" />
                                在庫不足あり
                            </div>
                        )}
                    </div>
                    <div>
                        <p className="text-sm font-bold text-slate-400 uppercase tracking-wider">総商品数</p>
                        <p className="text-3xl font-black text-slate-900 leading-none mt-1">
                            {products.filter(p => !p.isTrashed).length}
                            <span className="text-lg ml-1 font-bold text-slate-400">品目</span>
                        </p>
                    </div>
                </div>

                <div className="bg-white p-6 rounded-3xl border border-slate-200/60 shadow-sm space-y-4">
                    <div className="w-12 h-12 bg-red-50 rounded-2xl flex items-center justify-center text-red-600">
                        <AlertTriangle className="w-6 h-6" />
                    </div>
                    <div>
                        <p className="text-sm font-bold text-slate-400 uppercase tracking-wider">在庫アラート</p>
                        <p className="text-3xl font-black text-red-600 leading-none mt-1">
                            {lowStockProducts.length}
                            <span className="text-lg ml-1 font-bold text-slate-400">品目</span>
                        </p>
                    </div>
                </div>

                <div className="bg-white p-6 rounded-3xl border border-slate-200/60 shadow-sm space-y-4">
                    <div className="w-12 h-12 bg-amber-50 rounded-2xl flex items-center justify-center text-amber-600">
                        <History className="w-6 h-6" />
                    </div>
                    <div>
                        <p className="text-sm font-bold text-slate-400 uppercase tracking-wider">本日の在庫移動</p>
                        <p className="text-3xl font-black text-slate-900 leading-none mt-1">
                            {stockMovements.filter(m => m.date === japanDate()).length}
                            <span className="text-lg ml-1 font-bold text-slate-400">件</span>
                        </p>
                    </div>
                </div>
            </div>

            {negativeStockProducts.length > 0 && (
                <div className="rounded-2xl border-2 border-red-200 bg-red-50 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                        <AlertTriangle className="w-6 h-6 text-red-600 shrink-0 mt-0.5" />
                        <div>
                            <h2 className="font-black text-red-800">マイナス在庫が {negativeStockProducts.length} 品目あります</h2>
                            <p className="mt-1 text-sm text-red-700 leading-relaxed">
                                {negativeStockProducts.slice(0, 5).map(product => `${product.name}（${product.stock}）`).join('、')}
                                {negativeStockProducts.length > 5 ? `、ほか${negativeStockProducts.length - 5}品目` : ''}
                            </p>
                            <p className="mt-1 text-xs font-bold text-red-600">実数を確認し、棚卸しで正しい在庫数へ調整してください。</p>
                        </div>
                    </div>
                    <Link
                        href="/inventory/audits/new"
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 text-white text-sm font-black rounded-xl hover:bg-red-700 transition-colors shrink-0"
                    >
                        <ClipboardList className="w-4 h-4" />棚卸しを開始
                    </Link>
                </div>
            )}

            {/* View Switcher */}
            <div className="flex p-1 bg-slate-100 rounded-2xl w-fit">
                <button
                    onClick={() => setViewType('global')}
                    className={`px-6 py-2 rounded-xl text-sm font-black transition-all ${viewType === 'global' ? 'bg-white text-[#1e3a8a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    全体在庫
                </button>
                <button
                    onClick={() => setViewType('store')}
                    className={`px-6 py-2 rounded-xl text-sm font-black transition-all ${viewType === 'store' ? 'bg-white text-[#1e3a8a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    店舗別配置
                </button>
                <button
                    onClick={() => setViewType('delivery')}
                    className={`px-6 py-2 rounded-xl text-sm font-black transition-all ${viewType === 'delivery' ? 'bg-white text-[#1e3a8a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    納品判断アシスト
                </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Inventory List */}
                <div className="lg:col-span-2 space-y-6">
                    <div className="bg-white rounded-3xl border border-slate-200/60 shadow-sm overflow-hidden">
                        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
                            <h2 className="font-black text-slate-900 flex items-center gap-2">
                                <Package className="w-5 h-5 text-slate-400" />
                                {viewType === 'global' ? '在庫一覧' : viewType === 'store' ? '店舗在庫一覧' : '納品判断シート'}
                            </h2>
                            <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
                                {(viewType === 'store' || viewType === 'delivery') && (
                                    <div className="relative group w-full sm:w-auto">
                                        <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-[#1e3a8a] transition-colors" />
                                        <select
                                            value={selectedStoreId}
                                            onChange={(e) => setSelectedStoreId(e.target.value)}
                                            className="w-full sm:w-auto pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700 focus:ring-2 focus:ring-blue-500/20 focus:border-[#1e3a8a] transition-all outline-none appearance-none cursor-pointer hover:bg-slate-50 min-w-[160px]"
                                        >
                                            <option value="">店舗を選択</option>
                                            {retailStores.filter(s => !s.isTrashed && s.type === 'A').map(store => (
                                                <option key={store.id} value={store.id}>{store.name}</option>
                                            ))}
                                        </select>
                                    </div>
                                )}
                                {viewType === 'global' && (
                                    <>
                                        <div className="relative group flex-1 sm:flex-initial">
                                            <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-[#1e3a8a] transition-colors" />
                                            <select
                                                value={selectedSupplierId}
                                                onChange={(e) => setSelectedSupplierId(e.target.value)}
                                                className="w-full sm:w-auto pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700 focus:ring-2 focus:ring-blue-500/20 focus:border-[#1e3a8a] transition-all outline-none appearance-none cursor-pointer hover:bg-slate-50"
                                            >
                                                <option value="all">すべての仕入先</option>
                                                {suppliers.filter(s => !s.isTrashed).map(supplier => (
                                                    <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                                                ))}
                                            </select>
                                        </div>
                                        <div className="relative group flex-1 sm:flex-initial">
                                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-[#1e3a8a] transition-colors" />
                                            <input
                                                type="text"
                                                placeholder="商品名・SKUで検索"
                                                value={searchTerm}
                                                onChange={(e) => setSearchTerm(e.target.value)}
                                                className="pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500/20 focus:border-[#1e3a8a] transition-all outline-none w-full sm:w-64"
                                            />
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-left">
                                <thead className="bg-slate-50/50 text-[10px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-100">
                                    <tr>
                                        <th
                                            aria-sort={sortConfig?.key === 'name' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                                            className="p-0"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => handleSort('name')}
                                                className="w-full px-6 py-4 flex items-center gap-1 hover:bg-slate-100/50 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                                            >
                                                商品名
                                                {sortConfig?.key === 'name' ? (
                                                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-[#1e3a8a]" /> : <ChevronDown className="w-3 h-3 text-[#1e3a8a]" />
                                                ) : <ArrowUpDown className="w-3 h-3 opacity-40 group-hover:opacity-100 transition-opacity" />}
                                            </button>
                                        </th>
                                        <th className="px-6 py-4">仕入先</th>
                                        <th
                                            aria-sort={sortConfig?.key === 'stock' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                                            className="p-0 text-right"
                                        >
                                            <button
                                                type="button"
                                                onClick={() => handleSort('stock')}
                                                className="w-full px-6 py-4 flex items-center justify-end gap-1 hover:bg-slate-100/50 transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                                            >
                                                現在庫
                                                {sortConfig?.key === 'stock' ? (
                                                    sortConfig.direction === 'asc' ? <ChevronUp className="w-3 h-3 text-[#1e3a8a]" /> : <ChevronDown className="w-3 h-3 text-[#1e3a8a]" />
                                                ) : <ArrowUpDown className="w-3 h-3 opacity-40 group-hover:opacity-100 transition-opacity" />}
                                            </button>
                                        </th>
                                        <th className="px-6 py-4 text-right">
                                            {viewType === 'delivery' ? '売上推移 (週)' : 'アラート閾値'}
                                        </th>
                                        <th className="px-6 py-4 text-center">ステータス</th>
                                        <th className="px-6 py-4 text-center">履歴</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {viewType === 'delivery' ? (
                                        (() => {
                                            const store = retailStores.find(s => s.id === selectedStoreId);
                                            const activeIds = store?.activeProductIds || [];
                                            const stats = weeklySalesData;

                                            return activeIds.map(pid => {
                                                const product = products.find(p => p.id === pid && !p.isTrashed);
                                                if (!product) return null;
                                                const ss = storeStocks.find(s => s.storeId === selectedStoreId && s.productId === pid);
                                                const currentStock = ss?.stock || 0;
                                                
                                                const s0 = stats[0]?.[pid] || 0; // This week
                                                const s1 = stats[1]?.[pid] || 0; // Last week
                                                const s2 = stats[2]?.[pid] || 0; // 2 weeks ago
                                                const s3 = stats[3]?.[pid] || 0; // 3 weeks ago

                                                // Status Logic (based on avg of last 3 full weeks)
                                                const avgLast3 = (s1 + s2 + s3) / 3;
                                                let status = { label: "安定", color: "bg-slate-50 text-slate-500" };
                                                if (currentStock <= 0) {
                                                    status = { label: "欠品中", color: "bg-red-50 text-red-600" };
                                                } else if (currentStock < avgLast3) {
                                                    status = { label: "不足気味", color: "bg-orange-50 text-orange-600" };
                                                } else if (s0 > 0 && currentStock < s0) {
                                                    status = { label: "要補充", color: "bg-amber-50 text-amber-600" };
                                                }

                                                return (
                                                    <tr key={pid} className="hover:bg-slate-50/80 transition-colors">
                                                        <td className="px-6 py-4">
                                                            <div className="font-bold text-slate-900">{product.name}</div>
                                                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">{product.amazonSku || "No SKU"}</div>
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <div className="text-xs font-bold text-slate-500">
                                                                {suppliers.find(s => s.id === product.supplierId)?.name || "未設定"}
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-right">
                                                            <div className="flex flex-col items-end">
                                                                <span className={`text-lg font-black ${currentStock <= 3 ? 'text-red-600' : 'text-slate-900'}`}>
                                                                    {currentStock}
                                                                </span>
                                                                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter">店舗在庫</span>
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-right">
                                                            <div className="flex items-center justify-end gap-2 text-right">
                                                                <div className="flex flex-col items-end min-w-[32px]">
                                                                    <span className="text-sm font-black text-blue-600">{s0}</span>
                                                                    <span className="text-[9px] font-bold text-blue-400 uppercase tracking-tighter">今週</span>
                                                                </div>
                                                                <div className="w-px h-6 bg-slate-100 mx-0.5"></div>
                                                                <div className="flex flex-col items-end min-w-[32px]">
                                                                    <span className="text-sm font-black text-slate-700">{s1}</span>
                                                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter">先週</span>
                                                                </div>
                                                                <div className="flex flex-col items-end min-w-[32px]">
                                                                    <span className="text-sm font-black text-slate-500">{s2}</span>
                                                                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-tighter">2週</span>
                                                                </div>
                                                                <div className="flex flex-col items-end opacity-40 min-w-[32px]">
                                                                    <span className="text-sm font-black text-slate-400">{s3}</span>
                                                                    <span className="text-[9px] font-bold text-slate-300 uppercase tracking-tighter">3週</span>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-center">
                                                            <span className={`px-2 py-1 text-[10px] font-black rounded-lg ${status.color}`}>
                                                                {status.label}
                                                            </span>
                                                        </td>
                                                        <td className="px-6 py-4 text-center">
                                                            <button
                                                                onClick={() => setHistoryProductId(product.id)}
                                                                className="p-2 text-slate-400 hover:text-[#1e3a8a] hover:bg-slate-100 rounded-xl transition-all"
                                                                title="履歴を確認"
                                                            >
                                                                <History className="w-5 h-5" />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            });
                                        })()
                                    ) : viewType === 'global' ? (
                                        filteredProducts.map((product) => (
                                            <tr key={product.id} className="hover:bg-slate-50/80 transition-colors">
                                                <td className="px-6 py-4">
                                                    <div className="font-bold text-slate-900">{product.name}</div>
                                                    <div className="text-[10px] text-slate-400 font-mono mt-0.5">{product.amazonSku || "No SKU"}</div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="text-xs font-bold text-slate-500">
                                                        {suppliers.find(s => s.id === product.supplierId)?.name || "未設定"}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <span className={`text-lg font-black ${(product.stock || 0) <= (product.alertThreshold || 5) ? 'text-red-600' : 'text-slate-900'}`}>
                                                        {product.stock || 0}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-right font-bold text-slate-400">
                                                    {product.alertThreshold || 5}
                                                </td>
                                                <td className="px-6 py-4 text-center">
                                                    {(product.stock || 0) <= (product.alertThreshold || 5) ? (
                                                        <span className="px-2 py-1 bg-red-50 text-red-600 text-[10px] font-black rounded-lg">要発注</span>
                                                    ) : (
                                                        <span className="px-2 py-1 bg-green-50 text-green-600 text-[10px] font-black rounded-lg">適正</span>
                                                    )}
                                                </td>
                                                <td className="px-6 py-4 text-center">
                                                    <button
                                                        onClick={() => setHistoryProductId(product.id)}
                                                        className="p-2 text-slate-400 hover:text-[#1e3a8a] hover:bg-slate-100 rounded-xl transition-all"
                                                        title="履歴を確認"
                                                    >
                                                        <History className="w-5 h-5" />
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        (() => {
                                            const store = retailStores.find(s => s.id === selectedStoreId);
                                            const activeIds = store?.activeProductIds || [];

                                            // Show all products in activeProductIds, even if no stock entry exists
                                            return activeIds.map(pid => {
                                                const product = products.find(p => p.id === pid && !p.isTrashed);
                                                if (!product) return null;
                                                const ss = storeStocks.find(s => s.storeId === selectedStoreId && s.productId === pid);
                                                const currentStock = ss?.stock || 0;

                                                return (
                                                    <tr key={pid} className="hover:bg-slate-50/80 transition-colors">
                                                        <td className="px-6 py-4">
                                                            <div className="font-bold text-slate-900">{product.name}</div>
                                                            <div className="text-[10px] text-slate-400 font-mono mt-0.5">{product.amazonSku || "No SKU"}</div>
                                                        </td>
                                                        <td className="px-6 py-4">
                                                            <div className="text-xs font-bold text-slate-500">
                                                                {suppliers.find(s => s.id === product.supplierId)?.name || "未設定"}
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-right">
                                                            <span className="text-lg font-black text-slate-900">
                                                                {currentStock}
                                                            </span>
                                                        </td>
                                                        <td className="px-6 py-4 text-right font-bold text-slate-400 italic">
                                                            -
                                                        </td>
                                                        <td className="px-6 py-4 text-center">
                                                            <div className="flex items-center justify-center gap-2">
                                                                <span className="px-2 py-1 bg-slate-50 text-slate-500 text-[10px] font-black rounded-lg">店舗保管</span>
                                                                <button
                                                                    onClick={() => setAdjustmentTarget({ storeId: selectedStoreId, productId: pid, productName: product.name, currentStock })}
                                                                    className="p-1.5 text-slate-400 hover:text-[#1e3a8a] hover:bg-slate-100 rounded-lg transition-all"
                                                                    title="在庫調整"
                                                                >
                                                                    <Settings className="w-4 h-4" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                        <td className="px-6 py-4 text-center">
                                                            <button
                                                                onClick={() => setHistoryProductId(product.id)}
                                                                className="p-2 text-slate-400 hover:text-[#1e3a8a] hover:bg-slate-100 rounded-xl transition-all"
                                                                title="履歴を確認"
                                                            >
                                                                <History className="w-5 h-5" />
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            });
                                        })()
                                    )}
                                    {viewType === 'global' && filteredProducts.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-6 py-20 text-center text-slate-400 font-bold">
                                                条件に一致する商品がありません
                                            </td>
                                        </tr>
                                    )}
                                    {(viewType === 'store' || viewType === 'delivery') && !selectedStoreId && (
                                        <tr>
                                            <td colSpan={6} className="px-6 py-20 text-center text-slate-400 font-bold">
                                                店舗を選択してください
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                {/* Recent Activity Log */}
                <div className="space-y-6">
                    <div className="bg-white rounded-3xl border border-slate-200/60 shadow-sm overflow-hidden">
                        <div className="p-6 border-b border-slate-100 bg-slate-50/50">
                            <h2 className="font-black text-slate-900 flex items-center gap-2">
                                <History className="w-5 h-5 text-slate-400" />
                                最近の履歴
                            </h2>
                        </div>
                        <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
                            {recentMovements.length === 0 ? (
                                <div className="p-10 text-center text-slate-400 font-bold text-sm">
                                    履歴がありません
                                </div>
                            ) : (
                                recentMovements.map((move) => (
                                    <button
                                        key={move.id}
                                        type="button"
                                        onClick={() => setHistoryProductId(move.productId)}
                                        className="w-full text-left p-4 hover:bg-slate-50 transition-colors cursor-pointer"
                                    >
                                        <div className="flex items-start justify-between">
                                            <div className="space-y-1">
                                                <div className="text-xs font-bold text-slate-900 line-clamp-1">{move.productName}</div>
                                                <div className="flex items-center gap-2">
                                                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-black ${move.type === 'in' ? 'bg-blue-50 text-blue-600' :
                                                        move.type === 'out' ? 'bg-orange-50 text-orange-600' :
                                                            'bg-slate-100 text-slate-600'
                                                        }`}>
                                                        {getReasonLabel(move.reason)}
                                                    </span>
                                                    <span className="text-[10px] font-bold text-slate-400">{move.date}</span>
                                                </div>
                                            </div>
                                            <div className={`flex items-center font-black ${move.type === 'in' ? 'text-blue-600' :
                                                move.type === 'out' ? 'text-orange-600' :
                                                    'text-slate-900'
                                                }`}>
                                                {move.type === 'in' ? <ArrowUpRight className="w-4 h-4 mr-0.5" /> : <ArrowDownRight className="w-4 h-4 mr-0.5" />}
                                                {move.quantity}
                                            </div>
                                        </div>
                                    </button>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Adjustment Modal */}
            {adjustmentTarget && (
                <StoreStockAdjustmentModal
                    target={adjustmentTarget}
                    onClose={() => setAdjustmentTarget(null)}
                />
            )}
            {/* History Modal */}
            {historyProductId && (
                <ProductHistoryModal
                    productId={historyProductId}
                    onClose={() => setHistoryProductId(null)}
                />
            )}
        </div>
    );
}

function StoreStockAdjustmentModal({ target, onClose }: { target: { storeId: string; productId: string; productName: string; currentStock: number }; onClose: () => void }) {
    const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen: true, onClose });
    const { updateStoreStock } = useStore();
    const [qty, setQty] = useState<number>(0);
    const [inputType, setInputType] = useState<'diff' | 'absolute'>('diff');
    const [reason, setReason] = useState<StoreStockMovement['reason']>('manual');
    const [remarks, setRemarks] = useState("");
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSubmitting || (inputType === 'diff' && qty === 0)) return;
        setIsSubmitting(true);
        try {
            const finalReason = inputType === 'absolute' ? 'audit' : reason;
            await updateStoreStock(target.storeId, target.productId, qty, finalReason, undefined, japanDate(), inputType === 'absolute', remarks);
            onClose();
        } catch (error) {
            console.error(error);
            showNotification('店舗在庫の調整を保存できませんでした。', 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="店舗在庫の調整" className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
                <div className="p-6 bg-[#1e3a8a] text-white flex items-center justify-between">
                    <div>
                        <h3 className="text-xl font-black">在庫調整</h3>
                        <p className="text-blue-100/70 text-sm font-bold mt-0.5">{target.productName}</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-white/10 rounded-xl transition-colors">
                        <X className="w-6 h-6" />
                    </button>
                </div>
                <form onSubmit={handleSubmit} className="p-6 space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">現在庫</p>
                            <p className="text-2xl font-black text-slate-900 mt-1">{target.currentStock}</p>
                        </div>
                        <div className="p-4 bg-blue-50 rounded-2xl border border-blue-100">
                            <p className="text-[10px] font-black text-[#1e3a8a] uppercase tracking-widest">更新後</p>
                            <p className="text-2xl font-black text-[#1e3a8a] mt-1">
                                {inputType === 'absolute' ? qty : target.currentStock + qty}
                            </p>
                        </div>
                    </div>

                    <div className="flex p-1 bg-slate-100 rounded-xl">
                        <button
                            type="button"
                            onClick={() => { setInputType('diff'); setQty(0); }}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-black transition-all ${inputType === 'diff' ? 'bg-white text-[#1e3a8a] shadow-sm' : 'text-slate-500'}`}
                        >
                            増減入力
                        </button>
                        <button
                            type="button"
                            onClick={() => { setInputType('absolute'); setQty(target.currentStock); }}
                            className={`flex-1 py-1.5 rounded-lg text-xs font-black transition-all ${inputType === 'absolute' ? 'bg-white text-[#1e3a8a] shadow-sm' : 'text-slate-500'}`}
                        >
                            現在数を直接入力
                        </button>
                    </div>

                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-black text-slate-700 mb-2">
                                {inputType === 'diff' ? '増分/減分 (例: -1)' : '現在の正確な在庫数'}
                            </label>
                            <NumberInput
                                value={qty}
                                allowNegative={inputType === 'diff'}
                                min={inputType === 'absolute' ? 0 : undefined}
                                fallbackValue={0}
                                onChange={(val) => setQty(val ?? 0)}
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-lg font-black focus:ring-4 focus:ring-blue-500/10 focus:border-[#1e3a8a] outline-none transition-all"
                                placeholder={inputType === 'diff' ? "例: -1 (紛失), 2 (入庫)" : "現在の個数を入力"}
                            />
                        </div>

                        {inputType === 'diff' && (
                            <div>
                                <label className="block text-sm font-black text-slate-700 mb-2">理由</label>
                                <select
                                    value={reason}
                                    onChange={(e) => setReason(e.target.value as any)}
                                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-4 focus:ring-blue-500/10 focus:border-[#1e3a8a] outline-none transition-all appearance-none"
                                >
                                    <option value="manual">手動調整</option>
                                    <option value="loss">紛失・破損</option>
                                    <option value="return">返品</option>
                                    <option value="restock">補充</option>
                                </select>
                            </div>
                        )}

                        <div>
                            <label className="block text-sm font-black text-slate-700 mb-2">備考</label>
                            <textarea
                                value={remarks}
                                onChange={(e) => setRemarks(e.target.value)}
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium focus:ring-4 focus:ring-blue-500/10 focus:border-[#1e3a8a] outline-none transition-all h-24 resize-none"
                                placeholder="詳細な理由など"
                            />
                        </div>
                    </div>

                    <button
                        type="submit"
                        disabled={isSubmitting || (inputType === 'diff' && qty === 0)}
                        className="w-full py-4 bg-[#1e3a8a] text-white font-black rounded-2xl hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-xl shadow-blue-900/10"
                    >
                        {isSubmitting ? '処理中...' : (inputType === 'absolute' ? '在庫数を確定する' : '調整を実行する')}
                    </button>
                </form>
            </div>
        </div>
    );
}

function ProductHistoryModal({ productId, onClose }: { productId: string; onClose: () => void }) {
    const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen: true, onClose });
    const { products, stockMovements, stockConversions, compositeProductions, issuedDocuments, dailyReports, purchases, sales, inventoryAudits } = useStore();
    const product = products.find(p => p.id === productId);
    const currentStock = product?.stock || 0;

    const history = useMemo(() => {
        return buildProductStockHistory({
            productId,
            currentStock,
            stockMovements,
            stockConversions,
            compositeProductions,
        });
    }, [productId, currentStock, stockMovements, stockConversions, compositeProductions]);

    const getReasonLabel = (reason: string) => {
        switch (reason) {
            case 'sale': return '売上';
            case 'purchase': return '仕入';
            case 'audit': return '棚卸調整';
            case 'amazon_sync': return 'Amazon同期';
            case 'square_sync': return 'Square同期';
            case 'manual': return '手動調整';
            case 'return': return '返品';
            case 'waste': return '廃棄';
            case 'promotion': return '販促提供';
            case 'production': return '制作加工';
            case 'conversion': return '在庫変換';
            default: return reason;
        }
    };

    const getLinkUrl = (item: ProductStockHistoryItem) => {
        if (!item.referenceId) {
            if (item.source === 'conversion') return '/products/conversion';
            if (item.source === 'production') return '/products/composite-production';
            return null;
        }
        
        switch (item.reason) {
            case 'sale':
            case 'return':
            case 'manual':
            case 'purchase':
            case 'promotion':
            case 'audit': {
                const id = item.referenceId;
                if (issuedDocuments.some(record => record.id === id)) return recordHref('/documents', id);
                if (sales.some(record => record.id === id)) return recordHref('/sales', id);
                if (purchases.some(record => record.id === id)) return recordHref('/purchases', id);
                if (dailyReports.some(record => record.id === id)) return recordHref('/reports', id);
                if (inventoryAudits.some(record => record.id === id && !record.isTrashed)) return `/inventory/audits/${encodeURIComponent(id)}`;
                return null;
            }
            case 'conversion': return '/products/conversion';
            case 'production': return '/products/composite-production';
            default:
                if (item.source === 'conversion') return '/products/conversion';
                if (item.source === 'production') return '/products/composite-production';
                return null;
        }
    };

    if (!product) return null;

    return (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="在庫移動・変換履歴" className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in duration-200 flex flex-col max-h-[85vh]">
                <div className="p-6 bg-slate-900 text-white flex items-center justify-between gap-4 shrink-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <History className="w-5 h-5 text-slate-400 shrink-0" />
                            <h3 className="text-xl font-black">在庫移動・変換履歴</h3>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-0.5">
                            <p className="text-slate-400 text-sm font-bold truncate">{product.name} {product.variantName}</p>
                            <span className="text-xs font-black px-2 py-0.5 rounded-md bg-white/10 text-slate-200 tabular-nums shrink-0">
                                現在庫 {currentStock.toLocaleString()}
                            </span>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} aria-label="履歴モーダルを閉じる" className="p-2 hover:bg-white/10 rounded-xl transition-colors shrink-0">
                        <X className="w-6 h-6" aria-hidden="true" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6">
                    {history.length === 0 ? (
                        <div className="py-20 text-center text-slate-400 font-bold">
                            履歴がありません
                        </div>
                    ) : (
                        <div className="space-y-4">
                            {history.map((item, idx) => {
                                const peerProduct = item.details ? products.find(p => p.id === item.details?.peerId) : null;
                                return (
                                    <div key={`${item.id}-${idx}`} className="group relative pl-6 pb-2 border-l-2 border-slate-100 last:border-0 last:pb-0">
                                        <div className="absolute left-[-9px] top-0 w-4 h-4 rounded-full bg-white border-2 border-slate-200 group-hover:border-[#1e3a8a] transition-colors" />
                                        
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="space-y-1">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-black text-slate-400">{item.date}</span>
                                                    {(() => {
                                                        const url = getLinkUrl(item);
                                                        const label = getReasonLabel(item.reason);
                                                        const badgeCls = `px-1.5 py-0.5 rounded text-[10px] font-black transition-all ${
                                                            item.type === 'in' ? 'bg-blue-50 text-blue-600 border border-blue-100 hover:bg-blue-100' : 
                                                            item.type === 'out' ? 'bg-orange-50 text-orange-600 border border-orange-100 hover:bg-orange-100' : 
                                                            'bg-slate-100 text-slate-600 border border-slate-200 hover:bg-slate-200'
                                                        }`;

                                                        if (url) {
                                                            return (
                                                                <Link href={url} className={badgeCls} onClick={onClose}>
                                                                    {label} ↗
                                                                </Link>
                                                            );
                                                        }
                                                        return <span className={badgeCls}>{label}</span>;
                                                    })()}
                                                </div>
                                                
                                                <div className="text-sm font-bold text-slate-700">
                                                    {item.source === 'conversion' && item.details ? (
                                                        <div className="flex items-center gap-1.5">
                                                            {item.details.isTo ? (
                                                                <>
                                                                    <span>加工により減少</span>
                                                                    <ArrowRight className="w-3 h-3 text-slate-300" />
                                                                    <span className="text-blue-600 font-black">+{item.details.peerQty} {peerProduct?.name}</span>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <span>加工により生成</span>
                                                                    <span className="text-slate-300 mx-1">←</span>
                                                                    <span className="text-orange-600 font-black">-{item.details.peerQty} {peerProduct?.name}</span>
                                                                </>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        getReasonLabel(item.reason)
                                                    )}
                                                </div>

                                                {item.remarks && (
                                                    <p className="text-xs text-slate-500 bg-slate-50 p-2 rounded-lg mt-1 border border-slate-100">
                                                        {item.remarks}
                                                    </p>
                                                )}
                                            </div>

                                            <div className="text-right shrink-0">
                                                <div className={`text-lg font-black leading-tight flex items-center justify-end tabular-nums ${
                                                    item.delta > 0 ? 'text-blue-600' :
                                                    item.delta < 0 ? 'text-orange-600' :
                                                    'text-slate-900'
                                                }`}>
                                                    {item.delta > 0 ? `+${item.delta.toLocaleString()}` : item.delta.toLocaleString()}
                                                </div>
                                                <div className={`text-xs font-bold mt-0.5 tabular-nums ${
                                                    item.stockAfter < 0 ? 'text-red-600' : 'text-slate-500'
                                                }`}>
                                                    在庫 {item.stockAfter.toLocaleString()}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className="p-6 border-t border-slate-100 bg-slate-50 shrink-0">
                    <button
                        onClick={onClose}
                        className="w-full py-3 bg-white border border-slate-200 text-slate-700 font-black rounded-xl hover:bg-slate-100 transition-all shadow-sm"
                    >
                        閉じる
                    </button>
                </div>
            </div>
        </div>
    );
}
