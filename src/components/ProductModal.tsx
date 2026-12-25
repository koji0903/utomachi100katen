"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { X, Save, Box, Image as ImageIcon, UploadCloud, Sparkles, Store, Tag, AlertTriangle, Copy, Check, Instagram, Camera, Layers, RefreshCw, MessageSquare } from "lucide-react";
import { useStore, Product } from "@/lib/store";
import { NumberInput } from "@/components/NumberInput";
import { uploadImageWithCompression, ensureProcessableImage } from "@/lib/imageUpload";
import { showNotification } from "@/lib/notifications";
import { AIPromptDisplay } from "./AIPromptDisplay";
import { generateCopyPrompt, generateStoryPrompt } from "@/lib/aiPromptUtils";
import { apiFetch, DemoModeError } from "@/lib/apiClient";
import { fillMissingStorePrices, recalculateStorePrices } from "@/lib/productPricing";
import { confirmDialog } from "@/lib/confirmDialog";
import { useDialogA11y } from "@/lib/useDialogA11y";

interface ProductModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialData?: Product | null;
}

export function ProductModal({ isOpen, onClose, initialData }: ProductModalProps) {
    const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen, onClose });
    const { products, brands, suppliers, retailStores, addProduct, updateProduct } = useStore();

    const [activeTab, setActiveTab] = useState<'basic' | 'ec' | 'marketing' | 'history'>('basic');
    const [isMqExpanded, setIsMqExpanded] = useState(false);
    const [instaCopy, setInstaCopy] = useState("");
    const [imagePrompt, setImagePrompt] = useState("");
    const [isGeneratingMarketing, setIsGeneratingMarketing] = useState(false);

    const defaultFormData = useMemo(() => ({
        name: "",
        nameKana: "",
        variantName: "",
        brandId: "",
        supplierId: "",
        costPrice: 0,
        sellingPrice: 0,
        storePrices: [] as { storeId: string; price: number }[],
        storeWholesalePrices: [] as { storeId: string; price: number }[],
        stock: 0,
        story: "",
        producerStory: "",
        regionBackground: "",
        servingSuggestion: "",
        imageUrl: "",
        taxRate: 'reduced' as 'standard' | 'reduced',
        alertThreshold: 20,
        janCode: "",
        isComposite: false,
        components: [] as { productId: string; quantity: number }[],
        productContent: "",
        ingredients: "",
        amount: "",
        storageMethod: "",
        shelfLife: "",
        shippingMethod: "",
        precautions: "",
        dimensions: { width: 0, height: 0, depth: 0 },
        amazonAsin: "",
        amazonSku: "",
        amazonSyncEnabled: false,
        shopifyProductId: "",
        shopifyVariantId: "",
        shopifyVariantIds: [] as string[],
        shopifySyncEnabled: false,
        squareVariantId: "",
        squareSyncEnabled: false,
        // MQ Fields
        standardSellingPrice: 0,
        standardVariableCost: 0,
        standardWorkMinutes: 0,
        productCategory: "加工品",
        isMqTarget: true,
        producerId: "",
    }), []);

    const [formData, setFormData] = useState(defaultFormData);
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [imagePreview, setImagePreview] = useState<string | null>(null);
    const [isUploading, setIsUploading] = useState(false);
    const [isGeneratingStory, setIsGeneratingStory] = useState(false);
    const [isCopying, setIsCopying] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const initializedKeyRef = useRef<string | null>(null);

    // Set default values when data loads or modal opens
    useEffect(() => {
        if (!isOpen) {
            initializedKeyRef.current = null;
            return;
        }
        const currentKey = initialData?.id || 'new';
        if (initializedKeyRef.current === currentKey) {
            if (!initialData) {
                const validBrands = brands.filter(b => !b.isTrashed);
                setFormData(prev => ({
                    ...prev,
                    brandId: prev.brandId || (validBrands.length > 0 ? validBrands[0].id : ""),
                }));
            }
            return;
        }
        initializedKeyRef.current = currentKey;

        if (initialData) {
            const initialVariantIds = initialData.shopifyVariantIds || (initialData.shopifyVariantId ? [initialData.shopifyVariantId] : []);
            setFormData({
                name: initialData.name,
                nameKana: initialData.nameKana ?? "",
                variantName: initialData.variantName || "",
                brandId: initialData.brandId,
                supplierId: initialData.supplierId,
                costPrice: initialData.costPrice,
                sellingPrice: initialData.sellingPrice,
                storePrices: initialData.storePrices || [],
                storeWholesalePrices: initialData.storeWholesalePrices || [],
                stock: initialData.stock,
                story: initialData.story || "",
                producerStory: initialData.producerStory || "",
                regionBackground: initialData.regionBackground || "",
                servingSuggestion: initialData.servingSuggestion || "",
                imageUrl: initialData.imageUrl || "",
                taxRate: initialData.taxRate || 'reduced',
                alertThreshold: initialData.alertThreshold ?? 20,
                janCode: initialData.janCode || "",
                isComposite: initialData.isComposite || false,
                components: initialData.components || [],
                productContent: initialData.productContent || "",
                ingredients: initialData.ingredients || "",
                amount: initialData.amount || "",
                storageMethod: initialData.storageMethod || "",
                shelfLife: initialData.shelfLife || "",
                shippingMethod: initialData.shippingMethod || "",
                precautions: initialData.precautions || "",
                dimensions: initialData.dimensions || { width: 0, height: 0, depth: 0 },
                amazonAsin: initialData.amazonAsin || "",
                amazonSku: initialData.amazonSku || "",
                amazonSyncEnabled: initialData.amazonSyncEnabled || false,
                shopifyProductId: initialData.shopifyProductId || "",
                shopifyVariantId: initialVariantIds.join(", "),
                shopifyVariantIds: initialVariantIds,
                shopifySyncEnabled: initialData.shopifySyncEnabled || false,
                squareVariantId: initialData.squareVariantId || "",
                squareSyncEnabled: initialData.squareSyncEnabled || false,
                // MQ Fields
                standardSellingPrice: initialData.standardSellingPrice ?? initialData.sellingPrice ?? 0,
                standardVariableCost: initialData.standardVariableCost ?? initialData.costPrice ?? 0,
                standardWorkMinutes: initialData.standardWorkMinutes || 0,
                productCategory: initialData.productCategory || "加工品",
                isMqTarget: initialData.isMqTarget ?? true,
                producerId: initialData.supplierId || "",
            });

            setImagePreview(initialData.imageUrl || null);
        } else {
            const validBrands = brands.filter(b => !b.isTrashed);
            setFormData({
                ...defaultFormData,
                brandId: validBrands.length > 0 ? validBrands[0].id : "",
                supplierId: "",
                storePrices: [],
                storeWholesalePrices: [],
                janCode: "",
                amazonAsin: "",
                amazonSku: "",
                amazonSyncEnabled: false,
                shopifyProductId: "",
                shopifyVariantId: "",
                shopifyVariantIds: [],
                shopifySyncEnabled: false,
                squareVariantId: "",
                squareSyncEnabled: false,
                // MQ Fields
                standardSellingPrice: 0,
                standardVariableCost: 0,
                standardWorkMinutes: 0,
                productCategory: "加工品",
                isMqTarget: true,
                producerId: "",
            });
            setImagePreview(null);
        }
        setImageFile(null);
        setActiveTab('basic');
        setInstaCopy("");
        setImagePrompt("");
    }, [isOpen, initialData, brands, defaultFormData]);

    const handleSellingPriceChange = (newPrice: number) => {
        setFormData(prev => ({ ...prev, sellingPrice: newPrice }));
    };

    // Ensure all active retail stores have an entry in storePrices/storeWholesalePrices without overwriting manual overrides
    useEffect(() => {
        if (!isOpen || !formData.sellingPrice) return;

        setFormData(prev => {
            const result = fillMissingStorePrices(
                prev.sellingPrice,
                retailStores,
                prev.storePrices,
                prev.storeWholesalePrices,
            );
            return result.changed
                ? { ...prev, storePrices: result.storePrices, storeWholesalePrices: result.storeWholesalePrices }
                : prev;
        });
    }, [formData.sellingPrice, retailStores, isOpen]);

    const sortedProductsForBOM = useMemo(() => {
        const brandMap = new Map(brands.map(b => [b.id, b.name]));
        return products.filter(p => !p.isTrashed && p.id !== initialData?.id).sort((a, b) => {
            const brandA = brandMap.get(a.brandId) || "";
            const brandB = brandMap.get(b.brandId) || "";
            if (brandA !== brandB) return brandA.localeCompare(brandB);
            return a.name.localeCompare(b.name);
        });
    }, [products, brands, initialData?.id]);

    const activeBrands = useMemo(() => brands.filter(brand => !brand.isTrashed), [brands]);
    const activeSuppliers = useMemo(() => suppliers.filter(supplier => !supplier.isTrashed), [suppliers]);
    const activeRetailStores = useMemo(() => retailStores.filter(store => !store.isTrashed), [retailStores]);

    if (!isOpen) return null;

    const handleCopyText = (text: string, message: string) => {
        navigator.clipboard.writeText(text);
        setIsCopying(true);
        setTimeout(() => setIsCopying(false), 2000);
        showNotification(message, "success");
    };

    const handleCopyDetails = () => {
        const dimensionsStr = formData.dimensions.height || formData.dimensions.width || formData.dimensions.depth
            ? `${formData.dimensions.height || 0}mm x ${formData.dimensions.width || 0}mm x ${formData.dimensions.depth || 0}mm`
            : "未設定";

        const text = `
【商品詳細情報】
商品名: ${formData.name} ${formData.variantName}
商品内容: ${formData.productContent || "未設定"}
原材料: ${formData.ingredients || "未設定"}
内容量: ${formData.amount || "未設定"}
保存方法: ${formData.storageMethod || "未設定"}
賞味期限: ${formData.shelfLife || "未設定"}
配送方法: ${formData.shippingMethod || "未設定"}
サイズ: ${dimensionsStr}
注意点: ${formData.precautions || "なし"}
JANコード: ${formData.janCode || "なし"}
`.trim();

        handleCopyText(text, "商品詳細をコピーしました");
    };

    const handleGenerateMarketing = async (mode: 'social' | 'image-prompt') => {
        if (!formData.name || !formData.brandId) {
            showNotification("「商品名」と「ブランド」を先に入力してください。", "error");
            return;
        }

        setIsGeneratingMarketing(true);
        try {
            const brand = brands.find(b => b.id === formData.brandId);
            const brandName = brand?.name || "不明";

            const response = await apiFetch("/api/generate-copy", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    mode,
                    name: formData.name,
                    brand: brandName,
                    variant: formData.variantName,
                    producerStory: formData.producerStory,
                    regionBackground: formData.regionBackground,
                    servingSuggestion: formData.servingSuggestion,
                    story: formData.story,
                }),
            });

            const data = await response.json();
            if (data.copy) {
                if (mode === 'social') setInstaCopy(data.copy);
                if (mode === 'image-prompt') setImagePrompt(data.copy);
            }
        } catch (error) {
            if (error instanceof DemoModeError) {
                showNotification(error.message, "error");
            } else {
                console.error("Marketing generation error:", error);
                showNotification("生成に失敗しました", "error");
            }
        } finally {
            setIsGeneratingMarketing(false);
        }
    };

    const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            const processed = await ensureProcessableImage(file);
            setImageFile(processed);
            setImagePreview(URL.createObjectURL(processed));
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isUploading) return;
        if (!formData.name.trim()) {
            setActiveTab('basic');
            showNotification("商品名を入力してください。", "error");
            return;
        }
        if (!activeSuppliers.some(supplier => supplier.id === formData.supplierId)) {
            setActiveTab('basic');
            showNotification("仕入先・生産者を選択してください。", "error");
            return;
        }
        setIsUploading(true);
        let currentImageUrl = formData.imageUrl;

        try {
            if (imageFile) {
                currentImageUrl = await uploadImageWithCompression(imageFile);
            }

            const idsArray = formData.shopifyVariantId
                ? formData.shopifyVariantId.split(",").map(id => id.trim()).filter(Boolean)
                : [];

            const finalData = { 
                ...formData, 
                imageUrl: currentImageUrl,
                shopifyVariantIds: idsArray,
                shopifyVariantId: idsArray[0] || "",
                producerId: formData.supplierId,
            };

            if (initialData && initialData.id) {
                await updateProduct(initialData.id, finalData, initialData.stock ?? 0);
                showNotification("商品を更新しました。");
            } else {
                await addProduct(finalData);
                showNotification("商品を登録しました。");
            }

            onClose();
        } catch (error: unknown) {
            console.error("Failed to save product:", error);
            const message = error instanceof Error ? error.message : "不明なエラー";
            showNotification("保存に失敗しました。\n詳細: " + message, "error");
        } finally {
            setIsUploading(false);
        }
    };

    const handleGenerateStory = async () => {
        if (!formData.name || !formData.brandId) {
            showNotification("「商品名」と「ブランド」を先に入力してください。", "error");
            return;
        }

        setIsGeneratingStory(true);
        try {
            const brand = brands.find(b => b.id === formData.brandId);
            const brandName = brand?.name || "不明";
            const brandConcept = brand?.concept || "";

            const response = await apiFetch("/api/generate-story", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: formData.name,
                    brand: brandName,
                    brandConcept: brandConcept,
                    features: formData.story
                }),
            });

            if (!response.ok) {
                throw new Error("API request failed");
            }

            const data = await response.json();
            if (data.story) {
                setFormData(prev => ({ ...prev, story: data.story }));
            }
        } catch (error) {
            if (error instanceof DemoModeError) {
                showNotification(error.message, "error");
            } else {
                console.error("Story generation error:", error);
                showNotification("ストーリーの生成に失敗しました。", "error");
            }
        } finally {
            setIsGeneratingStory(false);
        }
    };

    const handleApplyBrandBranding = async () => {
        const brand = brands.find(b => b.id === formData.brandId);

        if (!brand) {
            showNotification("ブランドが選択されていないか、データが見つかりません。", "error");
            return;
        }

        if (await confirmDialog("ブランドのコンセプトとストーリーをこの商品に反映させますか？（現在入力されている内容は上書きされます）", { confirmLabel: "反映する", tone: "danger" })) {
            const nextData = {
                ...formData,
                story: brand.story || formData.story,
                producerStory: brand.concept || formData.producerStory,
            };

            if (brand.imageUrl && !formData.imageUrl) {
                setImagePreview(brand.imageUrl);
                nextData.imageUrl = brand.imageUrl;
            }

            setFormData(nextData);
        }
    };

    const handleStorePriceChange = (storeId: string, price: number) => {
        setFormData(prev => {
            const existing = prev.storePrices.find(sp => sp.storeId === storeId);
            let newStorePrices;
            if (existing) {
                newStorePrices = prev.storePrices.map(sp =>
                    sp.storeId === storeId ? { ...sp, price } : sp
                );
            } else {
                newStorePrices = [...prev.storePrices, { storeId, price }];
            }
            return { ...prev, storePrices: newStorePrices };
        });
    };

    const handleStoreWholesalePriceChange = (storeId: string, price: number) => {
        setFormData(prev => {
            const existing = prev.storeWholesalePrices.find(sp => sp.storeId === storeId);
            let newStoreWholesalePrices;
            if (existing) {
                newStoreWholesalePrices = prev.storeWholesalePrices.map(sp =>
                    sp.storeId === storeId ? { ...sp, price } : sp
                );
            } else {
                newStoreWholesalePrices = [...prev.storeWholesalePrices, { storeId, price }];
            }
            return { ...prev, storeWholesalePrices: newStoreWholesalePrices };
        });
    };

    const handleRecalculateStorePrices = async () => {
        if (formData.sellingPrice <= 0) {
            showNotification("先に標準販売価格を入力してください。", "error");
            return;
        }
        if (!await confirmDialog("販売先マスターの価格ルールを使って、すべての販売先別価格を再計算しますか？\n手入力した販売先別価格も置き換わります。", { confirmLabel: "再計算する", tone: "danger" })) return;

        const recalculated = recalculateStorePrices(formData.sellingPrice, activeRetailStores);
        setFormData(prev => ({ ...prev, ...recalculated }));
        showNotification("販売先別価格を再計算しました。保存すると反映されます。", "info");
    };

    return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200">
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={initialData ? "商品編集" : "新規商品登録"} className="bg-white rounded-t-2xl sm:rounded-2xl shadow-xl w-full sm:max-w-4xl max-h-[95vh] sm:max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200">
                <div className="flex items-center justify-between p-6 border-b border-slate-100 bg-white">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-50 text-[#1e3a8a] rounded-lg">
                            <Box className="w-5 h-5" />
                        </div>
                        <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                            {initialData ? "商品編集" : "新規商品登録"}
                        </h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="商品モーダルを閉じる"
                        className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 p-2 rounded-full transition-colors"
                    >
                        <X className="w-5 h-5" aria-hidden="true" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto">
                    {/* Tab Navigation */}
                    <div className="flex border-b border-slate-100 px-4 sm:px-6 sticky top-0 bg-white z-10 overflow-x-auto">
                        {(['basic', 'ec', 'marketing', 'history'] as const).map((tab) => (
                            <button
                                key={tab}
                                type="button"
                                onClick={() => setActiveTab(tab)}
                                className={`px-4 sm:px-6 py-4 text-sm font-bold transition-all relative whitespace-nowrap shrink-0 ${activeTab === tab ? "text-[#1e3a8a]" : "text-slate-400 hover:text-slate-600"}`}
                            >
                                {tab === 'basic' && "基本・価格"}
                                {tab === 'ec' && "詳細・EC連携"}
                                {tab === 'marketing' && (
                                    <span className="flex items-center gap-1.5">
                                        マーケ支援
                                        <Sparkles className="w-3.5 h-3.5 text-pink-500" />
                                    </span>
                                )}
                                {tab === 'history' && "在庫履歴"}
                                {activeTab === tab && (
                                    <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#1e3a8a] animate-in fade-in slide-in-from-bottom-1" />
                                )}
                            </button>
                        ))}
                    </div>

                    <div className="p-6">
                        <form id="product-form" onSubmit={handleSubmit} className="space-y-6">

                            {activeTab === 'basic' && (
                                <div className="space-y-6 animate-in fade-in duration-300">
                                    {/* Image Upload Area */}
                                    <div className="space-y-2">
                                        <label className="text-sm font-semibold text-slate-700 block text-xs uppercase tracking-wider">商品画像</label>
                                        <div
                                            onClick={() => fileInputRef.current?.click()}
                                            className="w-full h-48 border-2 border-dashed border-slate-300 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:bg-slate-50 hover:border-blue-400 transition-all overflow-hidden relative group"
                                        >
                                            {imagePreview ? (
                                                <>
                                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                                    <img src={imagePreview} alt="Preview" className="w-full h-full object-cover" />
                                                    <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <p className="text-white text-sm font-medium flex items-center gap-2">
                                                            <UploadCloud className="w-4 h-4" /> 画像を変更
                                                        </p>
                                                    </div>
                                                </>
                                            ) : (
                                                <div className="flex flex-col items-center text-slate-400 p-4 text-center">
                                                    <ImageIcon className="w-10 h-10 mb-3 text-slate-300" />
                                                    <p className="text-sm font-medium text-slate-600">クリックして画像をアップロード</p>
                                                    <p className="text-xs mt-1">JPEG, PNG, HEIC等 (自動で圧縮されます)</p>
                                                </div>
                                            )}
                                            <input
                                                type="file"
                                                ref={fileInputRef}
                                                onChange={handleImageChange}
                                                accept="image/*,.heic,.heif"
                                                className="hidden"
                                            />
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block">商品名 <span className="text-red-500">*</span></label>
                                            <input
                                                type="text"
                                                required
                                                value={formData.name}
                                                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white"
                                                placeholder="例: 宇土の恵み 焼き海苔"
                                            />
                                            <label className="block text-sm font-semibold text-slate-700 mt-3">
                                                よみがな（五十音順・検索用）
                                                <input value={formData.nameKana} onChange={e => setFormData({ ...formData, nameKana: e.target.value })}
                                                    placeholder="例: うとのめぐみ やきのり" className="mt-1 w-full px-4 py-2.5 border border-slate-300 rounded-lg" />
                                            </label>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block">タイプ・容器・重量</label>
                                            <input
                                                type="text"
                                                value={formData.variantName}
                                                onChange={(e) => setFormData({ ...formData, variantName: e.target.value })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white"
                                                placeholder="例: メガボトル, クラフト, 100g"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block">ブランド <span className="text-red-500">*</span></label>
                                            <select
                                                required
                                                value={formData.brandId}
                                                onChange={(e) => setFormData({ ...formData, brandId: e.target.value })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white cursor-pointer"
                                            >
                                                <option value="" disabled>ブランドを選択</option>
                                                {brands.filter(b => !b.isTrashed).map((brand) => (
                                                    <option key={brand.id} value={brand.id}>
                                                        {brand.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </div>

                                        <div className="space-y-2 md:col-span-2 rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                                            <div className="flex flex-wrap items-center justify-between gap-2">
                                                <label className="text-sm font-bold text-slate-800">
                                                    仕入先・生産者 <span className="text-red-500">*</span>
                                                </label>
                                                <a href="/suppliers" target="_blank" rel="noreferrer" className="text-xs font-bold text-blue-700 hover:underline">
                                                    仕入先マスターを開く
                                                </a>
                                            </div>
                                            <select
                                                required
                                                value={formData.supplierId}
                                                onChange={(e) => setFormData(prev => ({
                                                    ...prev,
                                                    supplierId: e.target.value,
                                                    producerId: e.target.value,
                                                }))}
                                                className="w-full px-4 py-2.5 border border-blue-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 bg-white cursor-pointer"
                                            >
                                                <option value="">仕入先・生産者を選択してください</option>
                                                {activeSuppliers.map((supplier) => (
                                                    <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                                                ))}
                                            </select>
                                            <p className="text-xs leading-relaxed text-slate-500">
                                                この商品を仕入れる相手です。新規登録時に自動選択されないため、必ず内容を確認して選択してください。
                                            </p>
                                            {activeSuppliers.length === 0 && (
                                                <p className="text-xs font-bold text-amber-700">先に仕入先マスターで業者を登録してください。</p>
                                            )}
                                        </div>

                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block text-xs uppercase tracking-wider">JANコード (13桁)</label>
                                            <input
                                                type="text"
                                                value={formData.janCode}
                                                onChange={(e) => setFormData({ ...formData, janCode: e.target.value })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white"
                                                placeholder="49XXXXXXXXXXX"
                                            />
                                        </div>

                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block">仕入原価（税込） <span className="text-red-500">*</span></label>
                                            <NumberInput
                                                required
                                                min={0}
                                                value={formData.costPrice}
                                                onChange={(val) => setFormData({ ...formData, costPrice: val ?? 0 })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white text-right"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block">標準販売価格（税込） <span className="text-red-500">*</span></label>
                                            <NumberInput
                                                required
                                                min={0}
                                                value={formData.sellingPrice}
                                                onChange={(val) => handleSellingPriceChange(val ?? 0)}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white text-right"
                                            />
                                            <p className="text-[11px] leading-relaxed text-slate-400">
                                                変更しても、手入力済みの販売先別価格は上書きしません。
                                            </p>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block text-xs uppercase tracking-wider">税区分</label>
                                            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
                                                {(['reduced', 'standard'] as const).map((rate) => (
                                                    <button
                                                        key={rate}
                                                        type="button"
                                                        onClick={() => setFormData({ ...formData, taxRate: rate })}
                                                        className={`py-2 text-xs font-bold rounded-lg transition-all ${formData.taxRate === rate ? 'bg-white text-[#1e3a8a] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                                                    >
                                                        {rate === 'reduced' ? '軽減税率 (8%)' : '標準税率 (10%)'}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-slate-700 block">在庫 <span className="text-red-500">*</span></label>
                                            <NumberInput
                                                required
                                                min={0}
                                                value={formData.stock}
                                                onChange={(val) => setFormData({ ...formData, stock: val ?? 0 })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/20 focus:border-[#1e3a8a] transition-all bg-slate-50 focus:bg-white text-right font-bold"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-sm font-semibold text-amber-700 block flex items-center gap-1.5">
                                                <AlertTriangle className="w-3.5 h-3.5" /> 在庫しきい値
                                            </label>
                                            <NumberInput
                                                value={formData.alertThreshold}
                                                onChange={(val) => setFormData({ ...formData, alertThreshold: val ?? 0 })}
                                                className="w-full px-4 py-2.5 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all bg-amber-50/30 text-right"
                                            />
                                        </div>
                                    </div>

                                    {/* MQ Accounting Folding UI */}
                                    <div className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden transition-all shadow-sm">
                                        <button
                                            type="button"
                                            onClick={() => setIsMqExpanded(!isMqExpanded)}
                                            className="w-full px-6 py-4 flex items-center justify-between bg-slate-100 hover:bg-slate-150 transition-colors text-left"
                                        >
                                            <div className="flex items-center gap-2">
                                                <Sparkles className="w-5 h-5 text-indigo-600" />
                                                <div>
                                                    <span className="font-bold text-slate-800 text-sm block">MQ会計・付加価値構造設計 (プロ向け)</span>
                                                    <span className="text-slate-500 text-xs font-normal">時間あたりMQ・標準変動費を定義し、地域産業の利益率を高めます。</span>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {formData.isMqTarget && (
                                                    <span className="bg-indigo-100 text-indigo-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                                                        MQ分析対象
                                                    </span>
                                                )}
                                                <span className="text-slate-600 font-black text-lg transition-transform">{isMqExpanded ? "−" : "＋"}</span>
                                            </div>
                                        </button>

                                        {isMqExpanded && (
                                            <div className="p-6 space-y-6 border-t border-slate-200 bg-white animate-in slide-in-from-top-2 duration-200">
                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                    <div className="space-y-2">
                                                        <label className="text-xs font-bold text-slate-700 block">商品カテゴリー</label>
                                                        <select
                                                            value={formData.productCategory}
                                                            onChange={(e) => setFormData({ ...formData, productCategory: e.target.value })}
                                                            className="w-full px-4 py-2 border border-slate-300 rounded-lg text-sm bg-slate-50 focus:bg-white"
                                                        >
                                                            <option value="加工品">加工品</option>
                                                            <option value="特産品">特産品</option>
                                                            <option value="青果・一次産品">青果・一次産品</option>
                                                            <option value="原材料">原材料</option>
                                                            <option value="その他">その他</option>
                                                        </select>
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="text-xs font-bold text-slate-700 block">分析上の仕入先・生産者</label>
                                                        <div className="w-full px-4 py-2 border border-slate-200 rounded-lg text-sm bg-slate-50 text-slate-700">
                                                            {activeSuppliers.find(supplier => supplier.id === formData.supplierId)?.name || "基本情報で選択してください"}
                                                        </div>
                                                        <p className="text-[10px] text-slate-500">基本情報の「仕入先・生産者」と共通です。</p>
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-between bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                                                    <div>
                                                        <span className="text-xs font-bold text-slate-700 block">MQ分析の対象に含める</span>
                                                        <span className="text-slate-500 text-[10px]">この商品の売上と工数を経営ダッシュボードのMQ分析に連携します。</span>
                                                    </div>
                                                    <input
                                                        type="checkbox"
                                                        checked={formData.isMqTarget}
                                                        onChange={(e) => setFormData({ ...formData, isMqTarget: e.target.checked })}
                                                        className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                    />
                                                </div>

                                                <div className="bg-indigo-50/40 p-4 rounded-xl border border-indigo-100 flex items-center justify-between">
                                                    <span className="text-xs text-indigo-900 font-medium">基本情報から標準価格・標準変動費を反映しますか？</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setFormData(prev => ({
                                                                ...prev,
                                                                standardSellingPrice: prev.sellingPrice,
                                                                standardVariableCost: prev.costPrice
                                                            }));
                                                            showNotification("基本情報からコピーしました", "info");
                                                        }}
                                                        className="px-3 py-1.5 bg-white border border-indigo-200 hover:bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg transition-colors shadow-sm"
                                                    >
                                                        価格設定からコピー
                                                    </button>
                                                </div>

                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                    <div className="space-y-2">
                                                        <label className="text-xs font-bold text-slate-700 block">標準販売価格 (S) (円)</label>
                                                        <NumberInput
                                                            min={0}
                                                            value={formData.standardSellingPrice}
                                                            onChange={(val) => setFormData({ ...formData, standardSellingPrice: val ?? 0 })}
                                                            className="w-full px-4 py-2 border border-slate-300 rounded-lg text-right text-sm"
                                                        />
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="text-xs font-bold text-slate-700 block">標準変動費 (V) (円)</label>
                                                        <NumberInput
                                                            min={0}
                                                            value={formData.standardVariableCost}
                                                            onChange={(val) => setFormData({ ...formData, standardVariableCost: val ?? 0 })}
                                                            className="w-full px-4 py-2 border border-slate-300 rounded-lg text-right text-sm"
                                                        />
                                                    </div>

                                                    <div className="space-y-2">
                                                        <label className="text-xs font-bold text-slate-700 block">標準製造工数 (分)</label>
                                                        <NumberInput
                                                            min={0}
                                                            value={formData.standardWorkMinutes}
                                                            onChange={(val) => setFormData({ ...formData, standardWorkMinutes: val ?? 0 })}
                                                            className="w-full px-4 py-2 border border-slate-300 rounded-lg text-right text-sm font-bold text-indigo-600 bg-indigo-50/20"
                                                        />
                                                    </div>
                                                </div>

                                                {/* Calculated Preview Panel */}
                                                {(() => {
                                                    const s = formData.standardSellingPrice;
                                                    const v = formData.standardVariableCost;
                                                    const min = formData.standardWorkMinutes;
                                                    const mq = s - v;
                                                    const mqRate = s > 0 ? parseFloat(((mq / s) * 100).toFixed(1)) : 0;
                                                    const mqPerHour = min > 0 ? Math.round(mq / (min / 60)) : 0;

                                                    return (
                                                        <div className="bg-slate-900 text-white p-5 rounded-2xl border border-slate-800 space-y-4 shadow-inner">
                                                            <span className="text-[10px] font-black tracking-widest text-slate-400 uppercase block">
                                                                リアルタイム付加価値シミュレーション (MQ)
                                                            </span>
                                                            <div className="grid grid-cols-3 gap-2 text-center">
                                                                <div className="bg-slate-800/80 p-3 rounded-xl">
                                                                    <span className="text-[10px] text-slate-400 block mb-0.5">標準個別MQ (M)</span>
                                                                    <span className="text-base font-black text-emerald-400">
                                                                        ¥{mq.toLocaleString()}
                                                                    </span>
                                                                </div>
                                                                <div className="bg-slate-800/80 p-3 rounded-xl">
                                                                    <span className="text-[10px] text-slate-400 block mb-0.5">標準MQ率 (q)</span>
                                                                    <span className="text-base font-black text-cyan-400">
                                                                        {mqRate}%
                                                                    </span>
                                                                </div>
                                                                <div className="bg-slate-800/80 p-3 rounded-xl">
                                                                    <span className="text-[10px] text-slate-400 block mb-0.5">時間あたりMQ</span>
                                                                    <span className="text-base font-black text-pink-400">
                                                                        ¥{mqPerHour.toLocaleString()}/h
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <p className="text-[10px] text-slate-400 italic leading-relaxed text-center">
                                                                ※ 目安: 時給¥1,200換算に対して、時間あたりMQがどれだけ回収できているかを評価します。
                                                            </p>
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                        )}
                                    </div>

                                    {/* Store-specific pricing */}
                                    <div className="space-y-4 pt-4 border-t border-slate-100">
                                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                            <div>
                                                <div className="flex items-center gap-2">
                                                    <Store className="w-4 h-4 text-blue-600" />
                                                    <h3 className="text-sm font-black text-slate-800">販売先別の価格設定（税込）</h3>
                                                </div>
                                                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                                                    「販売価格」は売上入力、「卸請求単価」は見積書・請求書に使用します。販売先区分に応じて主に使う項目を強調しています。
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={handleRecalculateStorePrices}
                                                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-blue-700 bg-blue-50 border border-blue-100 rounded-lg hover:bg-blue-100 transition-colors"
                                            >
                                                <RefreshCw className="w-3.5 h-3.5" />
                                                店舗ルールから再計算
                                            </button>
                                        </div>

                                        {activeRetailStores.length === 0 ? (
                                            <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-sm text-slate-500">
                                                販売先が登録されていません。販売店舗・事業者管理で登録してください。
                                            </div>
                                        ) : (
                                            <div className="space-y-2">
                                                <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_140px_140px] gap-3 px-3 text-[10px] font-black uppercase tracking-wider text-slate-400">
                                                    <span>販売先</span>
                                                    <span className="text-right">販売価格</span>
                                                    <span className="text-right">卸請求単価</span>
                                                </div>
                                                {activeRetailStores.map(store => {
                                                    const storePrice = formData.storePrices.find(sp => sp.storeId === store.id)?.price || 0;
                                                    const wholesalePrice = formData.storeWholesalePrices.find(sp => sp.storeId === store.id)?.price || 0;
                                                    const isWholesale = store.type === 'B';
                                                    const typeLabel = store.type === 'B' ? '卸販売' : store.type === 'C' ? '直営' : '委託販売';
                                                    return (
                                                        <div key={store.id} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px_140px] gap-3 items-center p-3 bg-slate-50 rounded-xl border border-slate-100">
                                                            <div className="min-w-0">
                                                                <div className="font-bold text-sm text-slate-700 truncate">{store.name}</div>
                                                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${isWholesale ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>{typeLabel}</span>
                                                                    <span className="text-[10px] text-slate-400">
                                                                        {isWholesale ? `卸売率 ${store.wholesaleRate ?? 60}%` : `価格補正 ${store.pricingRule ?? 0}%`}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <label className={`space-y-1 ${isWholesale ? 'opacity-70' : ''}`}>
                                                                <span className="sm:hidden text-[10px] font-bold text-slate-500">販売価格</span>
                                                                <NumberInput
                                                                    value={storePrice}
                                                                    onChange={(val) => handleStorePriceChange(store.id, val ?? 0)}
                                                                    className={`w-full px-3 py-2 text-sm text-right border rounded-lg focus:ring-2 ${isWholesale ? 'border-slate-200 bg-white' : 'border-blue-200 bg-blue-50/40 focus:ring-blue-500/10'}`}
                                                                    placeholder="販売価格"
                                                                />
                                                            </label>
                                                            <label className={`space-y-1 ${isWholesale ? '' : 'opacity-70'}`}>
                                                                <span className="sm:hidden text-[10px] font-bold text-slate-500">卸請求単価</span>
                                                                <NumberInput
                                                                    value={wholesalePrice}
                                                                    onChange={(val) => handleStoreWholesalePriceChange(store.id, val ?? 0)}
                                                                    className={`w-full px-3 py-2 text-sm text-right border rounded-lg focus:ring-2 ${isWholesale ? 'border-purple-200 bg-purple-50/50 focus:ring-purple-500/10' : 'border-slate-200 bg-white'}`}
                                                                    placeholder="卸請求単価"
                                                                />
                                                            </label>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                        <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-100 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
                                            <Tag className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                            標準販売価格を変更しても既存の販売先別価格は保持されます。すべて更新するときだけ「店舗ルールから再計算」を使用してください。
                                        </div>
                                    </div>

                                    {/* Story Section */}
                                    <div className="space-y-3 pt-4 border-t border-slate-100">
                                        <div className="flex justify-between items-center">
                                            <label className="text-sm font-bold text-slate-700">商品ストーリー / 紹介文</label>
                                            <div className="flex gap-2">
                                                <button type="button" onClick={handleApplyBrandBranding}
                                                    className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2.5 py-1.5 rounded-lg hover:bg-blue-100 border border-blue-100 transition-colors">
                                                    ブランド同期
                                                </button>
                                                <button type="button" onClick={handleGenerateStory} disabled={isGeneratingStory}
                                                    className="text-[10px] font-bold text-purple-600 bg-purple-50 px-2.5 py-1.5 rounded-lg hover:bg-purple-100 border border-purple-100 transition-colors disabled:opacity-50">
                                                    {isGeneratingStory ? "生成中..." : "AI生成"}
                                                </button>
                                            </div>
                                        </div>
                                        <textarea
                                            rows={4}
                                            value={formData.story}
                                            onChange={(e) => setFormData({ ...formData, story: e.target.value })}
                                            className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/10 bg-slate-50 focus:bg-white text-sm leading-relaxed transition-all resize-none"
                                            placeholder="生産者の想いや、地域の背景などを物語として記録します..."
                                        />
                                        <AIPromptDisplay
                                            prompt={generateStoryPrompt({
                                                name: formData.name,
                                                brand: brands.find(b => b.id === formData.brandId)?.name || "",
                                                features: formData.story
                                            })}
                                        />
                                    </div>

                                    {/* BOM Selection */}
                                    <div className="space-y-3 pt-4 border-t border-slate-100">
                                        <div className="flex items-center justify-between">
                                            <label className="text-sm font-bold text-slate-700 flex items-center gap-2">
                                                <Layers className="w-4 h-4 text-orange-500" />
                                                セット商品（複数構成）
                                            </label>
                                            <input
                                                type="checkbox"
                                                checked={formData.isComposite}
                                                onChange={(e) => setFormData({ ...formData, isComposite: e.target.checked })}
                                                className="w-4 h-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                                            />
                                        </div>
                                        {formData.isComposite && (
                                            <div className="space-y-3 bg-orange-50/30 p-4 rounded-2xl border border-orange-100">
                                                {formData.components.map((comp, idx) => (
                                                    <div key={idx} className="flex gap-2 items-center">
                                                        <select
                                                            value={comp.productId}
                                                            onChange={(e) => {
                                                                const next = [...formData.components];
                                                                next[idx].productId = e.target.value;
                                                                setFormData({ ...formData, components: next });
                                                            }}
                                                            className="flex-1 text-xs border border-slate-300 rounded-lg p-2 bg-white"
                                                        >
                                                            <option value="">商品を選択</option>
                                                            {sortedProductsForBOM.filter(p => p.id !== initialData?.id).map(p => (
                                                                <option key={p.id} value={p.id}>
                                                                    {p.name} {p.variantName ? `(${p.variantName})` : ""}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        <NumberInput
                                                            value={comp.quantity}
                                                            onChange={(val) => {
                                                                const next = [...formData.components];
                                                                next[idx].quantity = val ?? 0;
                                                                setFormData({ ...formData, components: next });
                                                            }}
                                                            className="w-16 text-xs border border-slate-300 rounded-lg p-2 text-right"
                                                        />
                                                        <button onClick={() => setFormData({ ...formData, components: formData.components.filter((_, i) => i !== idx) })}
                                                            className="p-2 text-slate-400 hover:text-red-500"><X className="w-4 h-4" /></button>
                                                    </div>
                                                ))}
                                                <button type="button" onClick={() => setFormData({ ...formData, components: [...formData.components, { productId: "", quantity: 1 }] })}
                                                    className="w-full py-2 bg-white border border-dashed border-orange-200 text-orange-600 font-bold text-[11px] rounded-lg hover:bg-orange-50 mr-2 transition-colors">
                                                    + 構成商品を追加
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {activeTab === 'ec' && (
                                <div className="space-y-6 animate-in fade-in duration-300">
                                    <div className="bg-slate-50 p-6 rounded-2xl border border-slate-100 space-y-6">
                                        <div className="space-y-2">
                                            <label className="text-[11px] font-black text-slate-400 uppercase tracking-widest">商品内容（説明文）</label>
                                            <textarea rows={4} value={formData.productContent} onChange={(e) => setFormData({ ...formData, productContent: e.target.value })}
                                                className="w-full p-4 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#1e3a8a]/10" placeholder="ECサイト向けの詳細説明..." />
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">原材料</label>
                                                <input type="text" value={formData.ingredients} onChange={(e) => setFormData({ ...formData, ingredients: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl" placeholder="例: 海苔、醤油..." />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">内容量</label>
                                                <input type="text" value={formData.amount} onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl" placeholder="例: 100g, 50枚..." />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">保存方法</label>
                                                <input type="text" value={formData.storageMethod} onChange={(e) => setFormData({ ...formData, storageMethod: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl" placeholder="例: 冷暗所..." />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">賞味期限</label>
                                                <input type="text" value={formData.shelfLife} onChange={(e) => setFormData({ ...formData, shelfLife: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl" placeholder="例: 1年..." />
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">配送方法</label>
                                                <select value={formData.shippingMethod} onChange={(e) => setFormData({ ...formData, shippingMethod: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl bg-white">
                                                    <option value="">配送方法を選択</option>
                                                    <option value="Standard">通常便</option>
                                                    <option value="Chilled">冷蔵便</option>
                                                    <option value="Frozen">冷凍便</option>
                                                    <option value="Post">ポスト投函</option>
                                                </select>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">注意点</label>
                                                <input type="text" value={formData.precautions} onChange={(e) => setFormData({ ...formData, precautions: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl" placeholder="例: アレルギー..." />
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[11px] font-bold text-slate-700">サイズ情報 (mm)</label>
                                            <div className="grid grid-cols-3 gap-3">
                                                {(['height', 'width', 'depth'] as const).map(dim => (
                                                    <NumberInput key={dim} placeholder={dim === 'height' ? '縦' : dim === 'width' ? '横' : '奥'}
                                                        value={formData.dimensions[dim]}
                                                        onChange={(val) => setFormData({ ...formData, dimensions: { ...formData.dimensions, [dim]: val ?? 0 } })}
                                                        className="p-3 text-sm border border-slate-200 rounded-xl" />
                                                ))}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Amazon Settings Section */}
                                    <div className="bg-amber-50/50 p-6 rounded-2xl border border-amber-100 space-y-4 shadow-sm mt-6">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-xs font-black text-amber-700 uppercase tracking-widest flex items-center gap-2">
                                                <Store className="w-3.5 h-3.5" /> Amazon 販売連携
                                            </h3>
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <span className="text-[10px] font-bold text-amber-600">在庫同期を有効にする</span>
                                                <div className="relative inline-flex items-center">
                                                    <input
                                                        type="checkbox"
                                                        checked={formData.amazonSyncEnabled}
                                                        onChange={(e) => setFormData({ ...formData, amazonSyncEnabled: e.target.checked })}
                                                        className="sr-only peer"
                                                    />
                                                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
                                                </div>
                                            </label>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">Amazon ASIN</label>
                                                <input
                                                    type="text"
                                                    value={formData.amazonAsin}
                                                    onChange={(e) => setFormData({ ...formData, amazonAsin: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500/20"
                                                    placeholder="B00XXXXXXX"
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">Amazon SKU</label>
                                                <input
                                                    type="text"
                                                    value={formData.amazonSku}
                                                    onChange={(e) => setFormData({ ...formData, amazonSku: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-amber-500/20"
                                                    placeholder="UT-SEA-WEED-01"
                                                />
                                            </div>
                                        </div>
                                        <p className="text-[10px] text-amber-700/70 italic">※ ASINとSKUを設定すると、Amazon在庫との自動同期が可能になります。</p>
                                    </div>

                                    {/* Shopify Settings Section */}
                                    <div className="bg-blue-50/50 p-6 rounded-2xl border border-blue-100 space-y-4 shadow-sm mt-6">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-xs font-black text-blue-700 uppercase tracking-widest flex items-center gap-2">
                                                <Store className="w-3.5 h-3.5" /> Shopify 販売連携
                                            </h3>
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <span className="text-[10px] font-bold text-blue-600">在庫同期を有効にする</span>
                                                <div className="relative inline-flex items-center">
                                                    <input
                                                        type="checkbox"
                                                        checked={formData.shopifySyncEnabled}
                                                        onChange={(e) => setFormData({ ...formData, shopifySyncEnabled: e.target.checked })}
                                                        className="sr-only peer"
                                                    />
                                                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-blue-500"></div>
                                                </div>
                                            </label>
                                        </div>
                                        <div className="grid grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">Shopify 商品ID</label>
                                                <input
                                                    type="text"
                                                    value={formData.shopifyProductId}
                                                    onChange={(e) => setFormData({ ...formData, shopifyProductId: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20"
                                                    placeholder="gid://shopify/Product/..."
                                                />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[11px] font-bold text-slate-700">Shopify バリアントID (複数ある場合はカンマ区切り)</label>
                                                <input
                                                    type="text"
                                                    value={formData.shopifyVariantId}
                                                    onChange={(e) => setFormData({ ...formData, shopifyVariantId: e.target.value })}
                                                    className="w-full p-3 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500/20"
                                                    placeholder="例: 51331791487272, 51348513653032"
                                                />
                                            </div>
                                        </div>
                                        <p className="text-[10px] text-blue-700/70 italic">※ 商品IDとバリアントIDを設定すると、Shopify在庫との自動同期が可能になります。</p>
                                    </div>

                                    {/* Square Settings Section */}
                                    <div className="bg-purple-50/50 p-6 rounded-2xl border border-purple-100 space-y-4 shadow-sm mt-6">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-xs font-black text-purple-700 uppercase tracking-widest flex items-center gap-2">
                                                <Store className="w-3.5 h-3.5" /> Square 販売連携 (直営)
                                            </h3>
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <span className="text-[10px] font-bold text-purple-600">在庫同期を有効にする</span>
                                                <div className="relative inline-flex items-center">
                                                    <input
                                                        type="checkbox"
                                                        checked={formData.squareSyncEnabled}
                                                        onChange={(e) => setFormData({ ...formData, squareSyncEnabled: e.target.checked })}
                                                        className="sr-only peer"
                                                    />
                                                    <div className="w-9 h-5 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-500"></div>
                                                </div>
                                            </label>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[11px] font-bold text-slate-700">Square バリアントID (Catalog Object ID)</label>
                                            <input
                                                type="text"
                                                value={formData.squareVariantId}
                                                onChange={(e) => setFormData({ ...formData, squareVariantId: e.target.value })}
                                                className="w-full p-3 text-sm border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500/20"
                                                placeholder="例: I74Y4QW3W37J6YJ2B657P76R"
                                            />
                                        </div>
                                        <p className="text-[10px] text-purple-700/70 italic">※ SquareのカタログオブジェクトID（アイテムバリエーションID）を設定すると、自動同期が有効になります。JANコードが一致する場合は同期実行時に自動で紐付けを試みます。</p>
                                    </div>
                                </div>
                            )}

                            {activeTab === 'marketing' && (
                                <div className="space-y-8 animate-in fade-in duration-300">
                                    {/* Instagram Copy Section */}
                                    <div className="space-y-4">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-yellow-400 via-pink-500 to-purple-600 flex items-center justify-center text-white">
                                                    <Instagram className="w-5 h-5" />
                                                </div>
                                                <h3 className="font-bold text-slate-800">Instagram 投稿文生成</h3>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleGenerateMarketing('social')}
                                                disabled={isGeneratingMarketing}
                                                className="text-xs font-bold text-white bg-[#1e3a8a] px-4 py-2 rounded-xl hover:bg-blue-800 transition-all flex items-center gap-2 disabled:opacity-50"
                                            >
                                                <Sparkles className="w-3.5 h-3.5" />
                                                投稿文を生成
                                            </button>
                                        </div>
                                        <AIPromptDisplay
                                            prompt={generateCopyPrompt({
                                                mode: 'social',
                                                name: formData.name,
                                                brand: brands.find(b => b.id === formData.brandId)?.name || "",
                                                story: formData.story,
                                                producerStory: formData.producerStory,
                                            })}
                                        />

                                        <div className="relative group">
                                            <textarea
                                                rows={8}
                                                readOnly
                                                value={instaCopy}
                                                className="w-full p-5 text-sm border border-slate-200 rounded-2xl bg-slate-50 leading-relaxed font-medium text-slate-700 focus:bg-white transition-colors"
                                                placeholder="AIがInstagram向けの温かいストーリー投稿文を提案します..."
                                            />
                                            {instaCopy && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopyText(instaCopy, "投稿文をコピーしました")}
                                                    className="absolute top-4 right-4 p-2 bg-white/80 backdrop-blur border border-slate-200 rounded-lg shadow-sm hover:bg-white transition-all text-slate-500 hover:text-[#1e3a8a]"
                                                >
                                                    <Copy className="w-4 h-4" />
                                                </button>
                                            )}
                                        </div>
                                        <p className="text-[10px] text-slate-400 text-center italic">「生産者の想い」や「ストーリー」を詳しく入力するほど、より感動的な文章になります。</p>
                                    </div>

                                    {/* Image Scene Prompt Section */}
                                    <div className="space-y-4 pt-4 border-t border-slate-100">
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-2">
                                                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                                                    <Camera className="w-5 h-5" />
                                                </div>
                                                <h3 className="font-bold text-slate-800">撮影・画像構成案</h3>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleGenerateMarketing('image-prompt')}
                                                disabled={isGeneratingMarketing}
                                                className="text-xs font-bold text-emerald-700 bg-emerald-50 px-4 py-2 rounded-xl hover:bg-emerald-100 border border-emerald-100 transition-all flex items-center gap-2 disabled:opacity-50"
                                            >
                                                <Camera className="w-3.5 h-3.5" />
                                                シーン案を生成
                                            </button>
                                        </div>
                                        <AIPromptDisplay
                                            prompt={generateCopyPrompt({
                                                mode: 'image-prompt',
                                                name: formData.name,
                                                brand: brands.find(b => b.id === formData.brandId)?.name || "",
                                                story: formData.story,
                                                producerStory: formData.producerStory,
                                            })}
                                        />

                                        <div className="relative group">
                                            <div className="w-full p-5 text-sm border border-slate-200 rounded-2xl bg-emerald-50/20 italic text-emerald-800 leading-relaxed min-h-[100px]">
                                                {imagePrompt || "Instagram映えする商品のコーディネートや、撮影の構図案を生成します。そのままAI画像生成に使用することも可能です。"}
                                            </div>
                                            {imagePrompt && (
                                                <div className="mt-4 flex gap-3">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleCopyText(imagePrompt, "プロンプトをコピーしました")}
                                                        className="flex-1 py-2 text-xs font-bold text-emerald-700 bg-white border border-emerald-200 rounded-lg shadow-sm hover:bg-emerald-50 transition-all flex items-center justify-center gap-2"
                                                    >
                                                        <Copy className="w-3.5 h-3.5" /> プロンプトをコピー
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            showNotification("AIアシスタントにチャットで画像生成を依頼してください", "info");
                                                        }}
                                                        className="flex-1 py-2 text-xs font-bold text-white bg-emerald-600 rounded-lg shadow-md hover:bg-emerald-700 transition-all flex items-center justify-center gap-2"
                                                    >
                                                        <MessageSquare className="w-3.5 h-3.5" /> AIに画像を依頼
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}

                        </form>
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 sm:p-6 border-t border-slate-100 bg-slate-50/30">
                    <button
                        type="button"
                        onClick={handleCopyDetails}
                        className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#1e3a8a] bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-all shadow-sm"
                    >
                        {isCopying ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4 text-slate-400" />}
                        商品情報をコピー (EC用)
                    </button>
                    <div className="flex items-center justify-end gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-6 py-2.5 text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors"
                        >
                            キャンセル
                        </button>
                        <button
                            type="submit"
                            form="product-form"
                            disabled={isUploading}
                            className="flex items-center gap-2 px-8 py-2.5 text-sm font-black text-white bg-[#1e3a8a] rounded-xl hover:bg-blue-800 disabled:opacity-50 transition-all shadow-lg shadow-blue-900/10 active:scale-95"
                        >
                            <Save className="w-4 h-4" />
                            {isUploading ? "保存中..." : "保存する"}
                        </button>
                    </div>
                </div>
            </div >
        </div >
    );
}
