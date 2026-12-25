"use client";

import { compareProducts, matchesProduct } from "@/lib/productCatalog";
import { useState, useMemo } from "react";
import { Plus, Search, Filter, Edit2, Trash2, Image as ImageIcon, Store, Box, HelpCircle, Sparkles, AlertTriangle, History, ArrowUpDown, ChevronUp, ChevronDown, RotateCcw, RefreshCw, User, Layers, Link2 } from "lucide-react";
import { useStore, Product } from "@/lib/store";
import { ProductModal } from "@/components/ProductModal";
const BrandingHub = dynamic(
  () => import("@/components/BrandingHub").then((mod) => mod.BrandingHub),
  { ssr: false }
);
import { AmazonMappingModal } from "@/components/AmazonMappingModal";
import { showNotification } from "@/lib/notifications";
import { apiFetch, checkIsDemoMode } from "@/lib/apiClient";
import { calculateDaysRemaining, getStockoutStatus } from "@/lib/stockUtils";
import { convertToCSV, parseCSV, productNumbers, downloadCSV } from "@/lib/csvUtils";
import { useRef } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { japanDate } from "@/lib/businessDate";
import { confirmDialog } from "@/lib/confirmDialog";

export default function ProductsPage() {
  const { isLoaded, products, brands, suppliers, sales, addProduct, updateProduct, deleteProduct, restoreProduct, permanentlyDeleteProduct } = useStore();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBrandId, setSelectedBrandId] = useState<string | "all">("all");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [brandingProduct, setBrandingProduct] = useState<Product | null>(null);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [isAmazonMappingOpen, setIsAmazonMappingOpen] = useState(false);
  const [isAmazonSyncing, setIsAmazonSyncing] = useState(false);
  const [isImportingCsv, setIsImportingCsv] = useState(false);

  const filteredProducts = useMemo(() => {
    return products.filter((product) => {
      const matchTrash = !!product.isTrashed === showTrash;
      // Get the supplier and brand names for searching
      const supplier = suppliers.find(s => s.id === product.supplierId);
      const brand = brands.find(b => b.id === product.brandId);
      const matchesSearch = matchesProduct(product, searchQuery, supplier?.name ?? "", brand?.name ?? "");
      const matchesBrand = selectedBrandId === "all" || product.brandId === selectedBrandId;

      return matchesSearch && matchesBrand && matchTrash;
    });
  }, [products, searchQuery, selectedBrandId, brands, suppliers, showTrash]);

  const sortedProducts = useMemo(() => {
    if (!sortConfig) return filteredProducts;

    return [...filteredProducts].sort((a, b) => {
      let aValue: string | number;
      let bValue: string | number;

      switch (sortConfig.key) {
        case 'name':
          return compareProducts(a, b) * (sortConfig.direction === 'asc' ? 1 : -1);
        case 'brand':
          aValue = brands.find(brand => brand.id === a.brandId)?.name || "";
          bValue = brands.find(brand => brand.id === b.brandId)?.name || "";
          break;
        case 'supplier':
          aValue = suppliers.find(s => s.id === a.supplierId)?.name || "";
          bValue = suppliers.find(s => s.id === b.supplierId)?.name || "";
          break;
        case 'price':
          aValue = a.sellingPrice;
          bValue = b.sellingPrice;
          break;
        case 'stock':
          aValue = a.stock;
          bValue = b.stock;
          break;
        case 'tax':
          aValue = a.taxRate === 'reduced' ? 8 : 10;
          bValue = b.taxRate === 'reduced' ? 8 : 10;
          break;
        default:
          return 0;
      }

      if (aValue < bValue) {
        return sortConfig.direction === 'asc' ? -1 : 1;
      }
      if (aValue > bValue) {
        return sortConfig.direction === 'asc' ? 1 : -1;
      }
      return 0;
    });
  }, [filteredProducts, sortConfig, brands, suppliers]);

  if (!isLoaded) return <div className="p-8">読み込み中...</div>;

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

  const handleEdit = (product: Product) => {
    setEditingProduct(product);
    setIsModalOpen(true);
  };

  const handleCreate = () => {
    setEditingProduct(null);
    setIsModalOpen(true);
  };

  const handleCreateVariant = (product: Product) => {
    setEditingProduct({
      ...product,
      id: "", // Clear ID to trigger addProduct instead of updateProduct
      variantName: "", // Clear variant name so user can input new one
      stock: 0, // Reset stock for new variant
    });
    setIsModalOpen(true);
  };

  const handleExport = () => {
    const exportData = products.filter(p => !p.isTrashed).map(p => ({
      ID: p.id,
      商品名: p.name,
      よみがな: p.nameKana ?? "",
      バリエーション: p.variantName || "",
      ブランドID: p.brandId,
      ブランド名: brands.find(b => b.id === p.brandId)?.name || "",
      仕入先ID: p.supplierId,
      仕入先名: suppliers.find(s => s.id === p.supplierId)?.name || "",
      仕入価格: p.costPrice,
      販売価格: p.sellingPrice,
      在庫数: p.stock,
      アラート閾値: p.alertThreshold ?? 20,
      JANコード: p.janCode || "",
      税率: p.taxRate === 'reduced' ? '8%' : '10%',
    }));

    const csvContent = convertToCSV(exportData);
    downloadCSV(csvContent, `products_${japanDate()}.csv`);
    showNotification("商品をCSVで書き出しました。");
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (checkIsDemoMode()) {
      e.target.value = "";
      showNotification("デモモードでは商品を取り込めません。", "error");
      return;
    }

    const reader = new FileReader();
    setIsImportingCsv(true);
    reader.onload = async (event) => {
      const text = event.target?.result as string;
      if (!text) {
        setIsImportingCsv(false);
        return;
      }

      let updatedCount = 0;
      let addedCount = 0;
      try {
        const rows = parseCSV(text);
        const ids = rows.map(row => row["ID"]?.trim()).filter(Boolean);
        if (ids.length !== new Set(ids).size) throw new Error("商品IDが重複しています。");
        let skippedCount = 0;

        for (const row of rows) {
          const supplierId = row["仕入先ID"]?.trim();
          const supplierName = row["仕入先名"]?.trim();
          const matches = suppliers.filter(supplier =>
            !supplier.isTrashed && (
              supplier.id === supplierId ||
              (!supplierId && supplier.name === supplierName)
            )
          );

          const activeSupplier = matches.length === 1 ? matches[0] : undefined;
          const numbers = productNumbers(row);
          const id = row["ID"]?.trim();
          const existing = id ? products.find(p => p.id === id && !p.isTrashed) : undefined;
          if (!numbers || (id && !existing) || !row["商品名"]?.trim() || !activeSupplier) {
            skippedCount++;
            continue;
          }

          const productData: Omit<Product, "id" | "createdAt"> = {
            name: row["商品名"].trim(),
            variantName: row["バリエーション"] ?? existing?.variantName ?? "",
            brandId: row["ブランドID"] ?? existing?.brandId ?? "",
            producerId: activeSupplier.id,
            supplierId: activeSupplier.id,
            ...numbers,
            ...("よみがな" in row ? { nameKana: row["よみがな"].trim() } : {}),
            janCode: row["JANコード"] ?? existing?.janCode ?? "",
            taxRate: !row["税率"]?.trim() ? existing?.taxRate ?? "standard" : row["税率"]?.includes("8") || row["税率"]?.includes("軽減") ? 'reduced' : 'standard',
          };

          if (existing) {
            await updateProduct(existing.id, productData);
            updatedCount++;
          } else {
            await addProduct(productData);
            addedCount++;
          }
        }
        const skippedMessage = skippedCount > 0
          ? `, スキップ ${skippedCount}件（商品ID・商品名・仕入先・価格・在庫数・閾値を確認）`
          : "";
        showNotification(`インポート完了: 更新 ${updatedCount}件, 新規 ${addedCount}件${skippedMessage}`, skippedCount > 0 ? "error" : undefined);
      } catch (err) {
        console.error("CSV Import error:", err);
        showNotification(`取込中断（更新済み ${updatedCount}件、新規登録済み ${addedCount}件）。${err instanceof Error ? err.message : "CSVの形式を確認してください。"}`, "error");
      } finally {
        setIsImportingCsv(false);
      }
    };
    reader.onerror = () => {
      setIsImportingCsv(false);
      showNotification("CSVファイルの読み込みに失敗しました。", "error");
    };
    reader.readAsText(file);
    e.target.value = ""; // Reset input
  };

  const handleDelete = async (id: string) => {
    if (await confirmDialog("商品をゴミ箱に移動してもよろしいですか？関連するバリエーションも移動されます。", { confirmLabel: "ゴミ箱に移動", tone: "danger" })) {
      deleteProduct(id);
      showNotification("ゴミ箱に移動しました。");
    }
  };

  const handleRestore = (id: string) => {
    restoreProduct(id);
    showNotification("商品を復元しました。");
  };

  const handlePermanentDelete = async (id: string) => {
    if (await confirmDialog("商品を完全に削除しますか？この操作は取り消せません。関連するバリエーションも完全に削除されます。", { confirmLabel: "完全に削除", tone: "danger" })) {
      permanentlyDeleteProduct(id);
      showNotification("完全に削除しました。");
    }
  };

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6">
      {/* 業務導線クイックハブ（関連画面への直接タブ） */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-hide border-b border-slate-200/80">
        <Link
          href="/products"
          className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-black shadow-sm flex items-center gap-2 whitespace-nowrap"
        >
          <Box className="w-3.5 h-3.5" /> 商品マスタ
        </Link>
        <Link
          href="/products/conversion"
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
        >
          <Layers className="w-3.5 h-3.5 text-slate-500" /> 原材料・単位変換
        </Link>
        <Link
          href="/products/composite-production"
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5 text-slate-500" /> 複合生産・セット商品
        </Link>
        <Link
          href="/inventory"
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
        >
          <Store className="w-3.5 h-3.5 text-slate-500" /> 在庫管理・棚卸
        </Link>
        <Link
          href="/purchases"
          className="px-4 py-2 bg-slate-100 hover:bg-slate-200/80 text-slate-700 rounded-xl text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap"
        >
          <History className="w-3.5 h-3.5 text-slate-500" /> 仕入管理
        </Link>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-4">
        <div className="relative group">
          <div className="absolute -left-4 top-0 w-1 h-12 bg-blue-600 rounded-full opacity-0 group-hover:opacity-100 transition-all" />
          <h1 className="text-3xl font-black text-slate-900 tracking-tight flex items-center gap-3">
            <span className="bg-gradient-to-br from-blue-600 to-indigo-700 bg-clip-text text-transparent">
              Inventory
            </span>
            <span className="text-slate-300 font-light text-xl">/ 商品管理</span>
          </h1>
          <p className="text-slate-500 mt-1.5 text-sm font-medium flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
            ウトマチ百貨店の取扱商品を一括管理・分析します
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 lg:justify-end w-full lg:w-auto">
          {/* Data Actions Group */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/50 border border-slate-200 rounded-2xl">
            <button
              onClick={() => setShowTrash(!showTrash)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold transition-all text-xs border ${showTrash ? 'bg-amber-100 text-amber-700 border-amber-200 shadow-inner' : 'bg-transparent text-slate-400 border-transparent hover:bg-white hover:text-slate-600'}`}
              title="ゴミ箱を表示"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {showTrash ? "戻る" : "ゴミ箱"}
            </button>
            <div className="w-px h-6 bg-slate-200 mx-1" />
            <button
              onClick={handleExport}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-white hover:text-slate-800 transition-all border border-transparent hover:border-slate-200 hover:shadow-sm"
            >
              <Box className="w-3.5 h-3.5" />
              エクスポート
            </button>
            <button
              disabled={isImportingCsv}
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-slate-500 hover:bg-white hover:text-slate-800 disabled:opacity-50 transition-all border border-transparent hover:border-slate-200 hover:shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              {isImportingCsv ? "取込中..." : "インポート"}
            </button>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleImport}
            accept=".csv"
            className="hidden"
          />

          {/* Sync & Settings Group */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100/50 border border-slate-200 rounded-2xl">
            <button
              disabled={isAmazonSyncing}
              onClick={async () => {
                if (isAmazonSyncing) return;
                if (!await confirmDialog("Amazonとの同期を開始しますか？", { confirmLabel: "同期する" })) return;
                setIsAmazonSyncing(true);
                try {
                  showNotification("Amazonと同期中...");
                  const res = await apiFetch("/api/amazon/sync", { method: "POST" });
                  const data = await res.json();
                  if (data.success) {
                    showNotification(`同期完了: 商品 ${data.syncedProducts.length}件, 新規注文 ${data.newOrdersCount}件\n「取引管理」ページで確認できます。`);
                  } else {
                    throw new Error(data.error);
                  }
                } catch {
                  if (checkIsDemoMode()) {
                    showNotification("デモ中はAmazon同期をご利用いただけません。", "error");
                  } else {
                    showNotification("同期に失敗しました。", "error");
                  }
                } finally {
                  setIsAmazonSyncing(false);
                }
              }}
              className="flex items-center gap-2 bg-transparent text-amber-600/80 hover:bg-white hover:text-amber-700 disabled:opacity-50 px-4 py-2 rounded-xl border border-transparent hover:border-amber-100 transition-all shadow-sm font-bold text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isAmazonSyncing ? "animate-spin" : ""}`} />
              {isAmazonSyncing ? "同期中..." : "Amazon同期"}
            </button>
            <button
              onClick={() => setIsAmazonMappingOpen(true)}
              className="flex items-center gap-2 bg-transparent text-slate-600 hover:bg-white hover:text-amber-700 px-4 py-2 rounded-xl border border-transparent hover:border-amber-100 transition-all shadow-sm font-bold text-xs"
            >
              <Link2 className="w-3.5 h-3.5" />
              Amazon SKU紐づけ
            </button>
            <Link
              href="/suppliers"
              className="flex items-center gap-2 bg-transparent text-slate-500 hover:bg-white hover:text-slate-700 px-4 py-2 rounded-xl border border-transparent hover:border-slate-200 transition-all shadow-sm font-bold text-xs"
            >
              <User className="w-3.5 h-3.5" />
              仕入先マスター
            </Link>
          </div>

          {/* Manufacturing & Conversion Group (Prominent) */}
          <div className="flex items-center gap-2 p-1.5 bg-blue-50/50 border border-blue-100 rounded-[20px] shadow-sm">
            <Link
              href="/products/composite-production"
              className="flex items-center gap-2 bg-orange-500 text-white px-4 py-2.5 rounded-xl hover:bg-orange-600 transition-all shadow-md shadow-orange-200 font-black text-xs uppercase tracking-wider"
            >
              <Layers className="w-4 h-4" />
              商品の制作
            </Link>
            <Link
              href="/products/conversion"
              className="flex items-center gap-2 bg-white text-blue-700 px-4 py-2.5 rounded-xl border border-blue-100 hover:bg-blue-50 transition-all shadow-sm font-black text-xs uppercase tracking-wider"
            >
              <History className="w-4 h-4" />
              在庫変換
            </Link>
          </div>

          {/* Main Action */}
          <button
            onClick={handleCreate}
            className="flex items-center justify-center gap-2 bg-slate-900 text-white px-6 py-3 rounded-2xl hover:bg-blue-600 transition-all shadow-xl shadow-slate-200 hover:shadow-blue-200 font-black text-sm active:scale-[0.98] w-full sm:w-auto"
          >
            <Plus className="w-5 h-5" />
            新規登録
          </button>
        </div>
      </div>

      {/* Usage Guide for Staff */}
      <div className="mb-10 bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-100/50 rounded-[28px] p-6 shadow-sm flex flex-col md:flex-row gap-6 items-center">
        <div className="p-3 bg-white text-blue-600 rounded-2xl shadow-sm shrink-0 border border-blue-100">
          <HelpCircle className="w-6 h-6" />
        </div>
        <div className="text-sm">
          <h3 className="font-black text-blue-900 mb-2 tracking-wider flex items-center gap-2">
            商品登録・価格設定の手順
          </h3>
          <div className="flex flex-wrap gap-x-8 gap-y-3 text-blue-800/70 font-medium">
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-lg bg-blue-100 flex items-center justify-center">
                <User className="w-3.5 h-3.5 text-blue-700" />
              </div>
              <span><span className="font-bold text-blue-900">1. 仕入先マスター</span>: 業者・生産者を登録</span>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-lg bg-violet-100 flex items-center justify-center">
                <Box className="w-3.5 h-3.5 text-violet-700" />
              </div>
              <span><span className="font-bold text-violet-900">2. 商品登録</span>: 仕入先・原価・標準販売価格を設定</span>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-lg bg-purple-100 flex items-center justify-center">
                <Store className="w-3.5 h-3.5 text-purple-700" />
              </div>
              <span><span className="font-bold text-purple-900">3. 販売先別価格</span>: 商品の「編集」内で確認・調整</span>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Table Container */}
      <div className="bg-white rounded-[32px] shadow-xl shadow-slate-200/60 border border-slate-100 overflow-hidden">
        {/* Search & Filter Bar */}
        <div className="p-6 border-b border-slate-100 flex flex-col sm:flex-row gap-4 bg-slate-50/30">
          <div className="relative flex-1 max-w-lg group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 w-5 h-5 group-focus-within:text-blue-600 transition-colors" />
            <input
              type="text"
              aria-label="商品を検索" placeholder="商品名・よみがな・規格・JANなどで検索"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-white border border-slate-200 rounded-2xl focus:outline-none focus:ring-4 focus:ring-blue-500/10 focus:border-blue-500 transition-all text-sm font-medium"
            />
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 pl-4 pr-1 py-1 bg-white border border-slate-200 rounded-2xl shadow-sm">
              <Filter className="text-slate-400 w-4 h-4" />
              <select
                value={selectedBrandId}
                onChange={(e) => setSelectedBrandId(e.target.value)}
                className="bg-transparent text-sm font-bold text-slate-700 pr-8 py-2 focus:outline-none cursor-pointer appearance-none"
              >
                <option value="all">すべてのブランド</option>
                {brands.filter(b => !b.isTrashed).map((brand) => (
                  <option key={brand.id} value={brand.id}>
                    {brand.name}
                  </option>
                ))}
              </select>
              <div className="pr-3 pointer-events-none text-slate-400">
                <ChevronDown className="w-4 h-4" />
              </div>
            </div>
          </div>
        </div>

        {/* Table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 text-sm bg-white">
                <th
                  aria-sort={sortConfig?.key === 'name' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="p-0 font-semibold whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => requestSort('name')}
                    className="w-full p-5 flex items-center gap-2 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                  >
                    商品名 {getSortIcon('name')}
                  </button>
                </th>
                <th
                  aria-sort={sortConfig?.key === 'brand' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="p-0 font-semibold whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => requestSort('brand')}
                    className="w-full p-5 flex items-center gap-2 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                  >
                    ブランド {getSortIcon('brand')}
                  </button>
                </th>
                <th
                  aria-sort={sortConfig?.key === 'supplier' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="p-0 font-semibold whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => requestSort('supplier')}
                    className="w-full p-5 flex items-center gap-2 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                  >
                    仕入先 {getSortIcon('supplier')}
                  </button>
                </th>
                <th
                  aria-sort={sortConfig?.key === 'price' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="p-0 font-semibold text-right whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => requestSort('price')}
                    className="w-full p-5 flex items-center justify-end gap-2 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                  >
                    価格 (税込) {getSortIcon('price')}
                  </button>
                </th>
                <th
                  aria-sort={sortConfig?.key === 'tax' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="p-0 font-semibold text-center whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => requestSort('tax')}
                    className="w-full p-5 flex items-center justify-center gap-2 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                  >
                    税率 {getSortIcon('tax')}
                  </button>
                </th>
                <th
                  aria-sort={sortConfig?.key === 'stock' ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="p-0 font-semibold text-right whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => requestSort('stock')}
                    className="w-full p-5 flex items-center justify-end gap-2 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1e3a8a]"
                  >
                    在庫 {getSortIcon('stock')}
                  </button>
                </th>
                <th className="p-5 font-semibold text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody>
              {sortedProducts.map((product) => {
                const brand = brands.find(b => b.id === product.brandId);
                const supplier = suppliers.find(s => s.id === product.supplierId);

                return (
                  <tr key={product.id} className="border-b border-slate-100 hover:bg-slate-50/80 transition-colors group">
                    <td className="p-5">
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0 border border-slate-200 flex items-center justify-center">
                          {product.imageUrl ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" />
                          ) : (
                            <ImageIcon className="w-5 h-5 text-slate-400" />
                          )}
                        </div>
                        <div className="font-medium text-slate-900 group-hover:text-[#1e3a8a] transition-colors leading-tight">
                          {product.name}
                          {product.variantName && (
                            <span className="block text-xs text-slate-500 font-normal mt-0.5">
                              {product.variantName}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="p-5">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-100">
                        {brand ? brand.name : "不明"}
                      </span>
                    </td>
                    <td className="p-5 text-slate-600">
                      {supplier ? supplier.name : (
                        <button
                          onClick={() => handleEdit(product)}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold hover:bg-amber-100"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" /> 未設定・編集する
                        </button>
                      )}
                    </td>
                    <td className="p-5 text-right flex flex-col items-end gap-1">
                      <div className="font-semibold text-slate-900">
                        ¥{product.sellingPrice.toLocaleString()}
                      </div>
                      {product.storePrices && product.storePrices.some(sp => sp.price > 0) && (
                        <div className="flex items-center gap-1 text-[10px] font-bold text-pink-600 bg-pink-50 px-1.5 py-0.5 rounded border border-pink-100">
                          <Store className="w-2.5 h-2.5" />
                          店舗別価格あり
                        </div>
                      )}
                    </td>
                    <td className="p-5 text-center">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold ${product.taxRate === 'reduced' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-slate-50 text-slate-600 border border-slate-200'}`}>
                        {product.taxRate === 'reduced' ? '8%' : '10%'}
                      </span>
                    </td>
                    <td className="p-5 text-right">
                      <div className="flex flex-col items-end gap-1">
                        <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-sm font-bold ${product.stock <= (product.alertThreshold ?? 20) ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'text-slate-700'}`}>
                          {product.stock}個
                        </span>
                        {(() => {
                          const days = calculateDaysRemaining(product, sales, products);
                          const status = getStockoutStatus(days);
                          return (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${status.bg} ${status.color}`}>
                              {status.label}
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="p-5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {product.isTrashed ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleRestore(product.id)}
                              className="p-2 text-green-600 hover:bg-green-50 rounded-lg transition-colors"
                              title="復元"
                              aria-label={`${product.name}を復元`}
                            >
                              <RotateCcw className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePermanentDelete(product.id)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="完全削除"
                              aria-label={`${product.name}を完全削除`}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleEdit(product)}
                              className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                              title="編集"
                              aria-label={`${product.name}を編集`}
                            >
                              <Edit2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setBrandingProduct(product)}
                              className="p-2 text-violet-600 hover:bg-violet-50 rounded-lg transition-colors"
                              title="ブランディングハブ：AIでPR文章を生成"
                              aria-label={`${product.name}のブランディングハブを開く`}
                            >
                              <Sparkles className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCreateVariant(product)}
                              className="p-2 text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
                              title="バリエーションを作成"
                              aria-label={`${product.name}のバリエーションを作成`}
                            >
                              <Box className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(product.id)}
                              className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                              title="削除"
                              aria-label={`${product.name}をゴミ箱に移動`}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredProducts.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-12 text-center text-slate-500">
                    <div className="flex flex-col items-center gap-3">
                      <Search className="w-8 h-8 text-slate-300" />
                      <p>条件に一致する商品が見つかりませんでした。</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="sm:hidden space-y-3 mt-4">
        {sortedProducts.map((product) => {
          const brand = brands.find(b => b.id === product.brandId);
          const supplier = suppliers.find(s => s.id === product.supplierId);
          return (
            <div key={product.id} className="bg-white rounded-xl border border-slate-200 shadow-sm p-4">
              <div className="flex items-start gap-3">
                <div className="w-14 h-14 rounded-lg bg-slate-100 overflow-hidden flex-shrink-0 border border-slate-200 flex items-center justify-center">
                  {product.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon className="w-5 h-5 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-slate-900 leading-tight">{product.name}</div>
                  {product.variantName && (
                    <div className="text-xs text-slate-500 mt-0.5">{product.variantName}</div>
                  )}
                  <div className="flex flex-wrap gap-2 mt-1.5">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-50 text-blue-700 border border-blue-100">
                      {brand?.name || "不明"}
                    </span>
                    <span className={`text-xs ${supplier ? 'text-slate-500' : 'font-bold text-amber-700'}`}>{supplier?.name || "仕入先未設定"}</span>
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${product.taxRate === 'reduced' ? 'bg-emerald-50 text-emerald-600 border border-emerald-100' : 'bg-slate-50 text-slate-600 border border-slate-200'}`}>
                      {product.taxRate === 'reduced' ? '8%' : '10%'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="font-bold text-slate-900">¥{product.sellingPrice.toLocaleString()}</div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${product.stock <= (product.alertThreshold ?? 20) ? 'bg-amber-50 text-amber-700' : 'text-slate-600'}`}>
                        在庫 {product.stock}個
                      </span>
                      {(() => {
                        const days = calculateDaysRemaining(product, sales, products);
                        const status = getStockoutStatus(days);
                        return (
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${status.bg} ${status.color}`}>
                            {status.label}
                          </span>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 mt-3 pt-3 border-t border-slate-100">
                {product.isTrashed ? (
                  <>
                    <button onClick={() => handleRestore(product.id)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-green-600 bg-green-50 rounded-lg hover:bg-green-100 transition-colors">
                      <RotateCcw className="w-3.5 h-3.5" /> 復元
                    </button>
                    <button onClick={() => handlePermanentDelete(product.id)} className="p-1.5 text-red-500 bg-red-50 rounded-lg hover:bg-red-100 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" /> 完全削除
                    </button>
                  </>
                ) : (
                  <>
                    <button onClick={() => handleEdit(product)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 bg-blue-50 rounded-lg hover:bg-blue-100 transition-colors">
                      <Edit2 className="w-3.5 h-3.5" /> 編集
                    </button>
                    <button onClick={() => setBrandingProduct(product)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-violet-600 bg-violet-50 rounded-lg hover:bg-violet-100 transition-colors">
                      <Sparkles className="w-3.5 h-3.5" /> PR
                    </button>
                    <button onClick={() => handleCreateVariant(product)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-purple-600 bg-purple-50 rounded-lg hover:bg-purple-100 transition-colors">
                      <Box className="w-3.5 h-3.5" /> 追加
                    </button>
                    <button onClick={() => handleDelete(product.id)} className="p-1.5 text-red-500 bg-red-50 rounded-lg hover:bg-red-100 transition-colors">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
        {filteredProducts.length === 0 && (
          <div className="text-center py-12 text-slate-400">
            <Search className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            <p className="text-sm">条件に一致する商品が見つかりませんでした。</p>
          </div>
        )}
      </div>

      <ProductModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        initialData={editingProduct}
      />
      {brandingProduct && (
        <BrandingHub
          isOpen={!!brandingProduct}
          onClose={() => setBrandingProduct(null)}
          product={brandingProduct}
        />
      )}
      {isAmazonMappingOpen && (
        <AmazonMappingModal
          isOpen={isAmazonMappingOpen}
          onClose={() => setIsAmazonMappingOpen(false)}
        />
      )}
    </div>
  );
}
