"use client";

import { japanDate } from "@/lib/businessDate";
import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Plus, Edit2, Trash2, Search, ShoppingBag, CheckCircle, Clock, ChevronLeft, Sparkles, RotateCcw, FileText } from "lucide-react";
import { useStore, Purchase } from "@/lib/store";
import { PurchaseModal } from "@/components/PurchaseModal";
import { FaxOrderModal } from "@/components/FaxOrderModal";
import { calculateDaysRemaining } from "@/lib/stockUtils";
import { showNotification } from "@/lib/notifications";
import { Tooltip } from "@/components/ui/Tooltip";
import { PURCHASE_STATUS_ORDER } from "@/lib/inventoryConsistency";
import { matchesPurchaseDate } from "@/lib/navigation";
import { confirmDialog } from "@/lib/confirmDialog";

function PurchasesPageContent() {
    const { isLoaded, purchases, products, suppliers, sales, addPurchase, updatePurchase, deletePurchase, restorePurchase, permanentlyDeletePurchase } = useStore();
    const searchParams = useSearchParams();
    const highlightId = searchParams.get("id");
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<"all" | "ordered" | "received" | "paid">("all");
    const [isModalOpen, setIsModalOpen] = useState(false);

    useEffect(() => {
        if (highlightId && isLoaded) {
            setTimeout(() => {
                const el = document.getElementById(`purchase-${highlightId}`);
                if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 100);
        }
    }, [highlightId, isLoaded]);

    const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [showPurchaseTrash, setShowTrash] = useState(false);
    const linkedPurchase = highlightId ? purchases.find(p => p.id === highlightId) : undefined;
    const showTrash = highlightId ? Boolean(linkedPurchase?.isTrashed) : showPurchaseTrash;
    const [isFaxModalOpen, setIsFaxModalOpen] = useState(false);
    const [faxTargetPurchase, setFaxTargetPurchase] = useState<Purchase | null>(null);
    const [updatingPurchaseId, setUpdatingPurchaseId] = useState<string | null>(null);

    const handleOpenFaxModal = (purchase: Purchase | null = null) => {
        setFaxTargetPurchase(purchase);
        setIsFaxModalOpen(true);
    };

    const handleAutoGenerate = async () => {
        if (!await confirmDialog("在庫不足の商品に対して、自動的に発注データを作成しますか？", { confirmLabel: "作成する" })) return;

        setIsGenerating(true);

        try {
            // Group needed products by supplierId
            const supplierOrders: { [supplierId: string]: { productId: string, quantity: number, receivedQuantity: number, unitCost: number, totalCost: number }[] } = {};
            let skippedUnassignedCount = 0;

            for (const product of products.filter(p => !p.isTrashed)) {
                const days = calculateDaysRemaining(product, sales, products);
                const isUnderThreshold = product.stock <= (product.alertThreshold ?? 20);
                const isRunningOutSoon = days !== Infinity && days <= 7;

                if (isUnderThreshold || isRunningOutSoon) {
                    // Check if there's already an active PO (ordered_pending/ordered) for THIS product
                    const hasActivePO = purchases.filter(p => !p.isTrashed).some(p => p.status !== 'received' && p.status !== 'paid' && (p.items || []).some(i => i.productId === product.id));
                    if (hasActivePO) continue;

                    const supplier = suppliers.find(item => !item.isTrashed && item.id === product.supplierId);
                    if (!supplier) {
                        skippedUnassignedCount++;
                        continue;
                    }

                    const threshold = product.alertThreshold ?? 20;
                    const quantity = Math.max(threshold * 2, 10); // Simple restock rule

                    if (!supplierOrders[product.supplierId]) {
                        supplierOrders[product.supplierId] = [];
                    }
                    // 商品マスターの仕入原価を唯一の参照元にする
                    const costPrice = product.costPrice || 0;

                    supplierOrders[product.supplierId].push({
                        productId: product.id,
                        quantity,
                        receivedQuantity: 0,
                        unitCost: costPrice,
                        totalCost: costPrice * quantity
                    });
                }
            }

            const supplierIds = Object.keys(supplierOrders);
            if (supplierIds.length > 0) {
                for (const supplierId of supplierIds) {
                    const items = supplierOrders[supplierId];
                    const totalAmount = items.reduce((sum, item) => sum + item.totalCost, 0);

                    await addPurchase({
                        type: 'A',
                        status: 'ordered_pending',
                        supplierId,
                        items,
                        totalAmount,
                        orderDate: japanDate(),
                        expectedArrivalDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0], // Default 7 days
                    });
                }
                const skippedMessage = skippedUnassignedCount > 0
                    ? `（仕入先未設定・無効の商品 ${skippedUnassignedCount}件は除外）`
                    : "";
                showNotification(`${supplierIds.length}件の仕入先に対する発注オーダーを自動作成しました。${skippedMessage}`);
            } else if (skippedUnassignedCount > 0) {
                showNotification(`仕入先未設定・無効の商品 ${skippedUnassignedCount}件を除外しました。商品管理で仕入先を設定してください。`, "error");
            } else {
                showNotification("現在、補充が必要な商品はありません。");
            }
        } catch (err) {
            console.error(err);
            showNotification("エラーが発生しました。");
        } finally {
            setIsGenerating(false);
        }
    };

    const event = searchParams.get("event");
    const eventLabel = event === "received" ? "入荷" : event === "paid" ? "支払" : event === "ordered" ? "発注" : "記録";
    const filterDate = searchParams.get("date");

    if (!isLoaded) return <div className="p-8">読み込み中...</div>;

    const filteredPurchases = highlightId ? (linkedPurchase ? [linkedPurchase] : []) : purchases
        .filter(p => !!p.isTrashed === showTrash)
        .filter((purchase) => {
            // Search filter
            const supplier = suppliers.find(s => s.id === purchase.supplierId);
            const itemsMatches = (purchase.items || []).some(item => {
                const product = products.find(p => p.id === item.productId);
                return product?.name.toLowerCase().includes(searchQuery.toLowerCase());
            });
            const matchesSearch = itemsMatches || (supplier?.name || "").toLowerCase().includes(searchQuery.toLowerCase());

            // Date filter
            const matchesDate = matchesPurchaseDate(purchase, filterDate, event);

            // Status filter
            const matchesStatus = statusFilter === "all"
                ? true
                : statusFilter === "ordered"
                    ? ["ordered_pending", "ordered", "waiting", "partially_received"].includes(purchase.status)
                    : statusFilter === "received"
                        ? purchase.status === "received"
                        : purchase.status === "paid";

            return matchesSearch && matchesDate && matchesStatus;
        }).sort((a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime());

    const handleEdit = (purchase: Purchase) => {
        setEditingPurchase(purchase);
        setIsModalOpen(true);
    };

    const handleCreate = () => {
        setEditingPurchase(null);
        setIsModalOpen(true);
    };

    const handleToggleStatus = async (purchase: Purchase) => {
        if (updatingPurchaseId === purchase.id) return;
        const currentIndex = PURCHASE_STATUS_ORDER.indexOf(purchase.status);

        let nextStatus: Purchase['status'];
        if (currentIndex < PURCHASE_STATUS_ORDER.length - 1) {
            nextStatus = PURCHASE_STATUS_ORDER[currentIndex + 1];
        } else {
            if (!await confirmDialog("支払済の発注記録を発注済に戻しますか？入荷日・支払日もリセットされます。", { confirmLabel: "発注済に戻す", tone: "danger" })) {
                return;
            }
            // Loop back to the beginning
            nextStatus = PURCHASE_STATUS_ORDER[0];
        }

        const update: Partial<Purchase> = { status: nextStatus };

        // Auto-initialize receivedQuantity if switching to received/paid/partially_received without data
        if (nextStatus === 'received') {
            update.items = (purchase.items || []).map(item => ({
                ...item,
                receivedQuantity: item.quantity
            }));
        } else if (nextStatus === 'partially_received' && (!purchase.items || purchase.items.every(i => !i.receivedQuantity))) {
             // Just let the user edit it in the modal or keep current
        }

        // Auto-set dates (or reset them if looping back)
        if (nextStatus === 'received' || nextStatus === 'partially_received') {
            update.receivedDate = japanDate();
            update.arrivalDate = update.receivedDate;
        } else if (nextStatus === 'paid') {
            update.paymentDate = japanDate();
        } else if (nextStatus === 'ordered_pending') {
            // Reset dates and received quantities when looping back
            update.receivedDate = "";
            update.arrivalDate = "";
            update.paymentDate = "";
            update.items = (purchase.items || []).map(item => ({
                ...item,
                receivedQuantity: 0
            }));
        }

        setUpdatingPurchaseId(purchase.id);
        try {
            await updatePurchase(purchase.id, update);
        } catch (err) {
            console.error("Failed to toggle purchase status:", err);
            showNotification("ステータスの更新に失敗しました。", "error");
        } finally {
            setUpdatingPurchaseId(null);
        }
    };

    const handleQuickArrivalCheck = async (purchase: Purchase, checked: boolean) => {
        if (updatingPurchaseId === purchase.id) return;
        const today = japanDate();
        if (checked) {
            setUpdatingPurchaseId(purchase.id);
            try {
                await updatePurchase(purchase.id, {
                    status: 'received',
                    receivedDate: purchase.receivedDate || today,
                    arrivalDate: purchase.arrivalDate || today,
                    items: (purchase.items || []).map(item => ({
                        ...item,
                        receivedQuantity: item.quantity,
                    })),
                });
                showNotification("入荷済みに更新し、在庫数へ反映しました。");
            } catch (err) {
                console.error("Failed to check arrival:", err);
                showNotification("入荷反映に失敗しました。", "error");
            } finally {
                setUpdatingPurchaseId(null);
            }
        } else {
            if (!await confirmDialog("入荷済みのチェックを外して「発注済」に戻しますか？反映された在庫数も差し戻されます。", { confirmLabel: "発注済に戻す", tone: "danger" })) {
                return;
            }
            setUpdatingPurchaseId(purchase.id);
            try {
                await updatePurchase(purchase.id, {
                    status: 'ordered',
                    receivedDate: "",
                    arrivalDate: "",
                    paymentDate: "",
                    items: (purchase.items || []).map(item => ({
                        ...item,
                        receivedQuantity: 0,
                    })),
                });
                showNotification("入荷済みを解除し、在庫数を差し戻しました。");
            } catch (err) {
                console.error("Failed to uncheck arrival:", err);
                showNotification("入荷解除に失敗しました。", "error");
            } finally {
                setUpdatingPurchaseId(null);
            }
        }
    };

    const handleDelete = async (id: string) => {
        if (await confirmDialog("この発注記録をゴミ箱に移動してもよろしいですか？", { confirmLabel: "ゴミ箱に移動", tone: "danger" })) {
            deletePurchase(id);
            showNotification("ゴミ箱に移動しました。");
        }
    };

    const handleRestore = (id: string) => {
        restorePurchase(id);
        showNotification("発注記録を復元しました。");
    };

    const handlePermanentDelete = async (id: string) => {
        if (await confirmDialog("この発注記録を完全に削除しますか？この操作は取り消せません。", { confirmLabel: "完全に削除", tone: "danger" })) {
            permanentlyDeletePurchase(id);
            showNotification("完全に削除しました。");
        }
    };

    const getStatusBadge = (status: Purchase['status']) => {
        switch (status) {
            case 'ordered_pending':
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                        <Clock className="w-3 h-3" /> 未（予定）
                    </span>
                );
            case 'ordered':
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-700 border border-blue-200">
                        <ShoppingBag className="w-3 h-3" /> 発注済
                    </span>
                );
            case 'waiting':
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-600 border border-amber-200">
                        <Clock className="w-3 h-3" /> 仕入待ち
                    </span>
                );
            case 'partially_received':
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-700 border border-amber-300">
                        <RotateCcw className="w-3 h-3" /> 部分入荷
                    </span>
                );
            case 'received':
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200">
                        <CheckCircle className="w-3 h-3" /> 仕入済み
                    </span>
                );
            case 'paid':
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-700 border border-indigo-200">
                        <CheckCircle className="w-3 h-3" /> 支払済
                    </span>
                );
            default:
                return (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
                        {status}
                    </span>
                );
        }
    };

    return (
        <>
        <div className={`p-4 sm:p-8 max-w-7xl mx-auto ${isFaxModalOpen ? "print:hidden" : ""}`}>
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 sm:mb-8 gap-4">
                <div className="flex items-center gap-3">
                    <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
                        <ShoppingBag className="w-6 h-6" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2 mb-1">
                            {(filterDate || highlightId) && (
                                <Link href="/purchases" aria-label="仕入一覧に戻る" className="p-1 hover:bg-emerald-50 rounded-lg text-emerald-400 hover:text-emerald-600 transition-colors">
                                    <ChevronLeft className="w-4 h-4" />
                                </Link>
                            )}
                            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                                {filterDate ? `${filterDate.replace(/-/g, "/")} の${eventLabel}` : "仕入管理"}
                            </h1>
                        </div>
                        <p className="text-slate-500 text-sm">仕入先への発注から入荷、直接入荷の管理を一元化します。</p>
                    </div>
                </div>
                <div className="flex flex-wrap gap-3">
                    <button
                        onClick={() => setShowTrash(!showTrash)}
                        disabled={Boolean(highlightId)}
                        className={`flex items-center gap-2 px-4 py-2.5 font-bold rounded-xl shadow-sm active:scale-95 transition-all text-sm border ${showTrash ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-white text-slate-400 border-slate-200 hover:border-slate-300'}`}
                    >
                        <Trash2 className="w-4 h-4" />
                        {showTrash ? "戻る" : "ゴミ箱"}
                    </button>
                    <button
                        onClick={() => handleOpenFaxModal(null)}
                        className="flex items-center gap-2 bg-white text-slate-700 px-4 py-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors shadow-sm font-bold text-sm"
                    >
                        <FileText className="w-4 h-4 text-emerald-600" />
                        FAX注文票
                    </button>
                    <Tooltip content="在庫数と過去の販売ペースから、今後一週間で不足しそうな商品を自動計算して発注オーダー(パターンA)を作成します。" position="bottom">
                        <button
                            onClick={handleAutoGenerate}
                            disabled={isGenerating}
                            className="hidden sm:flex items-center gap-2 bg-white text-emerald-700 px-4 py-2.5 rounded-lg border border-emerald-200 hover:bg-emerald-50 transition-colors shadow-sm font-bold text-sm disabled:opacity-50"
                        >
                            <Sparkles className={`w-4 h-4 ${isGenerating ? 'animate-pulse' : ''}`} />
                            {isGenerating ? "生成中..." : "欠品予測から自動生成"}
                        </button>
                    </Tooltip>
                    <button
                        onClick={handleCreate}
                        className="flex items-center gap-2 bg-emerald-600 text-white px-4 py-2.5 rounded-lg hover:bg-emerald-700 transition-colors shadow-sm font-medium"
                    >
                        <Plus className="w-5 h-5" />
                        新規仕入登録
                    </button>
                </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-5 border-b border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="relative flex-1 max-w-md">
                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5" />
                        <input
                            type="text"
                            placeholder="商品名や仕入先で検索..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all text-sm bg-white"
                        />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 bg-slate-200/60 p-1 rounded-xl">
                        {([
                            { id: "all", label: "すべて" },
                            { id: "ordered", label: "発注予定・発注済" },
                            { id: "received", label: "入荷済（未払）" },
                            { id: "paid", label: "支払済" },
                        ] as const).map(tab => (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => setStatusFilter(tab.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                                    statusFilter === tab.id
                                        ? "bg-white text-emerald-700 shadow-xs"
                                        : "text-slate-600 hover:text-slate-900"
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                        <thead>
                            <tr className="border-b border-slate-200 text-slate-500 text-sm bg-white">
                                <th className="p-5 font-semibold">種別</th>
                                <th className="p-5 font-semibold">仕入先</th>
                                <th className="p-5 font-semibold">発注内容</th>
                                <th className="p-5 font-semibold text-center">入荷数 (残)</th>
                                <th className="p-5 font-semibold text-right">発注合計金額</th>
                                <th className="p-5 font-semibold">日付</th>
                                <th className="p-5 font-semibold text-center">ステータス</th>
                                <th className="p-5 font-semibold text-right">操作</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredPurchases.map((purchase) => {
                                const supplier = suppliers.find(s => s.id === purchase.supplierId);
                                const items = purchase.items || [];

                                return (
                                    <tr 
                                        key={purchase.id} 
                                        id={`purchase-${purchase.id}`}
                                        className={`border-b transition-all duration-500 group ${
                                            highlightId === purchase.id 
                                                ? "bg-blue-50 border-blue-200 ring-2 ring-blue-500/20" 
                                                : "border-slate-100 hover:bg-slate-50/80"
                                        }`}
                                    >
                                        <td className="p-5">
                                            <div className="flex flex-col items-start gap-1">
                                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${purchase.type === 'A' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-purple-50 text-purple-600 border border-purple-100'}`}>
                                                    パターン{purchase.type}
                                                </span>
                                                {purchase.orderMethod === 'fax' && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        <FileText className="w-2.5 h-2.5" />
                                                        FAX注文
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-5 text-slate-900 font-bold">{supplier?.name || "不明"}</td>
                                        <td className="p-5 text-sm text-slate-700">
                                            <div className="space-y-1">
                                                {items.map((item, idx) => (
                                                    <div key={idx} className="flex items-center gap-3 justify-between max-w-[200px]">
                                                        <span className="truncate" title={products.find(p => p.id === item.productId)?.name}>{products.find(p => p.id === item.productId)?.name || "不明"}</span>
                                                        <span className="text-slate-400 font-medium whitespace-nowrap text-xs">x {item.quantity}</span>
                                                    </div>
                                                ))}
                                                {items.length === 0 && (
                                                    <span className="text-slate-400 italic">商品がありません</span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-5">
                                            <div className="space-y-1">
                                                {items.map((item, idx) => {
                                                    const received = item.receivedQuantity || 0;
                                                    const remaining = Math.max(0, item.quantity - received);
                                                    const isPartial = received > 0 && remaining > 0;
                                                    const isFull = received >= item.quantity;

                                                    return (
                                                        <div key={idx} className="flex items-center justify-center gap-2 text-sm">
                                                            <span className={`font-bold ${isFull ? 'text-emerald-600' : isPartial ? 'text-amber-600' : 'text-slate-300'}`}>
                                                                {received}
                                                            </span>
                                                            {remaining > 0 && (
                                                                <span className="text-[10px] bg-red-50 text-red-500 px-1.5 py-0.5 rounded font-black">
                                                                    残 {remaining}
                                                                </span>
                                                            )}
                                                            {isFull && <CheckCircle className="w-3 h-3 text-emerald-500" />}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </td>
                                        <td className="p-5 text-right font-bold text-emerald-700">
                                            ¥{(purchase.totalAmount || 0).toLocaleString()}
                                        </td>
                                        <td className="p-5 text-xs text-slate-500">
                                            <div>発注: {purchase.orderDate}</div>
                                            {purchase.type === 'A' && purchase.status !== 'received' && purchase.status !== 'paid' && (
                                                <div className="text-blue-400">予定: {purchase.expectedArrivalDate || "-"}</div>
                                            )}
                                            {(purchase.status === 'received' || purchase.status === 'paid') && (
                                                <div className="text-emerald-500 font-medium">入荷: {purchase.arrivalDate || purchase.receivedDate}</div>
                                            )}
                                            {purchase.status === 'paid' && (
                                                <div className="text-indigo-500 font-medium text-[10px]">支払: {purchase.paymentDate}</div>
                                            )}
                                        </td>
                                        <td className="p-5 text-center">
                                            <div className="flex flex-col items-center gap-1.5">
                                                <button
                                                    type="button"
                                                    disabled={updatingPurchaseId === purchase.id}
                                                    onClick={() => handleToggleStatus(purchase)}
                                                    className="transition-all hover:scale-105 active:scale-95 disabled:opacity-50 disabled:cursor-wait"
                                                >
                                                    {getStatusBadge(purchase.status)}
                                                </button>
                                                {!purchase.isTrashed && (
                                                    <label className={`inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 select-none ${updatingPurchaseId === purchase.id ? "opacity-50 cursor-wait" : "cursor-pointer hover:text-emerald-700"}`}>
                                                        <input
                                                            type="checkbox"
                                                            disabled={updatingPurchaseId === purchase.id}
                                                            checked={purchase.status === 'received' || purchase.status === 'paid'}
                                                            onChange={(e) => handleQuickArrivalCheck(purchase, e.target.checked)}
                                                            className="w-3.5 h-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer disabled:cursor-wait"
                                                        />
                                                        <span>入荷済</span>
                                                    </label>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-5 text-right">
                                            <div className="flex items-center justify-end gap-2">
                                                {purchase.isTrashed ? (
                                                    <>
                                                        <button
                                                            onClick={() => handleRestore(purchase.id)}
                                                            className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                                                            title="復元"
                                                        >
                                                            <RotateCcw className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => handlePermanentDelete(purchase.id)}
                                                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="完全削除"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </>
                                                ) : (
                                                    <>
                                                        <button
                                                            onClick={() => handleOpenFaxModal(purchase)}
                                                            className={`p-2 rounded-lg transition-colors ${purchase.orderMethod === 'fax' ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100' : 'text-slate-600 hover:bg-slate-100'}`}
                                                            title={purchase.orderMethod === 'fax' ? "FAX注文票を開く（編集・再印刷・入荷確認）" : "FAX注文票を作成"}
                                                        >
                                                            <FileText className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => handleEdit(purchase)}
                                                            className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors"
                                                            title="編集"
                                                        >
                                                            <Edit2 className="w-4 h-4" />
                                                        </button>
                                                        <button
                                                            onClick={() => handleDelete(purchase.id)}
                                                            className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                            title="削除"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {filteredPurchases.length === 0 && (
                                <tr>
                                    <td colSpan={8} className="p-12 text-center text-slate-500">
                                        <div className="flex flex-col items-center gap-3">
                                            <Search className="w-8 h-8 text-slate-300" />
                                            <p>発注記録が見つかりませんでした。</p>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            <PurchaseModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                initialData={editingPurchase}
            />
        </div>

        {isFaxModalOpen && (
            <FaxOrderModal
                key={faxTargetPurchase?.id || "new"}
                isOpen={isFaxModalOpen}
                onClose={() => setIsFaxModalOpen(false)}
                initialPurchase={faxTargetPurchase}
            />
        )}
        </>
    );
}

export default function PurchasesPage() {
    return (
        <Suspense fallback={<div className="p-8">読み込み中...</div>}>
            <PurchasesPageContent />
        </Suspense>
    );
}
