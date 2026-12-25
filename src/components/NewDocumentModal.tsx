"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import {
    Plus, X, Receipt, FileText, Store, Users, UserCircle, Link2, ClipboardList
} from "lucide-react";
import { useStore, IssuedDocument, SpotRecipient, InvoiceItem, InvoiceAdjustment } from "@/lib/store";
import { DocumentPreviewModal } from "@/components/DocumentPreviewModal";
import { SpotRecipientInput } from "@/components/SpotRecipientInput";
import { InvoiceEditor } from "@/components/InvoiceEditor";
import { NumberInput } from "@/components/NumberInput";
import { showNotification } from "@/lib/notifications";
import { japanDate } from "@/lib/businessDate";
import { useDialogA11y } from "@/lib/useDialogA11y";

const BRAND = "#b27f79";
const BRAND_LIGHT = "#fdf5f5";

const today = () => {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
};
const year = new Date().getFullYear().toString();

interface NewDocumentModalProps {
    onClose: () => void;
    editingDoc?: IssuedDocument;
    initialTransactionId?: string;
}

export function NewDocumentModal({ onClose, editingDoc, initialTransactionId }: NewDocumentModalProps) {
    const { 
        retailStores, suppliers, saveIssuedDocument, updateIssuedDocument, updateRetailStore,
        generateDocNumber, updateSpotRecipient, transactions, sales, products, spotRecipients,
        companySettings
    } = useStore();

    const [docType, setDocType] = useState<IssuedDocument["type"]>(editingDoc?.type ?? "delivery_note");
    const [recipientType, setRecipientType] = useState<"store" | "supplier" | "spot">(editingDoc?.recipientType ?? "store");
    const [storeId, setStoreId] = useState(editingDoc?.storeId ?? "");
    const [supplierId, setSupplierId] = useState(editingDoc?.supplierId ?? "");
    const [spotRecipient, setSpotRecipient] = useState<SpotRecipient | null>(null);
    const [period, setPeriod] = useState(editingDoc?.period ?? japanDate().slice(0, 7));
    const [periodMode, setPeriodMode] = useState<"month" | "day">(editingDoc?.period.length === 10 ? "day" : "month");
    const [isSaving, setIsSaving] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    const [hidePrices, setHidePrices] = useState(editingDoc?.hidePrices ?? false);
    const [showTransferFeeNote, setShowTransferFeeNote] = useState(editingDoc?.showTransferFeeNote ?? true);
    const [bankAccountChoice, setBankAccountChoice] = useState<IssuedDocument['bankAccountChoice']>(editingDoc?.bankAccountChoice ?? 'account1');
    const [saveAsDefaultBankAccount, setSaveAsDefaultBankAccount] = useState(true);

    const selectedBankAccounts: ('account1' | 'account2' | 'account3')[] = useMemo(() => {
        if (!bankAccountChoice) return ['account1'];
        if (bankAccountChoice === 'all') {
            const accs: ('account1' | 'account2' | 'account3')[] = [];
            if (companySettings?.bankName) accs.push('account1');
            if (companySettings?.bankName2) accs.push('account2');
            if (accs.length === 0) accs.push('account1');
            return accs;
        }
        const parts = bankAccountChoice.split(',').map(s => s.trim());
        const valid = parts.filter((p): p is ('account1' | 'account2' | 'account3') => ['account1', 'account2', 'account3'].includes(p));
        return (valid.length > 0 ? valid : (['account1'] as ('account1' | 'account2' | 'account3')[])).slice(0, 2);
    }, [bankAccountChoice, companySettings]);

    const toggleAccount = (acc: 'account1' | 'account2' | 'account3') => {
        if (selectedBankAccounts.includes(acc)) {
            if (selectedBankAccounts.length <= 1) {
                showNotification("請求書には最低1つの振込先口座の指定が必要です。", "info");
                return;
            }
            const next = selectedBankAccounts.filter(a => a !== acc);
            setBankAccountChoice(next.join(',') as any);
        } else {
            if (selectedBankAccounts.length >= 2) {
                showNotification("振込先口座は最大2つまで指定可能です。", "info");
                return;
            }
            const next = [...selectedBankAccounts, acc];
            next.sort();
            setBankAccountChoice(next.join(',') as any);
        }
    };
    const [transactionId, setTransactionId] = useState(editingDoc?.transactionId ?? initialTransactionId ?? "");
    const [linkedConsignmentStoreId, setLinkedConsignmentStoreId] = useState(editingDoc?.linkedConsignmentStoreId ?? "");
    const [skipInventoryAdjustment, setSkipInventoryAdjustment] = useState(editingDoc?.skipInventoryAdjustment ?? !!editingDoc?.linkedConsignmentStoreId);
    const [attributeSalesToLinkedStore, setAttributeSalesToLinkedStore] = useState(editingDoc?.attributeSalesToLinkedStore ?? !!editingDoc?.linkedConsignmentStoreId);

    const recipientName = useMemo(() => {
        if (recipientType === "store") return retailStores.find(s => s.id === storeId)?.name ?? "";
        if (recipientType === "supplier") return suppliers.find(s => s.id === supplierId)?.name ?? "";
        return spotRecipient?.name ?? "";
    }, [recipientType, storeId, supplierId, spotRecipient, retailStores, suppliers]);

    const [invoiceItems, setInvoiceItems] = useState<InvoiceItem[]>(editingDoc?.details ?? []);
    const [invoiceAdjustments, setInvoiceAdjustments] = useState<InvoiceAdjustment[]>(editingDoc?.adjustments ?? []);
    const [taxRate, setTaxRate] = useState<8 | 10>((editingDoc?.taxRate as 8 | 10) ?? 8);
    const [taxType, setTaxType] = useState<'inclusive' | 'exclusive'>(editingDoc?.taxType ?? 'inclusive');
    const [finalAdjustment, setFinalAdjustment] = useState(editingDoc?.finalAdjustment ?? 0);
    const [totalAmountState, setTotalAmountState] = useState(editingDoc?.totalAmount ?? 0);
    const [paymentMethod, setPaymentMethod] = useState<IssuedDocument['paymentMethod']>(editingDoc?.paymentMethod ?? "現金");
    const [issuingDoc, setIssuingDoc] = useState<IssuedDocument | null>(null);

    const initializedKeyRef = useRef<string | null>(null);

    useEffect(() => {
        if (editingDoc?.spotRecipientId) {
            const spot = spotRecipients.find(r => r.id === editingDoc.spotRecipientId);
            if (spot && !spotRecipient) setSpotRecipient(spot);
        }
    }, [editingDoc, spotRecipients, spotRecipient]);

    useEffect(() => {
        if (editingDoc) return;
        if (recipientType === "store" && storeId) {
            const selected = retailStores.find(s => s.id === storeId);
            if (selected?.linkedConsignmentStoreId) {
                setLinkedConsignmentStoreId(selected.linkedConsignmentStoreId);
                setSkipInventoryAdjustment(true);
                setAttributeSalesToLinkedStore(true);
            } else {
                setLinkedConsignmentStoreId("");
                setSkipInventoryAdjustment(false);
                setAttributeSalesToLinkedStore(false);
            }
            if (selected?.defaultBankAccountId) {
                setBankAccountChoice(selected.defaultBankAccountId);
            }
        } else if (recipientType === "spot" && spotRecipient) {
            setLinkedConsignmentStoreId("");
            setSkipInventoryAdjustment(false);
            setAttributeSalesToLinkedStore(false);
            if (spotRecipient.defaultBankAccountId) {
                setBankAccountChoice(spotRecipient.defaultBankAccountId);
            }
        } else {
            setLinkedConsignmentStoreId("");
            setSkipInventoryAdjustment(false);
            setAttributeSalesToLinkedStore(false);
        }
    }, [recipientType, storeId, spotRecipient, retailStores, editingDoc]);

    useEffect(() => {
        if (editingDoc) return;

        if ((docType === "invoice" || docType === "delivery_note") && recipientName && period) {
            const initKey = `${docType}-${recipientType}-${storeId}-${supplierId}-${spotRecipient?.id || ""}-${period}`;
            if (initializedKeyRef.current === initKey) return;
            initializedKeyRef.current = initKey;

            if (recipientType === "spot") {
                setInvoiceItems([]);
                return;
            }

            const filtered = (sales || []).filter(s => {
                if (s.isTrashed) return false;
                const matchStore = recipientType === "store" ? s.storeId === storeId : true;
                const matchPeriod = period ? s.period.startsWith(period) : true;
                return matchStore && matchPeriod;
            });

            const map = new Map<string, InvoiceItem>();
            for (const sale of filtered) {
                for (const item of sale.items) {
                    const product = products.find(p => p.id === item.productId);
                    if (!product) continue;
                    
                    // 店舗関連情報の取得
                    const store = retailStores.find(s => s.id === storeId);

                    // 店舗別の最新の卸価格があるか確認
                    const wholesaleEntry = product.storeWholesalePrices?.find(sp => sp.storeId === storeId);
                    let currentWholesalePrice = (wholesaleEntry && wholesaleEntry.price > 0) ? wholesaleEntry.price : null;
                    
                    // フォールバック：個別の卸価格設定がない場合、店舗の卸売率から計算
                    if (!currentWholesalePrice && store && store.wholesaleRate) {
                        currentWholesalePrice = Math.round((product.sellingPrice || 0) * (store.wholesaleRate / 100));
                    }

                    // 適用する単価を決定（卸価格があれば優先、なければ売上時の価格）
                    const effectiveUnitPrice = currentWholesalePrice ?? item.priceAtSale;
                    const effectiveSubtotal = effectiveUnitPrice * item.quantity;

                    const key = item.productId;
                    if (map.has(key)) {
                        const existing = map.get(key)!;
                        existing.quantity += item.quantity;
                        existing.unitPrice = effectiveUnitPrice; // 単価は最新のものを維持
                        existing.subtotal = existing.quantity * effectiveUnitPrice;
                    } else {
                        map.set(key, {
                            id: crypto.randomUUID(),
                            productId: product.id,
                            label: product.name + (product.variantName ? ` (${product.variantName})` : ""),
                            quantity: item.quantity,
                            unitPrice: effectiveUnitPrice,
                            subtotal: effectiveSubtotal,
                        });
                    }
                }
            }
            setInvoiceItems(Array.from(map.values()));
        }
    }, [docType, recipientName, period, sales, products, editingDoc, recipientType, storeId, supplierId, spotRecipient, retailStores]);

    const canPreview = recipientName && period;

    const handleSave = async (status: "draft" | "issued") => {
        if (isSaving || !recipientName || !period) return;
        setIsSaving(true);
        try {
            const isSalesDocument = docType === "estimate" || docType === "invoice" || docType === "delivery_note";
            const totalAmount = (isSalesDocument || docType === "receipt") ? totalAmountState : 0;
            const payload = {
                type: docType,
                period,
                recipientType,
                storeId: recipientType === "store" ? storeId : undefined,
                supplierId: recipientType === "supplier" ? supplierId : undefined,
                spotRecipientId: recipientType === "spot" ? spotRecipient?.id : undefined,
                recipientName,
                totalAmount,
                taxRate: isSalesDocument ? taxRate : undefined,
                taxType: isSalesDocument ? taxType : undefined,
                details: isSalesDocument ? invoiceItems : undefined,
                adjustments: isSalesDocument ? invoiceAdjustments : undefined,
                finalAdjustment: isSalesDocument ? finalAdjustment : undefined,
                hidePrices: docType === "delivery_note" ? hidePrices : undefined,
                showTransferFeeNote: docType === "invoice" ? showTransferFeeNote : undefined,
                bankAccountChoice: (docType === "invoice" || docType === "payment_summary") ? bankAccountChoice : undefined,
                paymentMethod: docType === "receipt" ? paymentMethod : undefined,
                memo: editingDoc?.memo ?? "",
                transactionId: (isSalesDocument && transactionId) ? transactionId : undefined,
                linkedConsignmentStoreId: linkedConsignmentStoreId || undefined,
                skipInventoryAdjustment: skipInventoryAdjustment,
                attributeSalesToLinkedStore: attributeSalesToLinkedStore,
            };

            let savedDoc: IssuedDocument;
            const persistedStatus = editingDoc?.status === "issued" ? "issued" : "draft";

            if (editingDoc) {
                await updateIssuedDocument(editingDoc.id, {
                    ...payload,
                    status: persistedStatus,
                });
                savedDoc = { ...editingDoc, ...payload, status: persistedStatus };
            } else {
                const docNumber = generateDocNumber(docType, year);
                savedDoc = await saveIssuedDocument({
                    ...payload,
                    docNumber,
                    status: persistedStatus,
                    issuedDate: today(),
                });
            }

            // 相手先の基本振込先口座として保存
            if ((docType === "invoice" || docType === "payment_summary") && saveAsDefaultBankAccount) {
                if (recipientType === "store" && storeId) {
                    await updateRetailStore(storeId, { defaultBankAccountId: bankAccountChoice });
                } else if (recipientType === "spot" && spotRecipient) {
                    await updateSpotRecipient(spotRecipient.id, { 
                        defaultBankAccountId: bankAccountChoice,
                        lastUsedAt: new Date().toISOString() 
                    });
                }
            } else if (recipientType === "spot" && spotRecipient) {
                await updateSpotRecipient(spotRecipient.id, { lastUsedAt: new Date().toISOString() });
            }

            if (status === "issued") {
                setIssuingDoc(savedDoc);
            } else {
                onClose();
            }
        } catch (err) {
            console.error("Save failed:", err);
            showNotification("保存に失敗しました。", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const fmtDate = (d: string) => d.replace(/-/g, "/");

    const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen: true, onClose });

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={editingDoc ? "帳票を編集" : "新規帳票を作成"} className={`bg-white rounded-2xl shadow-2xl w-full translate-y-0 opacity-100 transition-all duration-300 ${docType === 'estimate' || docType === 'invoice' ? 'max-w-4xl' : 'max-w-lg'}`}>
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                        <div className="p-2 rounded-lg" style={{ backgroundColor: BRAND_LIGHT }}>
                            <Plus className="w-4 h-4" style={{ color: BRAND }} />
                        </div>
                        <div className="font-bold text-slate-900">{editingDoc ? "帳票を編集" : "新規帳票を作成"}</div>
                    </div>
                    <button type="button" onClick={onClose} aria-label="帳票モーダルを閉じる" className="p-2 rounded-lg hover:bg-slate-100 text-slate-400"><X className="w-4 h-4" aria-hidden="true" /></button>
                </div>

                <div className="p-6 space-y-5">
                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">書類種別</label>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-1 bg-slate-100 rounded-xl">
                            {([["estimate", "見積書", ClipboardList], ["delivery_note", "納品書", Receipt], ["invoice", "請求書", Receipt], ["receipt", "領収書", Receipt], ["payment_summary", "支払明細", FileText]] as const).map(([type, label, Icon]) => (
                                <button key={type} onClick={() => setDocType(type)}
                                    className={`flex items-center justify-center gap-1 py-2.5 text-[10px] font-bold rounded-lg transition-all ${docType === type ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>
                                    <Icon className="w-3.5 h-3.5" />{label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">宛先種別</label>
                        <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 rounded-xl">
                            {([["store", "販売店舗・事業者", Store], ["supplier", "仕入先", Users], ["spot", "スポット", UserCircle]] as const).map(([type, label, Icon]) => (
                                <button key={type} onClick={() => setRecipientType(type)}
                                    className={`flex items-center justify-center gap-1.5 py-2 text-xs font-bold rounded-lg transition-all ${recipientType === type ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>
                                    <Icon className="w-3.5 h-3.5" />{label}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">宛先</label>
                        {recipientType === "store" && (
                            <select value={storeId} onChange={e => setStoreId(e.target.value)}
                                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 font-medium text-slate-900">
                                <option value="">店舗を選択してください</option>
                                {retailStores.filter(s => !s.isTrashed).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        )}
                        {recipientType === "store" && storeId && retailStores.find(s => s.id === storeId)?.linkedConsignmentStoreId && (
                            <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-xl space-y-3 animate-in slide-in-from-top-2 duration-300">
                                <div className="flex items-start gap-2">
                                    <Link2 className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />
                                    <div className="text-[10px] leading-relaxed text-indigo-700 font-medium">
                                        この業者は<b>{retailStores.find(s => s.id === retailStores.find(st => st.id === storeId)?.linkedConsignmentStoreId)?.name}</b>と紐付いています。
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 gap-2 pl-6">
                                    <label className="flex items-center gap-2 cursor-pointer group">
                                        <input 
                                            type="checkbox" 
                                            checked={skipInventoryAdjustment} 
                                            onChange={e => setSkipInventoryAdjustment(e.target.checked)}
                                            className="w-3.5 h-3.5 rounded border-indigo-200 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <span className="text-[10px] text-indigo-700 font-bold group-hover:text-indigo-900 transition-colors">
                                            実在庫の減算をスキップする
                                        </span>
                                    </label>
                                    <label className="flex items-center gap-2 cursor-pointer group">
                                        <input 
                                            type="checkbox" 
                                            checked={attributeSalesToLinkedStore} 
                                            onChange={e => setAttributeSalesToLinkedStore(e.target.checked)}
                                            className="w-3.5 h-3.5 rounded border-indigo-200 text-indigo-600 focus:ring-indigo-500"
                                        />
                                        <span className="text-[10px] text-indigo-700 font-bold group-hover:text-indigo-900 transition-colors">
                                            売上を紐付け先店舗に計上する
                                        </span>
                                    </label>
                                </div>
                            </div>
                        )}
                        {recipientType === "supplier" && (
                            <select value={supplierId} onChange={e => setSupplierId(e.target.value)}
                                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 font-medium text-slate-900">
                                <option value="">仕入先を選択してください</option>
                                {suppliers.filter(s => !s.isTrashed).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        )}
                        {recipientType === "spot" && (
                            <SpotRecipientInput value={spotRecipient} onChange={setSpotRecipient} />
                        )}
                    </div>

                    <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">対象期間</label>
                        <div className="flex gap-2">
                            <div className="flex p-1 bg-slate-100 rounded-xl gap-1">
                                <button onClick={() => setPeriodMode("month")}
                                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${periodMode === "month" ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>月次</button>
                                <button onClick={() => setPeriodMode("day")}
                                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${periodMode === "day" ? "bg-white shadow-sm text-slate-900" : "text-slate-500"}`}>日次</button>
                            </div>
                            <input type={periodMode === "month" ? "month" : "date"} value={period}
                                onChange={e => setPeriod(e.target.value)}
                                className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 font-medium text-slate-900" />
                        </div>
                    </div>

                    {docType === "delivery_note" && (
                        <div className="space-y-3">
                        <div className="px-3 py-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-800 leading-relaxed">
                            <b>在庫反映：</b>下書き保存では在庫は変わりません。「発行して保存」が完了した時点で出庫します。
                        </div>
                        <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl">
                            <input
                                type="checkbox"
                                id="hidePrices"
                                checked={hidePrices}
                                onChange={e => setHidePrices(e.target.checked)}
                                className="w-4 h-4 rounded text-rose-500 focus:ring-rose-400"
                            />
                            <label htmlFor="hidePrices" className="text-sm font-bold text-slate-700 cursor-pointer">
                                納品書に価格を表示しない
                            </label>
                        </div>
                        </div>
                    )}

                    {docType === "invoice" && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3">
                            <label htmlFor="showTransferFeeNote" className="flex items-start gap-3 cursor-pointer">
                                <input
                                    type="checkbox"
                                    id="showTransferFeeNote"
                                    checked={showTransferFeeNote}
                                    onChange={e => setShowTransferFeeNote(e.target.checked)}
                                    className="mt-0.5 w-4 h-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                                />
                                <span>
                                    <span className="block text-sm font-bold text-slate-800">振込手数料の注意書きを記載する</span>
                                    <span className="block mt-1 text-xs leading-relaxed text-slate-600">
                                        「お振込み手数料は御社ご負担でお願いします。」を請求書に表示します。
                                    </span>
                                </span>
                            </label>
                        </div>
                    )}

                    {(docType === "invoice" || docType === "payment_summary") && (
                        <div className="space-y-3 p-4 bg-slate-50 border border-slate-200 rounded-xl">
                            <div className="flex items-center justify-between">
                                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                                    <span>🏦</span>
                                    <span>請求書に記載する振込先口座</span>
                                </label>
                                <div className="flex items-center gap-2">
                                    <span className="text-[10px] text-slate-400 font-medium">相手先ごとに指定可能</span>
                                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 shadow-2xs">
                                        選択: <span className={selectedBankAccounts.length === 2 ? "text-blue-600 font-extrabold" : "text-slate-800"}>{selectedBankAccounts.length}</span> / 2口座
                                    </span>
                                </div>
                            </div>
                            <p className="text-[11px] text-slate-500">
                                請求書に記載する口座を最大2つまで選択してください（チェックを入れた口座が帳票に印字されます）。
                            </p>

                            <div className="space-y-2 pt-1">
                                {/* 第1口座 */}
                                {companySettings?.bankName && (
                                    <label className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                        selectedBankAccounts.includes('account1')
                                            ? "bg-white border-blue-400 shadow-xs ring-2 ring-blue-50"
                                            : selectedBankAccounts.length >= 2
                                                ? "bg-slate-100/60 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed"
                                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}>
                                        <input
                                            type="checkbox"
                                            checked={selectedBankAccounts.includes('account1')}
                                            disabled={!selectedBankAccounts.includes('account1') && selectedBankAccounts.length >= 2}
                                            onChange={() => toggleAccount('account1')}
                                            className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-400 border-slate-300"
                                        />
                                        <div className="flex-1">
                                            <div className="font-bold flex items-center gap-2 text-slate-800">
                                                <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded text-[10px] font-bold">第1口座</span>
                                                <span>{companySettings.bankName} {companySettings.bankBranch}</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5">
                                                {companySettings.bankAccountType} {companySettings.bankAccountNumber}（口座名義: {companySettings.bankAccountHolder}）
                                            </div>
                                        </div>
                                    </label>
                                )}

                                {/* 第2口座 */}
                                {companySettings?.bankName2 && (
                                    <label className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                        selectedBankAccounts.includes('account2')
                                            ? "bg-white border-blue-400 shadow-xs ring-2 ring-blue-50"
                                            : selectedBankAccounts.length >= 2
                                                ? "bg-slate-100/60 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed"
                                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}>
                                        <input
                                            type="checkbox"
                                            checked={selectedBankAccounts.includes('account2')}
                                            disabled={!selectedBankAccounts.includes('account2') && selectedBankAccounts.length >= 2}
                                            onChange={() => toggleAccount('account2')}
                                            className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-400 border-slate-300"
                                        />
                                        <div className="flex-1">
                                            <div className="font-bold flex items-center gap-2 text-slate-800">
                                                <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded text-[10px] font-bold">第2口座</span>
                                                <span>{companySettings.bankName2} {companySettings.bankBranch2}</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5">
                                                {companySettings.bankAccountType2} {companySettings.bankAccountNumber2}（口座名義: {companySettings.bankAccountHolder2}）
                                            </div>
                                        </div>
                                    </label>
                                )}

                                {/* 第3口座 */}
                                {companySettings?.bankName3 && (
                                    <label className={`flex items-start gap-3 p-3 rounded-xl border text-xs cursor-pointer transition-all ${
                                        selectedBankAccounts.includes('account3')
                                            ? "bg-white border-blue-400 shadow-xs ring-2 ring-blue-50"
                                            : selectedBankAccounts.length >= 2
                                                ? "bg-slate-100/60 border-slate-200 text-slate-400 opacity-60 cursor-not-allowed"
                                                : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                                    }`}>
                                        <input
                                            type="checkbox"
                                            checked={selectedBankAccounts.includes('account3')}
                                            disabled={!selectedBankAccounts.includes('account3') && selectedBankAccounts.length >= 2}
                                            onChange={() => toggleAccount('account3')}
                                            className="mt-0.5 w-4 h-4 rounded text-blue-600 focus:ring-blue-400 border-slate-300"
                                        />
                                        <div className="flex-1">
                                            <div className="font-bold flex items-center gap-2 text-slate-800">
                                                <span className="px-1.5 py-0.5 bg-blue-50 text-blue-700 rounded text-[10px] font-bold">第3口座</span>
                                                <span>{companySettings.bankName3} {companySettings.bankBranch3}</span>
                                            </div>
                                            <div className="text-[11px] text-slate-500 mt-0.5">
                                                {companySettings.bankAccountType3} {companySettings.bankAccountNumber3}（口座名義: {companySettings.bankAccountHolder3}）
                                            </div>
                                        </div>
                                    </label>
                                )}
                            </div>

                            {recipientName && (
                                <label className="flex items-center gap-2 pt-2 border-t border-slate-200/60 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={saveAsDefaultBankAccount}
                                        onChange={e => setSaveAsDefaultBankAccount(e.target.checked)}
                                        className="w-3.5 h-3.5 rounded text-rose-500 focus:ring-rose-400"
                                    />
                                    <span className="text-xs font-medium text-slate-600">
                                        「{recipientName}」の基本振込口座として保存する（次回作成時にも自動反映）
                                    </span>
                                </label>
                            )}
                        </div>
                    )}

                    {(docType === "estimate" || docType === "invoice" || docType === "delivery_note") && (
                        <div className="space-y-2">
                            <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">紐付ける取引 (任意)</label>
                            <select value={transactionId} onChange={e => setTransactionId(e.target.value)}
                                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 font-medium text-slate-900">
                                <option value="">紐付ける取引を選択...</option>
                                {transactions.filter(t => !t.isTrashed).map(t => (
                                    <option key={t.id} value={t.id}>{t.customerName} - {fmtDate(t.orderDate)} ({t.id.slice(-6)})</option>
                                ))}
                            </select>
                        </div>
                    )}

                    {(docType === "estimate" || docType === "invoice" || docType === "delivery_note") && recipientName && period && (
                        <div className="pt-4 border-t border-slate-100 animate-in fade-in slide-in-from-top-2 duration-300">
                            <InvoiceEditor
                                items={invoiceItems}
                                adjustments={invoiceAdjustments}
                                taxRate={taxRate}
                                taxType={taxType}
                                storeId={recipientType === 'store' ? storeId : undefined}
                                onChange={(data) => {
                                    setInvoiceItems(data.items);
                                    setInvoiceAdjustments(data.adjustments);
                                    setTaxRate(data.taxRate);
                                    setTaxType(data.taxType);
                                    setTotalAmountState(data.totalAmount);
                                    setFinalAdjustment(data.finalAdjustment || 0);
                                }}
                                finalAdjustment={finalAdjustment}
                            />
                        </div>
                    )}

                    {docType === "receipt" && (
                        <div className="pt-4 border-t border-slate-100 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">領収金額</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">¥</span>
                                    <NumberInput
                                        value={totalAmountState}
                                        onChange={(val) => setTotalAmountState(val || 0)}
                                        fallbackValue={0}
                                        className="w-full pl-8 pr-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:outline-none focus:ring-2"
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <label className="text-xs font-bold text-slate-500 uppercase tracking-wider">支払方法</label>
                                <select 
                                    value={paymentMethod} 
                                    onChange={e => setPaymentMethod(e.target.value as any)}
                                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-medium text-slate-900 focus:outline-none"
                                >
                                    <option value="現金">現金</option>
                                    <option value="銀行振込">銀行振込</option>
                                    <option value="QR決済">QR決済</option>
                                    <option value="その他">その他</option>
                                </select>
                            </div>
                        </div>
                    )}
                </div>

                <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/50 flex gap-2 justify-end">
                    <button onClick={onClose} className="px-4 py-2 text-sm font-medium text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-100">キャンセル</button>
                    <button onClick={() => handleSave("draft")} disabled={!canPreview || isSaving}
                        className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-200 bg-white rounded-xl hover:bg-slate-50 disabled:opacity-50">
                        下書き保存
                    </button>
                    <button onClick={() => handleSave("issued")} disabled={!canPreview || isSaving}
                        className="px-4 py-2 text-sm font-bold text-white rounded-xl disabled:opacity-50 transition-all"
                        style={{ backgroundColor: BRAND }}>
                        発行して保存
                    </button>
                </div>
            </div>

            {showPreview && (
                <DocumentPreviewModal
                    type={docType as any}
                    storeId={recipientType === "store" ? storeId : undefined}
                    supplierId={recipientType === "supplier" ? supplierId : undefined}
                    spotRecipientId={recipientType === "spot" ? spotRecipient?.id : undefined}
                    period={(docType === "estimate" || docType === "delivery_note" || docType === "invoice") ? period : undefined}
                    month={docType === "payment_summary" ? period : undefined}
                    customDetails={(docType === "estimate" || docType === "invoice" || docType === "delivery_note") ? invoiceItems : undefined}
                    customAdjustments={(docType === "estimate" || docType === "invoice" || docType === "delivery_note") ? invoiceAdjustments : undefined}
                    customTaxRate={(docType === "estimate" || docType === "invoice" || docType === "delivery_note") ? taxRate : undefined}
                    customTaxType={(docType === "estimate" || docType === "invoice" || docType === "delivery_note") ? taxType : undefined}
                    hidePrices={docType === "delivery_note" ? hidePrices : false}
                    showTransferFeeNote={docType === "invoice" ? showTransferFeeNote : undefined}
                    customBankAccountChoice={docType === "invoice" ? bankAccountChoice : undefined}
                    onClose={() => setShowPreview(false)}
                />
            )}
            {issuingDoc && (
                <DocumentPreviewModal
                    type={issuingDoc.type === "proxy_invoice" ? "invoice" : issuingDoc.type}
                    storeId={issuingDoc.storeId}
                    supplierId={issuingDoc.supplierId}
                    spotRecipientId={issuingDoc.spotRecipientId}
                    recipientName={issuingDoc.recipientName}
                    period={issuingDoc.type !== "payment_summary" ? issuingDoc.period : undefined}
                    month={issuingDoc.type === "payment_summary" ? issuingDoc.period : undefined}
                    docNumber={issuingDoc.docNumber}
                    customDetails={issuingDoc.details}
                    customAdjustments={issuingDoc.adjustments}
                    customTaxRate={issuingDoc.taxRate}
                    customTaxType={issuingDoc.taxType}
                    hidePrices={issuingDoc.hidePrices}
                    showTransferFeeNote={issuingDoc.showTransferFeeNote}
                    customBankAccountChoice={issuingDoc.bankAccountChoice}
                    autoIssue
                    onIssued={onClose}
                    onClose={() => setIssuingDoc(null)}
                />
            )}
        </div>
    );
}
