"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import {
    LayoutDashboard,
    BarChart3,
    FileText,
    Archive,
    Store,
    Package,
    Tag,
    Users,
    AlertTriangle,
    ArrowRight,
    Plus,
    Sparkles,
    Search,
    BookOpen,
    ShoppingCart,
    ShoppingBag,
    History,
    RefreshCw,
    Clock,
    Database,
    CreditCard,
    Wallet
} from "lucide-react";
import { useMemo, useState, useEffect } from "react";
import { useStore, type Activity } from "@/lib/store";
import { CalendarView } from "@/components/CalendarView";
import { SeasonalAlarm } from "@/components/SeasonalAlarm";
import { ReportSummaryCard } from "@/components/ReportSummaryCard";
const ExecutiveSalesCockpit = dynamic(
    () => import("@/components/ExecutiveSalesCockpit").then((mod) => mod.ExecutiveSalesCockpit),
    {
        ssr: false,
        loading: () => (
            <div className="bg-white rounded-3xl border border-slate-200/70 p-8 text-center text-sm font-bold text-slate-400 animate-pulse">
                経営コックピットを読み込み中...
            </div>
        ),
    }
);
import { calculateDaysRemaining, getStockoutStatus, getProductStockBreakdown } from "@/lib/stockUtils";
import { apiFetch, checkIsDemoMode } from "@/lib/apiClient";

function ActivityTimeline() {
    const { activities, dailyReports, sales, purchases } = useStore();

    const allActivities = useMemo(() => {
        const items: any[] = [];

        const parseDate = (d: any) => {
            if (!d) return new Date();
            if (d instanceof Date) return d;
            if (typeof d === 'string') return new Date(d);
            if (d.toDate) return d.toDate();
            if (d.seconds) return new Date(d.seconds * 1000);
            return new Date();
        };

        // Add explicit activities
        activities.forEach((a: Activity) => {
            items.push({
                id: a.id,
                type: a.type,
                category: a.category,
                title: a.title,
                detail: a.detail,
                date: parseDate(a.createdAt)
            });
        });

        // Daily Reports as activities
        dailyReports.filter(r => !r.isTrashed).forEach(r => {
            items.push({
                id: r.id,
                type: 'create',
                category: 'report',
                title: `日報「${r.title || '無題'}」`,
                detail: `担当: ${r.worker}`,
                date: parseDate(r.createdAt || r.date)
            });
        });

        // Sales as activities
        sales.filter(s => s.type === 'daily' && !s.isTrashed).forEach(s => {
            items.push({
                id: s.id,
                type: 'create',
                category: 'sale',
                title: `売上実績入力`,
                detail: `${s.period} / ¥${s.totalAmount.toLocaleString()}`,
                date: parseDate(s.updatedAt || s.period)
            });
        });

        return items
            .filter(item => !isNaN(item.date.getTime()))
            .sort((a, b) => b.date.getTime() - a.date.getTime())
            .slice(0, 10);
    }, [activities, dailyReports, sales]);

    if (allActivities.length === 0) return null;

    const getIcon = (category: string) => {
        switch (category) {
            case 'sale': return <BarChart3 className="w-3.5 h-3.5" />;
            case 'report': return <FileText className="w-3.5 h-3.5" />;
            case 'product': return <Package className="w-3.5 h-3.5" />;
            case 'store': return <Store className="w-3.5 h-3.5" />;
            case 'purchase': return <ShoppingBag className="w-3.5 h-3.5" />;
            default: return <RefreshCw className="w-3.5 h-3.5" />;
        }
    };

    const getColors = (category: string) => {
        switch (category) {
            case 'sale': return 'bg-blue-50 text-blue-600 border-blue-100';
            case 'report': return 'bg-emerald-50 text-emerald-600 border-emerald-100';
            case 'product': return 'bg-indigo-50 text-indigo-600 border-indigo-100';
            case 'store': return 'bg-pink-50 text-pink-600 border-pink-100';
            default: return 'bg-slate-50 text-slate-600 border-slate-100';
        }
    };

    return (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <h3 className="font-bold text-slate-900 mb-6 flex items-center gap-2">
                <History className="w-4 h-4 text-slate-400" />
                最近のアクティビティ
            </h3>
            <div className="space-y-6 relative">
                {/* Vertical line connecting dots */}
                <div className="absolute left-[11px] top-2 bottom-2 w-px bg-slate-100" />

                {allActivities.map((item, idx) => (
                    <div key={item.id + idx} className="relative pl-8 group">
                        {/* Dot */}
                        <div className={`absolute left-0 top-1 w-6 h-6 rounded-full border-4 border-white shadow-sm flex items-center justify-center z-10 transition-transform group-hover:scale-110 ${getColors(item.category)}`}>
                            {getIcon(item.category)}
                        </div>

                        <div>
                            <div className="flex items-center justify-between gap-2">
                                <span className={`text-[10px] font-black uppercase tracking-tighter ${getColors(item.category).split(' ')[1]}`}>
                                    {item.category}
                                </span>
                                <span className="text-[9px] font-medium text-slate-400">
                                    {item.date.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })} {item.date.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                            </div>
                            <h4 className="text-xs font-bold text-slate-800 mt-0.5 group-hover:text-blue-600 transition-colors">
                                {item.title}
                            </h4>
                            {item.detail && (
                                <p className="text-[10px] text-slate-400 mt-1 font-medium leading-relaxed">
                                    {item.detail}
                                </p>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            <div className="mt-8 pt-6 border-t border-slate-50 text-center">
                <Link href="/analytics" className="text-[10px] font-black uppercase tracking-widest text-[#1e3a8a] hover:underline">
                    アクティビティ一覧 <ArrowRight className="inline w-3 h-3 ml-1" />
                </Link>
            </div>
        </div>
    );
}

export default function DashboardPage() {
    const { isLoaded, products, brands, retailStores, spotRecipients, sales, unifiedSales, dailyReports, purchases, storeStocks } = useStore();
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        // Amazon同期をバックグラウンドで実行（未認証・デモモード時はスキップ）
        if (checkIsDemoMode()) return;

        // セッションストレージで前回の同期実行時刻をチェック（同一セッション内での不要な重複実行・データ更新揺れを防止）
        try {
            const lastSync = sessionStorage.getItem("last_amazon_sync_time");
            const now = Date.now();
            if (lastSync && now - parseInt(lastSync, 10) < 1000 * 60 * 30) {
                // 30分以内の場合はスキップ
                return;
            }
            sessionStorage.setItem("last_amazon_sync_time", now.toString());
        } catch {
            // sessionStorageアクセス不可環境のフォールバック
        }

        apiFetch("/api/amazon/sync", { method: "POST" })
            .then(res => res.json())
            .then(data => {
                if (data.success && !data.skipped && data.newOrdersCount > 0) {
                    console.log(`[Amazon] ${data.newOrdersCount} 件の新規注文を取り込みました。`);
                }
            })
            .catch(() => {
                // 未認証や通信エラーはサイレント（ダッシュボードの補助処理のため）
            });
    }, []);

    const currentMonthStats = useMemo(() => {
        const now = new Date();
        const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
        const monthlySales = unifiedSales.filter(s => !s.isTrashed && s.period?.startsWith(monthPrefix));
        
        // 店舗ごとの売上集計
        const storeSalesMap = new Map<string, number>();
        monthlySales.forEach(s => {
            const current = storeSalesMap.get(s.storeId) || 0;
            storeSalesMap.set(s.storeId, current + s.totalAmount);
        });

        const storeSales = Array.from(storeSalesMap.entries()).map(([storeId, amount]) => {
            // retailStores または spotRecipients から名前を取得
            const store = retailStores.find(rs => rs.id === storeId);
            const spot = !store ? spotRecipients.find(sr => sr.id === storeId) : null;
            
            return {
                name: store?.name || spot?.name || "不明な店舗",
                amount
            };
        }).sort((a, b) => b.amount - a.amount);

        return {
            sales: monthlySales.reduce((sum, s) => sum + s.totalAmount, 0),
            storeSales,
            reports: dailyReports.filter(r => !r.isTrashed && r.date?.startsWith(monthPrefix)).length,
            purchases: purchases.filter(p => !p.isTrashed && (p.orderDate?.startsWith(monthPrefix) || p.arrivalDate?.startsWith(monthPrefix))).length,
            label: `${now.getMonth() + 1}月の実績`
        };
    }, [unifiedSales, dailyReports, purchases, retailStores, spotRecipients]);

    // Stats
    const totalProducts = products.filter(p => !p.isTrashed).length;
    const totalBrands = brands.filter(b => !b.isTrashed).length;
    const totalStores = retailStores.filter(s => !s.isTrashed).length;

    // Low Stock Items: 全社総在庫（本社在庫＋店頭在庫）と消化ペースから適正に判定
    const lowStockItems = useMemo(() => {
        return products
            .filter(p => !p.isTrashed)
            .map(p => {
                const stockBreakdown = getProductStockBreakdown(p, storeStocks, retailStores);
                const daysRemaining = calculateDaysRemaining(
                    p,
                    unifiedSales.filter(s => !s.isTrashed),
                    products,
                    stockBreakdown.totalStock
                );
                const threshold = p.alertThreshold ?? 5; // 商品マスター設定、未設定時は標準5個
                const isUrgent = stockBreakdown.totalStock <= 0 || (daysRemaining !== Infinity && daysRemaining <= 3);
                const isWarning = stockBreakdown.totalStock <= threshold || (daysRemaining !== Infinity && daysRemaining <= 14);
                const isMainEmptyWithStoreStock = stockBreakdown.mainStock <= 0 && stockBreakdown.storeStockTotal > 0;

                return {
                    ...p,
                    stockBreakdown,
                    daysRemaining,
                    threshold,
                    isUrgent,
                    isWarning,
                    isMainEmptyWithStoreStock,
                };
            })
            .filter(p => p.isWarning || p.isUrgent || p.isMainEmptyWithStoreStock)
            .sort((a, b) => {
                const aDays = a.daysRemaining === Infinity ? 999 : a.daysRemaining;
                const bDays = b.daysRemaining === Infinity ? 999 : b.daysRemaining;
                return aDays - bDays || a.stockBreakdown.totalStock - b.stockBreakdown.totalStock;
            })
            .slice(0, 5);
    }, [products, unifiedSales, storeStocks, retailStores]);

    // 初回ロード時かつキャッシュが全くない時のみ全画面ローディング（画面の不要なアンマウント・リセットを防止）
    const hasInitialData = products.length > 0 || sales.length > 0;
    if (!isLoaded && !hasInitialData) return <div className="p-8 text-slate-500 font-bold">読み込み中...</div>;

    const quickActions = [
        {
            name: "業務日報",
            desc: "店舗巡回・作業の記録",
            href: "/reports",
            icon: FileText,
            color: "bg-emerald-600",
            accent: "text-emerald-600",
            bg: "bg-emerald-50"
        },
        {
            name: "経費管理",
            desc: "支出・領収書の記録",
            href: "/expenses",
            icon: Wallet,
            color: "bg-amber-600",
            accent: "text-amber-600",
            bg: "bg-amber-50"
        },
        {
            name: "売上入力",
            desc: "本日の売上実績を登録",
            href: "/sales",
            icon: BarChart3,
            color: "bg-blue-600",
            accent: "text-blue-600",
            bg: "bg-blue-50"
        },
        {
            name: "帳票作成",
            desc: "納品書・請求書の発行",
            href: "/documents",
            icon: Archive,
            color: "bg-indigo-600",
            accent: "text-indigo-600",
            bg: "bg-indigo-50"
        },
    ];

    return (
        <div className="p-5 sm:p-10 max-w-7xl mx-auto space-y-10 animate-in fade-in slide-in-from-bottom-2 duration-500">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2 mb-1">
                        <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center text-[#1e3a8a]">
                            <LayoutDashboard className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600/60">概要</span>
                    </div>
                    <h1 className="text-3xl font-black text-slate-900 tracking-tight">
                        ダッシュボード
                    </h1>
                    <p className="text-slate-500 mt-1.5 text-sm font-medium">ウトマチ百貨店の業務状況をリアルタイムで把握します。</p>
                </div>
                {mounted && (
                    <div className="text-[10px] font-bold text-slate-400 bg-white px-3 py-1.5 rounded-full border border-slate-100 shadow-sm self-start">
                        最終更新: {new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}
                    </div>
                )}
            </div>

            {/* Seasonal Preparation Alarms */}
            <SeasonalAlarm />

            {/* AI Business Insights & Reflections */}
            <ReportSummaryCard />

            {/* Mobile Priority Actions (Visible only on mobile) */}
            <div className="grid grid-cols-2 gap-4 md:hidden">
                <Link
                    href="/reports"
                    className="flex flex-col items-center justify-center gap-3 p-6 bg-emerald-600 text-white rounded-[2rem] shadow-lg shadow-emerald-900/20 active:scale-95 transition-transform"
                >
                    <div className="p-3 bg-white/20 rounded-2xl">
                        <FileText className="w-8 h-8" />
                    </div>
                    <span className="font-black text-sm tracking-tight text-center">日報を書く</span>
                </Link>
                <Link
                    href="/expenses"
                    className="flex flex-col items-center justify-center gap-3 p-6 bg-amber-600 text-white rounded-[2rem] shadow-lg shadow-amber-900/20 active:scale-95 transition-transform"
                >
                    <div className="p-3 bg-white/20 rounded-2xl">
                        <Wallet className="w-8 h-8" />
                    </div>
                    <span className="font-black text-sm tracking-tight text-center">経費を記録</span>
                </Link>
            </div>

            {/* Quick Actions Section */}
            <section>
                <div className="flex items-center gap-2 mb-6 text-slate-400">
                    <Plus className="w-3.5 h-3.5" />
                    <h2 className="text-[10px] font-black uppercase tracking-[0.2em]">クイックアクセス</h2>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                    {quickActions.map((action, idx) => (
                        <Link
                            key={action.name}
                            href={action.href}
                            style={{ animationDelay: `${idx * 50}ms` }}
                            className="group bg-white p-6 rounded-3xl border border-slate-200/60 shadow-sm hover:shadow-xl hover:shadow-blue-900/5 hover:-translate-y-1 transition-all duration-300 flex flex-col items-start gap-4 animate-in fade-in slide-in-from-bottom-4"
                        >
                            <div className={`p-4 rounded-2xl ${action.bg} ${action.accent} group-hover:scale-110 transition-transform duration-300`}>
                                <action.icon className="w-6 h-6" />
                            </div>
                            <div>
                                <h3 className="font-black text-slate-900 text-base sm:text-lg">{action.name}</h3>
                                <p className="text-slate-400 text-[11px] leading-relaxed mt-1 font-medium">{action.desc}</p>
                            </div>
                            <div className="mt-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-300 group-hover:text-[#1e3a8a] transition-colors">
                                表示する <ArrowRight className="w-3.5 h-3.5" />
                            </div>
                        </Link>
                    ))}
                </div>
            </section>

            {/* Monthly Summary Section */}
            <section className="bg-[#1e3a8a] rounded-[2.5rem] p-8 sm:p-10 text-white shadow-2xl relative overflow-hidden group">
                {/* Decorative background elements */}
                <div className="absolute top-0 right-0 w-96 h-96 bg-white/5 rounded-full -mr-32 -mt-32 blur-3xl group-hover:bg-white/10 transition-colors duration-700" />
                <div className="absolute bottom-0 left-0 w-64 h-64 bg-blue-400/10 rounded-full -ml-32 -mb-32 blur-3xl" />

                <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-10">
                    <div className="space-y-2">
                        <div className="flex items-center gap-2 text-blue-200/60 font-black text-[10px] uppercase tracking-[0.3em]">
                            <Sparkles className="w-4 h-4" />
                            {currentMonthStats.label}
                        </div>
                        <h3 className="text-3xl sm:text-4xl font-black tracking-tight leading-none italic">今月の実績</h3>
                        <p className="text-blue-100/70 text-sm font-medium mt-2">今月の主要指標をサマリー形式で表示しています</p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 flex-1 max-w-4xl w-full">
                        <div className="bg-white/5 backdrop-blur-xl rounded-[2rem] p-6 border border-white/10 hover:bg-white/10 transition-all flex flex-col justify-between min-h-[140px]">
                            <div>
                                <div className="flex items-center gap-2 text-blue-200 text-[10px] font-black uppercase tracking-widest mb-3">
                                    <BarChart3 className="w-4 h-4 opacity-50" /> 売上合計
                                </div>
                                <div className="text-3xl font-black tracking-tighter">¥{currentMonthStats.sales.toLocaleString()}</div>
                            </div>
                            
                            {/* 店舗別売上の内訳 */}
                            {currentMonthStats.storeSales.length > 0 && (
                                <div className="mt-4 pt-3 border-t border-white/10 space-y-1.5 overflow-hidden">
                                    {currentMonthStats.storeSales.slice(0, 3).map((ss, i) => (
                                        <div key={i} className="flex justify-between items-center text-[10px] font-bold">
                                            <span className="text-blue-100/60 truncate mr-2">{ss.name}</span>
                                            <span className="text-white whitespace-nowrap">¥{ss.amount.toLocaleString()}</span>
                                        </div>
                                    ))}
                                    {currentMonthStats.storeSales.length > 3 && (
                                        <div className="text-[9px] text-blue-200/40 font-black text-right pt-0.5">
                                            他 {currentMonthStats.storeSales.length - 3} 店舗
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        <div className="bg-white/5 backdrop-blur-xl rounded-[2rem] p-6 border border-white/10 hover:bg-white/10 transition-colors">
                            <div className="flex items-center gap-2 text-emerald-200 text-[10px] font-black uppercase tracking-widest mb-3">
                                <FileText className="w-4 h-4 opacity-50" /> 日報提出
                            </div>
                            <div className="text-3xl font-black tracking-tighter">{currentMonthStats.reports}<span className="text-sm ml-1 font-bold opacity-50">件</span></div>
                        </div>
                        <div className="bg-white/5 backdrop-blur-xl rounded-[2rem] p-6 border border-white/10 hover:bg-white/10 transition-colors">
                            <div className="flex items-center gap-2 text-amber-200 text-[10px] font-black uppercase tracking-widest mb-3">
                                <ShoppingBag className="w-4 h-4 opacity-50" /> 仕入件数
                            </div>
                            <div className="text-3xl font-black tracking-tighter">{currentMonthStats.purchases}<span className="text-sm ml-1 font-bold opacity-50">件</span></div>
                        </div>
                    </div>

                    <Link href="/analytics" className="px-8 py-4 bg-white text-[#1e3a8a] rounded-2xl font-black text-xs uppercase tracking-widest hover:scale-105 active:scale-95 transition-all shadow-xl shadow-blue-900/20 self-start xl:self-center">
                        分析レポートを表示
                    </Link>
                </div>
            </section>

            {/* 定例会向け 売上状況エグゼクティブ・コックピット */}
            <ExecutiveSalesCockpit />

            {/* Calendar Section (Full Width) */}
            <section className="animate-in fade-in slide-in-from-bottom-4 duration-700">
                <CalendarView />
            </section>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Information Column 1: Alerts & Activity */}
                <div className="lg:col-span-2 space-y-8">
                    <section className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden">
                        <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                            <div>
                                <h2 className="font-bold text-slate-900 flex items-center gap-2">
                                    <AlertTriangle className="w-5 h-5 text-amber-500" />
                                    在庫アラート
                                </h2>
                                <p className="text-[11px] text-slate-400 font-medium mt-0.5">全社総在庫（本社倉庫 ＋ 店頭配架）基準</p>
                            </div>
                            <Link href="/products" className="text-xs font-bold text-[#1e3a8a] py-2 px-4 bg-blue-50 rounded-xl hover:bg-blue-100 transition-colors">
                                商品一覧へ
                            </Link>
                        </div>
                        <div className="divide-y divide-slate-100">
                            {lowStockItems.length > 0 ? (
                                lowStockItems.map((product) => (
                                    <div key={product.id} className="p-5 flex items-center justify-between hover:bg-slate-50/50 transition-colors">
                                        <div className="flex items-center gap-4">
                                            <div className="w-12 h-12 rounded-xl bg-slate-100 overflow-hidden border border-slate-200 flex items-center justify-center">
                                                {product.imageUrl ? (
                                                    <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" />
                                                ) : (
                                                    <Package className="w-5 h-5 text-slate-300" />
                                                )}
                                            </div>
                                            <div>
                                                <div className="font-bold text-slate-800 text-sm">{product.name}</div>
                                                <div className="flex flex-wrap items-center gap-2 mt-1">
                                                    <span className="text-[10px] text-slate-500 font-medium">{product.variantName || "通常版"}</span>
                                                    {product.daysRemaining !== undefined && (
                                                        <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-tighter ${getStockoutStatus(product.daysRemaining, product.isMainEmptyWithStoreStock).bg} ${getStockoutStatus(product.daysRemaining, product.isMainEmptyWithStoreStock).color}`}>
                                                            {getStockoutStatus(product.daysRemaining, product.isMainEmptyWithStoreStock).label}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="text-[10px] text-slate-400 font-medium mt-1">
                                                    本社倉庫: <span className="font-bold text-slate-700">{product.stockBreakdown.mainStock}個</span>
                                                    <span className="mx-1.5 text-slate-300">/</span>
                                                    店頭配架計: <span className="font-bold text-slate-700">{product.stockBreakdown.storeStockTotal}個</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <div className={`text-base font-black ${product.stockBreakdown.totalStock <= 0 ? "text-red-600" : product.isMainEmptyWithStoreStock ? "text-amber-600" : "text-slate-800"}`}>
                                                {product.stockBreakdown.totalStock}個
                                            </div>
                                            <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                                                全社総在庫
                                            </div>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="p-16 text-center text-slate-400">
                                    <div className="mb-4 flex justify-center">
                                        <div className="w-12 h-12 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-400">
                                            <Sparkles className="w-6 h-6" />
                                        </div>
                                    </div>
                                    <p className="text-sm font-medium">在庫不足の商品は現在ありません。</p>
                                </div>
                            )}
                        </div>
                    </section>

                    {/* System Status Table/Grid */}
                    <section>
                        <div className="flex items-center gap-2 mb-6 text-slate-400">
                            <Database className="w-3.5 h-3.5" />
                            <h2 className="text-[10px] font-black uppercase tracking-[0.2em]">システムリソース</h2>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                            <div className="bg-white p-8 rounded-[2rem] border border-slate-200/60 shadow-sm group hover:border-blue-200 transition-colors">
                                <div className="text-slate-400 text-[10px] font-black uppercase tracking-widest flex items-center gap-2 mb-4 group-hover:text-blue-500 transition-colors">
                                    <Package className="w-4 h-4 opacity-50" />
                                    商品数
                                </div>
                                <div className="text-4xl font-black text-slate-900 tracking-tighter">{totalProducts}</div>
                            </div>
                            <div className="bg-white p-8 rounded-[2rem] border border-slate-200/60 shadow-sm group hover:border-emerald-200 transition-colors">
                                <div className="text-slate-400 text-[10px] font-black uppercase tracking-widest flex items-center gap-2 mb-4 group-hover:text-emerald-500 transition-colors">
                                    <Tag className="w-4 h-4 opacity-50" />
                                    ブランド数
                                </div>
                                <div className="text-4xl font-black text-slate-900 tracking-tighter">{totalBrands}</div>
                            </div>
                            <div className="bg-white p-8 rounded-[2rem] border border-slate-200/60 shadow-sm group hover:border-amber-200 transition-colors">
                                <div className="text-slate-400 text-[10px] font-black uppercase tracking-widest flex items-center gap-2 mb-4 group-hover:text-amber-500 transition-colors">
                                    <Store className="w-4 h-4 opacity-50" />
                                    店舗数
                                </div>
                                <div className="text-4xl font-black text-slate-900 tracking-tighter">{totalStores}</div>
                            </div>
                        </div>
                    </section>
                </div>

                {/* Information Column 2: Side Actions & History */}
                <div className="space-y-8">
                    <div className="bg-white rounded-[2rem] border border-slate-200 p-8 shadow-sm overflow-hidden">
                        <h3 className="font-bold text-slate-900 mb-6 flex items-center gap-2">
                            <Plus className="w-4 h-4 text-blue-600" />
                            新規クイック登録
                        </h3>
                        <div className="space-y-3">
                            <Link href="/brands" className="flex items-center justify-between p-4 rounded-2xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50 transition-all text-sm group">
                                <span className="text-slate-600 font-bold">ブランドを登録する</span>
                                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-colors" />
                            </Link>
                            <Link href="/retail-stores" className="flex items-center justify-between p-4 rounded-2xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50 transition-all text-sm group">
                                <span className="text-slate-600 font-bold">店舗を登録する</span>
                                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-colors" />
                            </Link>
                            <Link href="/suppliers" className="flex items-center justify-between p-4 rounded-2xl border border-slate-100 hover:border-blue-200 hover:bg-blue-50 transition-all text-sm group">
                                <span className="text-slate-600 font-bold">仕入先を登録する</span>
                                <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-colors" />
                            </Link>
                        </div>
                    </div>

                    <ActivityTimeline />

                    <div className="bg-[#1e3a8a] rounded-[2rem] p-8 text-white shadow-xl overflow-hidden relative group">
                        <div className="relative z-10">
                            <h3 className="font-black text-xl mb-3 tracking-tight">事業分析レポート</h3>
                            <p className="text-blue-100/70 text-xs mb-6 leading-relaxed font-medium">
                                直近の業務日報や売上傾向を確認して、<br />最適な販売戦略を立てましょう。
                            </p>
                            <Link href="/analytics" className="inline-flex items-center gap-2 bg-white text-[#1e3a8a] px-5 py-3 rounded-xl text-xs font-black uppercase tracking-widest hover:scale-105 transition-transform shadow-lg">
                                事業分析を表示 <ArrowRight className="w-4 h-4" />
                            </Link>
                        </div>
                        <Sparkles className="absolute -bottom-6 -right-6 w-32 h-32 text-white/10 group-hover:scale-125 transition-transform duration-700" />
                    </div>
                </div>
            </div>

            {/* Guideline Banner */}
            <div className="bg-[#1e3a8a] rounded-3xl p-6 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-white opacity-[0.05] rounded-full -mr-16 -mt-16" />
                <div className="flex items-center gap-4 relative z-10">
                    <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center shrink-0">
                        <BookOpen className="w-6 h-6" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold">さらに有効活用するために</h3>
                        <p className="text-sm text-blue-100 italic">操作マニュアル・ブランディング・経営分析のコツを確認しましょう。</p>
                    </div>
                </div>
                <Link
                    href="/guidelines"
                    className="px-6 py-2.5 bg-white text-blue-900 rounded-xl font-black text-sm hover:scale-105 transition-transform shrink-0 relative z-10 shadow-lg"
                >
                    業務フロー・マニュアルをみる
                </Link>
            </div>
        </div>
    );
}
