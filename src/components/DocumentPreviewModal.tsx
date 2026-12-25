"use client";

import { useRef, useState, useCallback, useEffect, useMemo } from "react";
import { useStore, IssuedDocument, calculateInvoiceBalance } from "@/lib/store";
import { summarizeTaxByRate, TAX_RATE_LABELS } from "@/lib/taxUtils";
import { downloadPdfFromElement as generatePdfFromElement, getPdfBlobFromElement } from "@/lib/pdfGenerator";
import { uploadImageWithCompression } from "@/lib/imageUpload";
import { AIPromptDisplay } from "./AIPromptDisplay";
import { generateStoryPrompt } from "@/lib/aiPromptUtils";
import { InvoicePaymentModal } from "./InvoicePaymentModal";
import { X, Download, Printer, Loader2, Sparkles, FileText, Receipt, CreditCard, Save } from "lucide-react";
import { apiFetch, DemoModeError } from "@/lib/apiClient";
import { showNotification } from "@/lib/notifications";
import { useDialogA11y } from "@/lib/useDialogA11y";

// ─── Brand token ─────────────────────────────────────────────────────────
const BRAND = "#b27f79";
const BRAND_LIGHT = "#f5eeee";
const BRAND_DARK = "#8b5c57";

// ─── Props ───────────────────────────────────────────────────────────────
export type DocumentType = "estimate" | "delivery_note" | "payment_summary" | "invoice" | "receipt";

interface DocumentPreviewModalProps {
    type: DocumentType;
    // For estimate, delivery_note & invoice: storeId + period
    storeId?: string;
    period?: string;   // YYYY-MM or YYYY-MM-DD
    // For payment_summary: supplierId + month
    supplierId?: string;
    month?: string;    // YYYY-MM
    docNumber?: string; // Optional override
    recipientName?: string; // Optional override
    spotRecipientId?: string;
    customDetails?: IssuedDocument['details'];
    customAdjustments?: IssuedDocument['adjustments'];
    customTaxRate?: IssuedDocument['taxRate'];
    customTaxType?: IssuedDocument['taxType'];
    customBankAccountChoice?: IssuedDocument['bankAccountChoice'];
    hidePrices?: boolean;
    showTransferFeeNote?: boolean;
    autoDownload?: boolean; // New prop
    autoIssue?: boolean;
    onIssued?: () => void;
    onClose: () => void;
}

// ─── Helpers ─────────────────────────────────────────────────────────────
const fmtMoney = (n: number) => `¥${n.toLocaleString()}`;
const today = () => {
    const d = new Date();
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};
const formatIssuedDate = (date: string) => {
    const [year, month, day] = date.split("-").map(Number);
    if (!year || !month || !day) return date.replace(/-/g, "/");
    return `${year}年${month}月${day}日`;
};

// ─── Component ───────────────────────────────────────────────────────────
export function DocumentPreviewModal({
    type,
    storeId,
    period,
    supplierId,
    month,
    docNumber: propDocNumber,
    recipientName: propRecipientName,
    spotRecipientId,
    customDetails,
    customAdjustments,
    customTaxRate,
    customTaxType,
    customBankAccountChoice,
    hidePrices: propHidePrices,
    showTransferFeeNote: propShowTransferFeeNote,
    autoDownload = false,
    autoIssue = false,
    onIssued,
    onClose,
}: DocumentPreviewModalProps) {
    const dialogRef = useDialogA11y<HTMLDivElement>({ isOpen: true, onClose });
    const { companySettings, sales, products, retailStores, purchases, suppliers, isLoaded, spotRecipients, invoicePayments, issuedDocuments, generateDocNumber, saveIssuedDocument, updateIssuedDocument } = useStore();
    
    // Internal state to allow switching types within the modal
    const [currentType, setCurrentType] = useState<DocumentType>(type);
    const [currentDocNumber, setCurrentDocNumber] = useState(propDocNumber);

    const targetDoc = useMemo(() => {
        if (!currentDocNumber) return null;
        return issuedDocuments.find(d => d.docNumber === currentDocNumber);
    }, [issuedDocuments, currentDocNumber]);

    const [bankChoice, setBankChoice] = useState<IssuedDocument['bankAccountChoice']>(
        customBankAccountChoice ?? targetDoc?.bankAccountChoice ?? 'account1'
    );

    const activeBankAccounts: ('account1' | 'account2' | 'account3')[] = useMemo(() => {
        if (!bankChoice || bankChoice === 'account1') return ['account1'];
        if (bankChoice === 'account2') return ['account2'];
        if (bankChoice === 'account3') return ['account3'];
        if (bankChoice === 'all') {
            const accs: ('account1' | 'account2' | 'account3')[] = [];
            if (companySettings?.bankName) accs.push('account1');
            if (companySettings?.bankName2) accs.push('account2');
            if (accs.length === 0) accs.push('account1');
            return accs;
        }
        const parts = bankChoice.split(',').map(s => s.trim());
        const valid = parts.filter((p): p is ('account1' | 'account2' | 'account3') => ['account1', 'account2', 'account3'].includes(p));
        return (valid.length > 0 ? valid : (['account1'] as ('account1' | 'account2' | 'account3')[])).slice(0, 2);
    }, [bankChoice, companySettings]);

    const previewRef = useRef<HTMLDivElement>(null);
    const [isGenerating, setIsGenerating] = useState(false);
    const [memo, setMemo] = useState("");
    const [isGeneratingMemo, setIsGeneratingMemo] = useState(false);
    const [showPaymentModal, setShowPaymentModal] = useState(false);
    const [isIssuingReceipt, setIsIssuingReceipt] = useState(false);
    const autoIssueStarted = useRef(false);

    const rounding = companySettings?.roundingMode ?? "floor";

    // ─ Compute document data ────────────────────────────────────────────
    const isEstimate = currentType === "estimate";
    const isDeliveryNote = currentType === "delivery_note";
    const isInvoice = currentType === "invoice";
    const isPaymentSummary = currentType === "payment_summary";
    const isReceipt = currentType === "receipt";
    const hidePrices = propHidePrices ?? false;

    // --- Line Items (Estimate, Delivery Note & Invoice): custom items or aggregate sales items ---
    type LineItem = { name: string; qty: number; unitPrice: number; subtotal: number; taxRate: "standard" | "reduced"; remarks: string };

    const lineItems: LineItem[] = (() => {
        if (customDetails && customDetails.length > 0) {
            return customDetails.map((d: any) => ({
                name: d.label,
                qty: d.quantity,
                unitPrice: d.unitPrice,
                subtotal: d.subtotal,
                taxRate: d.taxRate || (customTaxRate === 8 ? 'reduced' : 'standard'),
                remarks: d.remarks || ""
            }));
        }

        if (!isEstimate && !isDeliveryNote && !isInvoice) return [];
        if (!storeId && !isEstimate && !isInvoice) return []; // Require storeId for registered documents

        const filtered = (sales || []).filter(s => {
            if (!s || s.isTrashed || !s.items) return false;
            const matchStore = storeId ? s.storeId === storeId : true;
            // Defensive startswith
            const sPeriod = s.period || "";
            const matchPeriod = period ? sPeriod.startsWith(period) : true;
            return matchStore && matchPeriod;
        });

        const map = new Map<string, LineItem>();
        for (const sale of filtered) {
            for (const item of sale.items) {
                const product = products.find(p => p.id === item.productId);
                if (!product) continue;
                const key = item.productId;
                if (map.has(key)) {
                    const existing = map.get(key)!;
                    existing.qty += item.quantity;
                    existing.subtotal += item.subtotal;
                } else {
                    map.set(key, {
                        name: product.name + (product.variantName ? ` (${product.variantName})` : ""),
                        qty: item.quantity,
                        unitPrice: item.priceAtSale,
                        subtotal: item.subtotal,
                        taxRate: product.taxRate ?? "standard",
                        remarks: "", // Default empty for generated sales
                    });
                }
            }
        }
        return Array.from(map.values());
    })();

    // --- Purchase Lines (Payment Summary): aggregate purchases for supplier+month ---
    type PurchaseLine = { name: string; qty: number; unitCost: number; total: number; date: string; taxRate: "standard" | "reduced"; remarks: string };

    const purchaseLines: PurchaseLine[] = (() => {
        if (!isPaymentSummary) return [];
        const lines: PurchaseLine[] = [];
        const filteredPurchases = purchases.filter(p => {
            if (p.isTrashed) return false;
            const matchSupplier = supplierId ? p.supplierId === supplierId : true;
            const dateStr = p.receivedDate || p.arrivalDate || p.orderDate;
            const matchMonth = month ? dateStr?.startsWith(month) : true;
            return matchSupplier && (p.status === "received" || p.status === "paid") && matchMonth;
        });

        for (const p of filteredPurchases) {
            const date = p.receivedDate || p.arrivalDate || p.orderDate || "";
            if (p.items && p.items.length > 0) {
                // New logic: iterate over items
                for (const item of p.items) {
                    const product = products.find(pr => pr.id === item.productId);
                    lines.push({
                        name: product ? product.name + (product.variantName ? ` (${product.variantName})` : "") : "不明",
                        qty: item.quantity,
                        unitCost: item.unitCost,
                        total: item.totalCost,
                        date,
                        taxRate: product?.taxRate ?? "standard",
                        remarks: "",
                    });
                }
            } else if (p.productId && p.quantity !== undefined && p.unitCost !== undefined && p.totalCost !== undefined) {
                // Legacy fallback
                const product = products.find(pr => pr.id === p.productId);
                lines.push({
                    name: product ? product.name + (product.variantName ? ` (${product.variantName})` : "") : "不明",
                    qty: p.quantity,
                    unitCost: p.unitCost,
                    total: p.totalCost,
                    date,
                    taxRate: product?.taxRate ?? "standard",
                    remarks: "",
                });
            }
        }
        return lines;
    })();

    // ─ Tax summary ──────────────────────────────────────────────────────
    // For receipts, we try to find the actual document to get the correct total
    const existingDoc = issuedDocuments.find(d => d.docNumber === currentDocNumber && !d.isTrashed);
    // 過去の請求書には設定がないため、従来どおり注意書きを表示する。
    const showTransferFeeNote = propShowTransferFeeNote ?? existingDoc?.showTransferFeeNote ?? true;
    
    const taxType = customTaxType || existingDoc?.taxType || 'inclusive';

    const taxSummary = (isEstimate || isDeliveryNote || isInvoice)
        ? summarizeTaxByRate(lineItems.map(i => ({
            amount: i.subtotal,
            rateType: customTaxRate ? (customTaxRate === 8 ? 'reduced' : 'standard') : i.taxRate
        })), rounding, taxType)
        : isReceipt && existingDoc
            ? summarizeTaxByRate([{ amount: existingDoc.totalAmount, rateType: existingDoc.taxRate === 8 ? 'reduced' : 'standard' }], rounding, existingDoc.taxType || 'inclusive')
            : summarizeTaxByRate(purchaseLines.map(i => ({ amount: i.total, rateType: i.taxRate })), rounding, taxType);

    // Apply adjustments if any
    if (customAdjustments && customAdjustments.length > 0) {
        const adjTotal = customAdjustments.reduce((sum: number, a: any) => sum + a.amount, 0);
        taxSummary.grandTotal += adjTotal;
    }
    const finalAdj = existingDoc?.finalAdjustment || 0;
    taxSummary.grandTotal += finalAdj;

    const totalWithTax = (isReceipt && existingDoc) ? existingDoc.totalAmount : taxSummary.grandTotal;
    const subtotal = taxSummary.standard.subtotal + taxSummary.reduced.subtotal;
    const tax = taxSummary.totalTax;

    // ─ Names ──────────────────────────────────────────────────────────
    const store = retailStores.find(s => s.id === storeId);
    const supplier = suppliers.find(s => s.id === supplierId);
    // Fixed: handle spot recipient name
    const recipient = propRecipientName || (
        (isEstimate || isDeliveryNote || isInvoice || isReceipt)
            ? (store?.useDifferentBilling ? (store.billingName || store.name) : (store?.name ?? "（客先名）"))
            : (supplier?.name ?? "（仕入先名）")
    );

    // Get honorific dynamically
    const honorific = useMemo(() => {
        if (storeId) {
            return retailStores.find(s => s.id === storeId)?.honorific || '御中';
        }
        if (spotRecipientId) {
            return spotRecipients.find(r => r.id === spotRecipientId)?.honorific || '御中';
        }
        // If it's a supplier or other, default to 御中 for now
        return '御中';
    }, [storeId, spotRecipientId, retailStores, spotRecipients]);

    const recipientAddress = (isEstimate || isDeliveryNote || isInvoice) && store?.useDifferentBilling ? {
        zipCode: store.billingZipCode,
        address: store.billingAddress,
        tel: store.billingTel
    } : null;

    const docTitle = isEstimate ? "見　積　書" : isDeliveryNote ? "納　品　書" : isInvoice ? "請　求　書" : isPaymentSummary ? "支 払 明 細 書" : "領　収　証";

    // Fixed: use passed docNumber or fallback to temp
    const docNumber = propDocNumber || `${isEstimate ? "EST" : isDeliveryNote ? "DN" : isInvoice ? "INV" : isPaymentSummary ? "PM" : "RC"}-${Date.now().toString().slice(-8)}`;

    const periodLabel = (() => {
        if ((isEstimate || isDeliveryNote || isInvoice) && period) {
            if (period.length === 7) return `${period.slice(0, 4)}年${parseInt(period.slice(5))}月分`;
            return period;
        }
        if (isPaymentSummary && month) return `${month.slice(0, 4)}年${parseInt(month.slice(5))}月分`;
        return "";
    })();

    // ─ AI memo generation ────────────────────────────────────────────
    const generateMemo = async () => {
        setIsGeneratingMemo(true);
        try {
            const res = await apiFetch("/api/generate-story", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: "季節のご挨拶",
                    brand: "ウトマチ百貨店",
                    features: `宇土・熊本の旬の便りを一文で。「今、〇〇が旬を迎えています」のような短い季節のコメント。50文字以内。`,
                }),
            });
            const data = await res.json();
            if (data.story) setMemo(data.story.split("\n")[0].slice(0, 80));
        } catch (err) {
            if (err instanceof DemoModeError) {
                setMemo("今、宇土の大地から旬の恵みが届いています。");
            } else {
                setMemo("今、宇土の大地から旬の恵みが届いています。");
            }
        } finally {
            setIsGeneratingMemo(false);
        }
    };

    // ─ PDF Download ─────────────────────────────────────────────────
    const handleDownload = useCallback(async () => {
        if (!previewRef.current) return;
        setIsGenerating(true);
        try {
            const cleanTitle = (docTitle || "document").replace(/\s/g, "");
            const cleanPeriod = (periodLabel || today()).replace(/\//g, "-");
            await generatePdfFromElement(previewRef.current, `${cleanTitle}_${cleanPeriod}.pdf`);
        } catch (err) {
            console.error("Download failed:", err);
        } finally {
            setIsGenerating(false);
        }
    }, [docTitle, periodLabel, previewRef]);

    const handlePrint = useCallback(() => {
        window.print();
    }, []);

    const handleIssueAndSave = useCallback(async () => {
        if (!previewRef.current) return;
        setIsGenerating(true);
        try {
            // 1. Generate PDF Blob
            const pdfBlob = await getPdfBlobFromElement(previewRef.current);
            const pdfFile = new File([pdfBlob], `${docNumber}.pdf`, { type: "application/pdf" });
            
            // 2. Upload to Storage
            const folder = isEstimate ? "estimates" : isInvoice ? "invoices" : isDeliveryNote ? "delivery_notes" : isReceipt ? "receipts" : "summaries";
            const pdfUrl = await uploadImageWithCompression(pdfFile, folder);
            
            // 3. Update Firestore record
            const targetDoc = issuedDocuments.find(d => d.docNumber === docNumber);
            if (targetDoc) {
                await updateIssuedDocument(targetDoc.id, { 
                    status: 'issued',
                    pdfUrl: pdfUrl 
                });
                showNotification("帳票を発行し、PDFをStorageに保存しました。", "success");
                onIssued?.();
            } else {
                // For new docs being issued from preview
                // This logic might need store expansion, but for now we update existing draft
            }
        } catch (err: any) {
            console.error("Issue and Save failed:", err);
            showNotification("発行処理に失敗しました: " + err.message, "error");
        } finally {
            setIsGenerating(false);
        }
    }, [docNumber, isEstimate, isInvoice, isDeliveryNote, isReceipt, issuedDocuments, updateIssuedDocument, onIssued]);

    // Auto-download logic
    useEffect(() => {
        if (autoDownload && isLoaded && previewRef.current) {
            // Small delay to ensure rendering is complete
            const timer = setTimeout(async () => {
                await handleDownload();
                // We should close after download if it's auto-download mode
                onClose();
            }, 1000);
            return () => clearTimeout(timer);
        }
    }, [autoDownload, isLoaded, handleDownload, onClose]);

    useEffect(() => {
        if (!autoIssue || !isLoaded || !targetDoc || !previewRef.current || autoIssueStarted.current) return;
        const timer = setTimeout(() => {
            if (autoIssueStarted.current) return;
            autoIssueStarted.current = true;
            void handleIssueAndSave();
        }, 300);
        return () => clearTimeout(timer);
    }, [autoIssue, isLoaded, targetDoc, handleIssueAndSave]);

    if (!isLoaded) return <div className="p-8 text-slate-500 animate-pulse">読み込み中...</div>;

    // ─ Render ──────────────────────────────────────────────────────
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto">
            <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="帳票プレビュー" className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl flex flex-col overflow-hidden max-h-[96vh]">

                {/* Modal Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-slate-100 shrink-0">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 rounded-lg" style={{ backgroundColor: BRAND_LIGHT }}>
                            {isPaymentSummary ? <FileText className="w-5 h-5" style={{ color: BRAND }} /> : <Receipt className="w-5 h-5" style={{ color: BRAND }} />}
                        </div>
                        <div>
                            <div className="font-bold text-slate-900">{isEstimate ? "見積書" : isDeliveryNote ? "納品書" : isInvoice ? "請求書" : isPaymentSummary ? "支払明細書" : "領収書"} プレビュー</div>
                            <div className="text-xs text-slate-400">{periodLabel}{recipient && ` ／ ${recipient}`}</div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            onClick={handlePrint}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
                        >
                            <Printer className="w-3.5 h-3.5" />
                            印刷
                        </button>
                        {targetDoc && (targetDoc.status === 'draft' || !targetDoc.pdfUrl) && (
                            <button
                                onClick={handleIssueAndSave}
                                disabled={isGenerating}
                                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg text-white transition-all shadow-md active:scale-95 disabled:opacity-50"
                                style={{ backgroundColor: BRAND }}
                            >
                                {isGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                {targetDoc.status === 'draft' ? '発行して保存' : 'PDFを保存'}
                            </button>
                        )}
                        <button type="button" onClick={onClose} aria-label="プレビューを閉じる" className="p-2 rounded-lg hover:bg-slate-100 transition-colors text-slate-500">
                            <X className="w-5 h-5" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* Scrollable preview area */}
                <div className="flex-1 overflow-y-auto bg-slate-100 p-4 sm:p-6">

                    {/* ── Bank Account Choice Controls (for Invoice / Payment Summary) ─── */}
                    {(isInvoice || isPaymentSummary) && (
                        <div className="mb-4 p-3 bg-white border border-slate-200 rounded-xl shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-slate-700">記載する振込先口座:</span>
                                <span className="text-[10px] text-slate-400">（プレビュー・印刷に即座に反映）</span>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <select
                                    value={bankChoice ?? "account1"}
                                    onChange={e => setBankChoice(e.target.value as any)}
                                    className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-300"
                                >
                                    {companySettings?.bankName && (
                                        <option value="account1">第1口座のみ: {companySettings.bankName} {companySettings.bankBranch}</option>
                                    )}
                                    {companySettings?.bankName2 && (
                                        <option value="account2">第2口座のみ: {companySettings.bankName2} {companySettings.bankBranch2}</option>
                                    )}
                                    {companySettings?.bankName3 && (
                                        <option value="account3">第3口座のみ: {companySettings.bankName3} {companySettings.bankBranch3}</option>
                                    )}
                                    {companySettings?.bankName && companySettings?.bankName2 && (
                                        <option value="account1,account2">第1口座 ＋ 第2口座（2口座並記）</option>
                                    )}
                                    {companySettings?.bankName && companySettings?.bankName3 && (
                                        <option value="account1,account3">第1口座 ＋ 第3口座（2口座並記）</option>
                                    )}
                                    {companySettings?.bankName2 && companySettings?.bankName3 && (
                                        <option value="account2,account3">第2口座 ＋ 第3口座（2口座並記）</option>
                                    )}
                                </select>
                            </div>
                        </div>
                    )}

                    {/* ── AI Memo Controls (outside the printable area) ─── */}
                    <div className="mb-4 flex items-start gap-3">
                        <div className="flex-1">
                            <label className="block text-xs font-semibold text-slate-600 mb-1">備考 / 季節のご挨拶（帳票下部に表示）</label>
                            <input
                                type="text"
                                value={memo}
                                onChange={e => setMemo(e.target.value)}
                                placeholder="例: 今、網田のネーブルが色づいています。"
                                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-rose-300 focus:border-rose-400"
                            />
                        </div>
                        <button
                            onClick={generateMemo}
                            disabled={isGeneratingMemo}
                            className="mt-5 flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg text-white transition-colors disabled:opacity-60 shrink-0"
                            style={{ backgroundColor: BRAND }}
                        >
                            {isGeneratingMemo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                            AI生成
                        </button>
                    </div>
                    <AIPromptDisplay
                        prompt={generateStoryPrompt({
                            name: "季節のご挨拶",
                            brand: "ウトマチ百貨店",
                            features: `宇土・熊本の旬の便りを一文で。「今、〇〇が旬を迎えています」のような短い季節のコメント。50文字以内。`
                        })}
                    />

                    {/* ── PRINTABLE DOCUMENT ───────────────────────────── */}
                    <div ref={previewRef} className="bg-white shadow-lg mx-auto printable-document" style={{
                        width: "210mm",
                        minHeight: "297mm",
                        padding: "15mm 20mm",
                        fontFamily: "'Hiragino Mincho ProN', 'Yu Mincho', 'MS PMincho', Georgia, serif",
                        letterSpacing: "0.05em",
                        lineHeight: "1.6",
                        fontFeatureSettings: '"normal"',
                        color: "#1a1a1a",
                        position: "relative",
                        boxSizing: "border-box",
                    }}>
                        <style jsx global>{`
                            @media print {
                                @page {
                                    size: A4 portrait;
                                    margin: 0;
                                }
                                html, body {
                                    margin: 0 !important;
                                    padding: 0 !important;
                                    width: 210mm !important;
                                    height: auto !important;
                                    overflow: visible !important;
                                    background: #fff !important;
                                    -webkit-print-color-adjust: exact !important;
                                    print-color-adjust: exact !important;
                                }
                                body *:not(:has(.printable-document)):not(.printable-document):not(.printable-document *) {
                                    display: none !important;
                                }
                                *:has(.printable-document) {
                                    position: static !important;
                                    overflow: visible !important;
                                    height: auto !important;
                                    max-height: none !important;
                                    width: auto !important;
                                    max-width: none !important;
                                    margin: 0 !important;
                                    padding: 0 !important;
                                    background: transparent !important;
                                    box-shadow: none !important;
                                    border: none !important;
                                    transform: none !important;
                                }
                                .printable-document {
                                    position: relative !important;
                                    left: auto !important;
                                    top: auto !important;
                                    width: 210mm !important;
                                    min-height: 0 !important;
                                    height: auto !important;
                                    margin: 0 !important;
                                    padding: 12mm 18mm !important;
                                    box-shadow: none !important;
                                    background: white !important;
                                    box-sizing: border-box !important;
                                }
                                .printable-document table tr {
                                    page-break-inside: avoid;
                                    break-inside: avoid;
                                }
                            }
                        `}</style>

                        {/* ── Top Section: Metadata & Title ── */}
                        <div style={{ display: "flex", flexDirection: "column", marginBottom: "12px" }}>
                            {/* Metadata */}
                            <div style={{
                                textAlign: "right", fontSize: "11px", color: "#555", lineHeight: "1.6",
                                marginBottom: "4px"
                            }}>
                                <div>発行日: {existingDoc?.issuedDate ? formatIssuedDate(existingDoc.issuedDate) : today()}</div>
                                <div style={{ fontWeight: 600 }}>文書番号: {docNumber}</div>
                                {periodLabel && <div>対象期間: {periodLabel}</div>}
                            </div>

                            {/* Document Title */}
                            <div style={{
                                textAlign: "center", padding: "6px 0",
                                borderBottom: `2px solid ${BRAND}`, marginBottom: "20px"
                            }}>
                                <h1 style={{
                                    fontSize: "28px", fontWeight: "700", letterSpacing: "0.8em", margin: 0,
                                    textIndent: "0.8em", color: "#1a1a1a"
                                }}>
                                    {docTitle}
                                </h1>
                            </div>
                        </div>

                        {/* ── Header: Row 2 (Recipient) ── */}
                        <div style={{ marginBottom: "20px", display: "flex", justifyContent: "flex-start" }}>
                            {/* Left: Recipient */}
                            <div style={{ flex: 1 }}>
                                {recipientAddress?.address && (
                                    <div style={{ fontSize: "11px", color: "#666", marginBottom: "8px" }}>
                                        {recipientAddress.zipCode && `〒${recipientAddress.zipCode}`}<br />
                                        {recipientAddress.address}
                                        {recipientAddress.tel && <span style={{ marginLeft: "8px" }}>TEL: {recipientAddress.tel}</span>}
                                    </div>
                                )}
                                <div style={{ borderBottom: "2px solid #1a1a1a", paddingBottom: "4px", display: "inline-block", minWidth: "320px" }}>
                                    <span style={{ fontSize: "22px", fontWeight: "700" }}>{recipient}</span>
                                    <span style={{ fontSize: "15px", marginLeft: "8px", color: "#333" }}>{honorific}</span>
                                </div>
                            </div>
                        </div>

                        {/* ── Header: Row 3 (Sender Info) ── */}
                        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "16px" }}>
                            <div style={{
                                display: "flex",
                                alignItems: "flex-end",
                                gap: "20px",
                                position: "relative",
                                textAlign: "right",
                                paddingRight: "50px"
                            }}>
                                    {/* Logo area (Left of text) */}
                                    <div style={{ height: "44px", display: "flex", alignItems: "flex-end" }}>
                                        {companySettings?.logoUrl ? (
                                            /* eslint-disable-next-line @next/next/no-img-element */
                                            <img src={companySettings.logoUrl} alt="logo" style={{ maxHeight: "100%", maxWidth: "120px" }} />
                                        ) : (
                                            /* eslint-disable-next-line @next/next/no-img-element */
                                            <img src="/logo.png" alt="logo" style={{ maxHeight: "100%", opacity: 0.8 }} />
                                        )}
                                    </div>

                                {/* Text info area (Right of logo) */}
                                <div>
                                    {/* Company Name and PIC */}
                                    <div style={{ marginBottom: "2px" }}>
                                        <div style={{ fontSize: "15px", fontWeight: "700", letterSpacing: "0.05em", color: "#1a1a1a", marginBottom: "1px" }}>
                                            {companySettings?.companyName || "ウトマチ百貨店"}
                                        </div>
                                        {companySettings?.picName && (
                                            <div style={{ fontSize: "10px", color: "#444" }}>
                                                担当者：{companySettings.picTitle}　{companySettings.picName}
                                            </div>
                                        )}
                                    </div>

                                    {/* Company Details */}
                                    <div style={{ fontSize: "9px", color: "#555", lineHeight: "1.3" }}>
                                        〒{companySettings?.zipCode}　{companySettings?.address}<br />
                                        TEL: {companySettings?.tel}
                                        {companySettings?.fax && <span style={{ marginLeft: "8px" }}>FAX: {companySettings.fax}</span>}<br />
                                        {companySettings?.invoiceNumber && (
                                            <span style={{ fontWeight: 500 }}>登録番号: {companySettings.invoiceNumber}</span>
                                        )}
                                    </div>
                                </div>

                                {/* Seal Overlay - Positioned relative to the text block */}
                                <div style={{
                                    position: "absolute",
                                    right: "0px",
                                    bottom: "4px",
                                    width: "40px",
                                    height: "40px",
                                    zIndex: 10,
                                    pointerEvents: "none"
                                }}>
                                    {companySettings?.sealUrl ? (
                                        /* eslint-disable-next-line @next/next/no-img-element */
                                        <img src={companySettings.sealUrl} alt="seal"
                                            style={{ width: "100%", height: "100%", objectFit: "contain", opacity: 0.8 }} />
                                    ) : (
                                        <div style={{
                                            width: "40px", height: "40px", borderRadius: "50%",
                                            border: `1.5px solid ${BRAND}`, color: BRAND, fontSize: "9px",
                                            display: "flex", alignItems: "center", justifyContent: "center",
                                            textAlign: "center", opacity: 0.4, lineHeight: "1.2"
                                        }}>
                                            印影
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* ── Greeting ── */}
                        <div style={{ fontSize: "11px", color: "#444", marginBottom: "12px", lineHeight: "1.7" }}>
                            {isEstimate
                                ? "下記の通りお見積り申し上げます。ご検討のほどよろしくお願い申し上げます。"
                                : isDeliveryNote
                                    ? "下記の通り納品いたしますので、ご確認の上ご査収くださいますようお願い申し上げます。"
                                : isInvoice
                                    ? "下記の通りご請求申し上げます。内容をご確認の上、期日までにお支払いくださいますようお願い申し上げます。"
                                    : isReceipt
                                        ? "下記の通り領収いたしました。"
                                        : "下記の通り仕入れ明細書をお送りいたしますので、内容をご確認くださいますようお願い申し上げます。"
                            }
                        </div>

                        {/* ── Summary Section (Estimate, Invoice or Receipt) ── */}
                        {(isEstimate || isInvoice || isReceipt) && (
                            <div style={{
                                marginBottom: "16px", padding: "8px 0", borderBottom: "1px solid #eee"
                            }}>
                                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                                    <div style={{ display: "flex", alignItems: "baseline", gap: "32px" }}>
                                        <div style={{ display: "flex", alignItems: "baseline", gap: "12px" }}>
                                            <span style={{ fontSize: "14px", fontWeight: "600", color: "#333" }}>
                                                {isReceipt ? "領収金額（税込）" : isEstimate ? "お見積金額（税込）" : "ご請求金額（税込）"}
                                            </span>
                                            <span style={{ fontSize: "24px", fontWeight: "700", color: "#1a1a1a", borderBottom: `3px double ${BRAND}` }}>
                                                ¥{totalWithTax.toLocaleString()}-
                                            </span>
                                        </div>
                                        {(isEstimate || isInvoice) && (
                                            <div style={{ display: "flex", gap: "20px", fontSize: "11px", color: "#666" }}>
                                                <span>（税抜合計: ¥{subtotal.toLocaleString()}</span>
                                                <span>消費税等: ¥{tax.toLocaleString()}）</span>
                                            </div>
                                        )}
                                        {isReceipt && (
                                            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                                                <div style={{ fontSize: "13px", fontWeight: "bold", color: "#444" }}>
                                                    支払方法：{(() => {
                                                        const r = issuedDocuments.find(d => d.docNumber === docNumber);
                                                        return r?.paymentMethod || "現金";
                                                    })()}
                                                </div>
                                                <div style={{ fontSize: "12px", color: "#666" }}>
                                                    但し書き：{(() => {
                                                        const r = issuedDocuments.find(d => d.docNumber === docNumber);
                                                        return r?.memo || "お品代として";
                                                    })()}
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Link and Balance info for Receipt or Invoice */}
                                    {(() => {
                                        const doc = issuedDocuments.find(d => d.docNumber === docNumber);
                                        if (!doc || doc.isTrashed) return null;

                                        if (isInvoice) {
                                            const payments = invoicePayments.filter(p => !p.isTrashed && p.invoiceId === doc.id);
                                            const totalPaid = payments.reduce((sum, p) => sum + p.amount, 0);
                                            if (totalPaid > 0) {
                                                const balance = Math.max(0, totalWithTax - totalPaid);
                                                return (
                                                    <div style={{ display: "flex", gap: "24px", fontSize: "12px", color: "#444", marginTop: "4px", paddingLeft: "4px" }}>
                                                        <div>入金済金額: <strong>¥{totalPaid.toLocaleString()}</strong></div>
                                                        <div style={{ color: balance === 0 ? "#10b981" : "#e11d48", fontWeight: "bold" }}>
                                                            {balance === 0 ? "完済" : `ご請求残高: ¥${balance.toLocaleString()}`}
                                                        </div>
                                                    </div>
                                                );
                                            }
                                        }

                                        if (isReceipt && doc.sourceDocId) {
                                            const parentPayment = invoicePayments.find(p => p.id === doc.sourceDocId);
                                            const parentInvoice = parentPayment ? issuedDocuments.find(d => d.id === parentPayment.invoiceId) : null;
                                            if (parentInvoice) {
                                                return (
                                                    <div style={{ fontSize: "11px", color: "#888", marginTop: "4px", paddingLeft: "4px" }}>
                                                        対象請求書: {parentInvoice.docNumber}
                                                    </div>
                                                );
                                            }
                                        }
                                        return null;
                                    })()}
                                </div>
                            </div>
                        )}

                        {/* ── Line items table ── */}
                        {!isReceipt && (
                            <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "24px", fontSize: "12px" }}>
                            <thead>
                                <tr style={{ backgroundColor: BRAND }}>
                                    <th style={{ ...thStyle, width: hidePrices ? "50%" : "30%", textAlign: "left" }}>
                                        {isEstimate || isDeliveryNote || isInvoice ? "商品名" : "商品名 / 入荷日"}
                                    </th>
                                    <th style={{ ...thStyle, width: hidePrices ? "10%" : "8%", textAlign: "center" }}>税率</th>
                                    <th style={{ ...thStyle, width: hidePrices ? "15%" : "10%", textAlign: "right" }}>数量</th>
                                    {!hidePrices && (
                                        <>
                                            <th style={{ ...thStyle, width: "15%", textAlign: "right" }}>
                                                {isEstimate || isDeliveryNote || isInvoice ? `単価${taxType === 'inclusive' ? '（税込）' : '（税抜）'}` : `仕入単価${taxType === 'inclusive' ? '（税込）' : '（税抜）'}`}
                                            </th>
                                            <th style={{ ...thStyle, width: "17%", textAlign: "right" }}>
                                                小計{taxType === 'inclusive' ? '（税込）' : '（税抜）'}
                                            </th>
                                        </>
                                    )}
                                    <th style={{ ...thStyle, width: hidePrices ? "25%" : "20%", textAlign: "left" }}>備考</th>
                                </tr>
                            </thead>
                            <tbody>
                                {(isEstimate || isDeliveryNote || isInvoice)
                                    ? lineItems.length > 0
                                        ? lineItems.map((item, i) => (
                                            <tr key={i} style={{ backgroundColor: i % 2 === 0 ? "#fff" : BRAND_LIGHT }}>
                                                <td style={{ ...tdStyle, wordBreak: "break-all" }}>{item.name}</td>
                                                <td style={{ ...tdStyle, textAlign: "center", color: item.taxRate === "reduced" ? "#2d7a2d" : "#1e3a8a", fontWeight: 600 }}>
                                                    {item.taxRate === "reduced" ? "8%" : "10%"}
                                                </td>
                                                <td style={{ ...tdStyle, textAlign: "right" }}>{item.qty}</td>
                                                {!hidePrices && (
                                                    <>
                                                        <td style={{ ...tdStyle, textAlign: "right" }}>{fmtMoney(item.unitPrice)}</td>
                                                        <td style={{ ...tdStyle, textAlign: "right" }}>{fmtMoney(item.subtotal)}</td>
                                                    </>
                                                )}
                                                <td style={{ ...tdStyle, textAlign: "left", fontSize: "10px", color: "#666", wordBreak: "break-all" }}>{item.remarks}</td>
                                            </tr>
                                        ))
                                        : <tr><td colSpan={5} style={{ ...tdStyle, textAlign: "center", color: "#888" }}>対象期間の売上データがありません</td></tr>
                                    : purchaseLines.length > 0
                                        ? purchaseLines.map((item, i) => (
                                            <tr key={i} style={{ backgroundColor: i % 2 === 0 ? "#fff" : BRAND_LIGHT }}>
                                                <td style={{ ...tdStyle, wordBreak: "break-all" }}>
                                                    {item.name}
                                                    <span style={{ color: "#888", fontSize: "11px", marginLeft: "8px" }}>{item.date}</span>
                                                </td>
                                                <td style={{ ...tdStyle, textAlign: "center", color: item.taxRate === "reduced" ? "#2d7a2d" : "#1e3a8a", fontWeight: 600 }}>
                                                    {item.taxRate === "reduced" ? "8%" : "10%"}
                                                </td>
                                                <td style={{ ...tdStyle, textAlign: "right" }}>{item.qty}</td>
                                                <td style={{ ...tdStyle, textAlign: "right" }}>{fmtMoney(item.unitCost)}</td>
                                                <td style={{ ...tdStyle, textAlign: "right" }}>{fmtMoney(item.total)}</td>
                                                <td style={{ ...tdStyle, textAlign: "left", fontSize: "10px", color: "#666", wordBreak: "break-all" }}>{item.remarks}</td>
                                            </tr>
                                        ))
                                        : <tr><td colSpan={5} style={{ ...tdStyle, textAlign: "center", color: "#888" }}>対象月の入荷完了データがありません</td></tr>
                                }
                            </tbody>
                        </table>
                        )}

                        {/* ── Tax Summary (Hide for Delivery Note and Receipt) ── */}
                        {!isDeliveryNote && !isReceipt && !hidePrices && (
                            <div className="summary-table" style={{ display: "flex", justifyContent: "flex-end", marginBottom: "8px", breakInside: "avoid", pageBreakInside: "avoid" }}>
                                <table style={{ borderCollapse: "collapse", fontSize: "12px", minWidth: "320px" }}>
                                    <tbody>
                                        {taxSummary.reduced.subtotal > 0 && (<>
                                            <tr>
                                                <td style={summaryLabelStyle}>8%対象（軽減税率★）</td>
                                                <td style={{ ...summaryValueStyle }}>{fmtMoney(taxSummary.reduced.subtotal)}</td>
                                            </tr>
                                            <tr>
                                                <td style={summaryLabelStyle}>　消費税（8%）</td>
                                                <td style={summaryValueStyle}>{fmtMoney(taxSummary.reduced.taxAmount)}</td>
                                            </tr>
                                        </>)}
                                        {taxSummary.standard.subtotal > 0 && (<>
                                            <tr>
                                                <td style={summaryLabelStyle}>10%対象（標準税率）</td>
                                                <td style={summaryValueStyle}>{fmtMoney(taxSummary.standard.subtotal)}</td>
                                            </tr>
                                            <tr>
                                                <td style={summaryLabelStyle}>　消費税（10%）</td>
                                                <td style={summaryValueStyle}>{fmtMoney(taxSummary.standard.taxAmount)}</td>
                                            </tr>
                                        </>)}
                                        <tr>
                                            <td style={{ ...summaryLabelStyle, fontWeight: 700, fontSize: "14px", backgroundColor: BRAND_LIGHT, color: BRAND_DARK, borderTop: `2px solid ${BRAND}` }}>
                                                合計（税込）
                                            </td>
                                            <td style={{ ...summaryValueStyle, fontWeight: 700, fontSize: "14px", backgroundColor: BRAND_LIGHT, color: BRAND_DARK, borderTop: `2px solid ${BRAND}` }}>
                                                {fmtMoney(taxSummary.grandTotal)}
                                            </td>
                                        </tr>

                                        {/* Adjustments row in preview if exists */}
                                        {customAdjustments && customAdjustments.map((adj: any) => (
                                            <tr key={adj.id}>
                                                <td style={{ ...summaryLabelStyle, color: BRAND_DARK, fontSize: '11px' }}>調整：{adj.label}</td>
                                                <td style={{ ...summaryValueStyle, color: BRAND_DARK, fontSize: '11px' }}>{adj.amount > 0 ? "+" : ""}{fmtMoney(adj.amount)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {/* ── Bank Info ── */}
                        {(isInvoice || isPaymentSummary) && (
                            <div className="bank-info" style={{ marginTop: "40px", borderTop: `1px solid #eee`, paddingTop: "24px", breakInside: "avoid", pageBreakInside: "avoid" }}>
                                <div style={{ fontSize: "12px", fontWeight: "700", color: "#333", marginBottom: "12px" }}>【お振込先】</div>
                                <div style={{ display: "flex", gap: "24px", flexWrap: "wrap" }}>
                                    {/* Account 1 */}
                                    {activeBankAccounts.includes('account1') && companySettings?.bankName && (
                                        <div style={{ flex: 1, minWidth: "220px", padding: "12px", backgroundColor: "#fcfcfc", border: "1px solid #eee", borderRadius: "4px" }}>
                                            <div style={{ fontSize: "10px", color: "#666", marginBottom: "4px", fontWeight: "600" }}>第1口座</div>
                                            <div style={{ fontSize: "12px", fontWeight: "700", color: "#1a1a1a", marginBottom: "4px" }}>
                                                {companySettings?.bankName}　{companySettings?.bankBranch}
                                            </div>
                                            <div style={{ fontSize: "13px", color: "#333", display: "flex", gap: "10px", marginBottom: "4px" }}>
                                                <span>{companySettings?.bankAccountType}</span>
                                                <span style={{ letterSpacing: "0.05em", fontWeight: "600" }}>{companySettings?.bankAccountNumber}</span>
                                            </div>
                                            <div style={{ fontSize: "11px", color: "#555" }}>
                                                口座名義：{companySettings?.bankAccountHolder}
                                            </div>
                                        </div>
                                    )}

                                    {/* Account 2 */}
                                    {activeBankAccounts.includes('account2') && companySettings?.bankName2 && (
                                        <div style={{ flex: 1, minWidth: "220px", padding: "12px", backgroundColor: "#fcfcfc", border: "1px solid #eee", borderRadius: "4px" }}>
                                            <div style={{ fontSize: "10px", color: "#666", marginBottom: "4px", fontWeight: "600" }}>第2口座</div>
                                            <div style={{ fontSize: "12px", fontWeight: "700", color: "#1a1a1a", marginBottom: "4px" }}>
                                                {companySettings?.bankName2}　{companySettings?.bankBranch2}
                                            </div>
                                            <div style={{ fontSize: "13px", color: "#333", display: "flex", gap: "10px", marginBottom: "4px" }}>
                                                <span>{companySettings?.bankAccountType2}</span>
                                                <span style={{ letterSpacing: "0.05em", fontWeight: "600" }}>{companySettings?.bankAccountNumber2}</span>
                                            </div>
                                            <div style={{ fontSize: "11px", color: "#555" }}>
                                                口座名義：{companySettings?.bankAccountHolder2}
                                            </div>
                                        </div>
                                    )}

                                    {/* Account 3 */}
                                    {activeBankAccounts.includes('account3') && companySettings?.bankName3 && (
                                        <div style={{ flex: 1, minWidth: "220px", padding: "12px", backgroundColor: "#fcfcfc", border: "1px solid #eee", borderRadius: "4px" }}>
                                            <div style={{ fontSize: "10px", color: "#666", marginBottom: "4px", fontWeight: "600" }}>第3口座</div>
                                            <div style={{ fontSize: "12px", fontWeight: "700", color: "#1a1a1a", marginBottom: "4px" }}>
                                                {companySettings?.bankName3}　{companySettings?.bankBranch3}
                                            </div>
                                            <div style={{ fontSize: "13px", color: "#333", display: "flex", gap: "10px", marginBottom: "4px" }}>
                                                <span>{companySettings?.bankAccountType3}</span>
                                                <span style={{ letterSpacing: "0.05em", fontWeight: "600" }}>{companySettings?.bankAccountNumber3}</span>
                                            </div>
                                            <div style={{ fontSize: "11px", color: "#555" }}>
                                                口座名義：{companySettings?.bankAccountHolder3}
                                            </div>
                                        </div>
                                    )}
                                </div>
                                {(!isInvoice || showTransferFeeNote) && (
                                    <div style={{ marginTop: "12px", fontSize: "11px", color: "#444" }}>
                                        ※お振込み手数料は御社ご負担でお願いします。
                                    </div>
                                )}
                            </div>
                        )}

                        {/* ── Memo/Seasonal greeting ── */}
                        {memo && !isReceipt && (
                            <div className="memo-section" style={{ marginTop: "24px", padding: "10px 14px", borderLeft: `3px solid ${BRAND}`, fontSize: "11px", color: "#555", lineHeight: "1.8", breakInside: "avoid", pageBreakInside: "avoid" }}>
                                <div style={{ fontWeight: 700, marginBottom: "2px", color: BRAND_DARK }}>備考</div>
                                {memo}
                            </div>
                        )}

                        {/* ── Source Documents Info (For Combined Invoices) ── */}
                        {isInvoice && existingDoc?.sourceDocIds && existingDoc.sourceDocIds.length > 0 && (
                            <div style={{ marginTop: "16px", padding: "8px 12px", backgroundColor: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: "4px", fontSize: "10px", color: "#6b7280", breakInside: "avoid", pageBreakInside: "avoid" }}>
                                <div style={{ fontWeight: 700, marginBottom: "4px" }}>元になった納品書：</div>
                                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                                    {existingDoc.sourceDocIds.map(sid => {
                                        const sdoc = issuedDocuments.find(d => d.id === sid);
                                        return sdoc ? <span key={sid}>[ {sdoc.docNumber} ]</span> : null;
                                    })}
                                </div>
                            </div>
                        )}

                        {/* ── Tax note ── */}
                        {(taxSummary.reduced.subtotal > 0 && !isReceipt) && (
                            <div style={{ marginTop: "16px", fontSize: "10px", color: "#888" }}>
                                ★ 軽減税率（8%）対象品目
                            </div>
                        )}

                        {/* ── Footer ── */}
                        <div style={{
                            marginTop: "auto",
                            display: "flex", justifyContent: "space-between", alignItems: "flex-end",
                            borderTop: `1px solid ${BRAND}`, paddingTop: "12px", paddingBottom: "10mm"
                        }}>
                            <div style={{ fontSize: "11px", color: "#888", fontStyle: "italic", letterSpacing: "0.05em" }}>
                                ヒトとモノをつなぐ架け橋、ウトマチ百貨店
                            </div>
                            <div style={{ fontSize: "10px", color: "#aaa" }}>
                                {companySettings?.companyName}
                            </div>
                        </div>
                    </div>
                    {/* ── End Printable Document ── */}
                    {/* ── Payment History (Only for Invoice) ── */}
                    {isInvoice && (() => {
                        const invoiceDoc = issuedDocuments.find(d => d.docNumber === docNumber);
                        if (!invoiceDoc || invoiceDoc.isTrashed) return null;
                        
                        const payments = invoicePayments.filter(p => !p.isTrashed && p.invoiceId === invoiceDoc.id).sort((a,b) => new Date(b.date).getTime() - new Date(a.date).getTime());
                        if (payments.length === 0) return null;

                        return (
                            <div className="mt-6 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                                <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2">
                                    <Receipt className="w-4 h-4 text-emerald-500" />
                                    入金履歴
                                </h3>
                                <div className="space-y-2">
                                    {payments.map(payment => {
                                        const hasReceipt = issuedDocuments.some(d => d.type === 'receipt' && d.sourceDocId === payment.id && !d.isTrashed);
                                        return (
                                            <div key={payment.id} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100">
                                                <div className="flex flex-col">
                                                    <span className="text-xs text-slate-500 font-medium">{payment.date}</span>
                                                    <div className="flex items-center gap-2 mt-0.5">
                                                        <span className="font-bold text-slate-800">¥{payment.amount.toLocaleString()}</span>
                                                        <span className="text-[10px] bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded">{payment.method}</span>
                                                    </div>
                                                    {payment.notes && <span className="text-[11px] text-slate-500 mt-1">{payment.notes}</span>}
                                                </div>
                                                <div className="flex gap-2">
                                                    {hasReceipt ? (
                                                        <button 
                                                            disabled
                                                            className="px-3 py-1.5 text-[11px] font-bold text-slate-400 bg-slate-100 rounded-lg cursor-not-allowed border border-slate-200"
                                                        >
                                                            領収書発行済
                                                        </button>
                                                    ) : (
                                                        <button 
                                                            disabled={isIssuingReceipt}
                                                            onClick={async () => {
                                                                if (isIssuingReceipt) return;
                                                                setIsIssuingReceipt(true);
                                                                try {
                                                                    const { storeId: pStoreId, supplierId: pSupplierId, recipientName: pRecipientName, period: pPeriod } = invoiceDoc;
                                                                    const newDocNumber = generateDocNumber('receipt', String(new Date().getFullYear()));
                                                                    
                                                                    const newReceiptData: Omit<IssuedDocument, 'id' | 'createdAt'> = {
                                                                        type: 'receipt',
                                                                        docNumber: newDocNumber,
                                                                        status: 'issued',
                                                                        issuedDate: payment.date,
                                                                        period: pPeriod,
                                                                        recipientType: invoiceDoc.recipientType,
                                                                        storeId: pStoreId,
                                                                        supplierId: pSupplierId,
                                                                        recipientName: pRecipientName,
                                                                        totalAmount: payment.amount,
                                                                        taxRate: invoiceDoc.taxRate,
                                                                        paymentMethod: payment.method as any,
                                                                        memo: payment.notes || "お品代として",
                                                                        sourceDocId: payment.id,
                                                                    };
                                                                    
                                                                    await saveIssuedDocument(newReceiptData);
                                                                    
                                                                    // Switch modal view to show the new receipt
                                                                    setCurrentType('receipt');
                                                                    setCurrentDocNumber(newDocNumber);
                                                                } catch (err) {
                                                                    console.error("Failed to issue receipt:", err);
                                                                } finally {
                                                                    setIsIssuingReceipt(false);
                                                                }
                                                            }}
                                                            className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-emerald-600 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 rounded-lg transition-colors border border-emerald-200"
                                                        >
                                                            <Receipt className="w-3.5 h-3.5" />
                                                            {isIssuingReceipt ? "発行中..." : "領収書を発行"}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 bg-slate-50/50 shrink-0">
                    <p className="text-xs text-slate-400">プレビューを確認後、PDFをダウンロードしてください。</p>
                    <div className="flex gap-3">
                        {(() => {
                            if (isInvoice) {
                                const invoiceDoc = issuedDocuments.find(d => d.docNumber === docNumber);
                                if (invoiceDoc && !invoiceDoc.isTrashed) {
                                    const totalPaid = invoicePayments
                                        .filter(p => !p.isTrashed && p.invoiceId === invoiceDoc.id)
                                        .reduce((sum, p) => sum + p.amount, 0);
                                    const balance = Math.max(0, totalWithTax - totalPaid);

                                    if (balance > 0) {
                                        return (
                                            <button
                                                onClick={() => setShowPaymentModal(true)}
                                                className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl transition-all mr-auto"
                                                style={{ backgroundColor: "#14b8a6" }} // Teal color for payment action
                                            >
                                                <CreditCard className="w-4 h-4" />
                                                入金登録
                                            </button>
                                        );
                                    }
                                }
                            }
                            return null;
                        })()}
                        <button onClick={onClose} className="px-5 py-2.5 text-sm font-medium text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-100 transition-colors">
                            閉じる
                        </button>
                        <button
                            onClick={handleDownload}
                            disabled={isGenerating}
                            className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white rounded-xl transition-all disabled:opacity-60"
                            style={{ backgroundColor: BRAND }}
                        >
                            {isGenerating
                                ? <><Loader2 className="w-4 h-4 animate-spin" /> 生成中...</>
                                : <><Download className="w-4 h-4" /> PDFをダウンロード</>
                            }
                        </button>
                    </div>
                </div>
            </div>

            {/* Payment Modal */}
            {showPaymentModal && (() => {
                const invoiceDoc = issuedDocuments.find(d => d.docNumber === docNumber);
                if (!invoiceDoc) return null;
                const totalPaid = invoicePayments
                    .filter(p => !p.isTrashed && p.invoiceId === invoiceDoc.id)
                    .reduce((sum, p) => sum + p.amount, 0);
                const balance = Math.max(0, totalWithTax - totalPaid);
                
                return (
                    <InvoicePaymentModal
                        invoice={invoiceDoc}
                        initialAmount={balance}
                        onClose={() => setShowPaymentModal(false)}
                    />
                );
            })()}
        </div>
    );
}

// ─── Styles ─────────────────────────────────────────────────────────────
const thStyle: React.CSSProperties = {
    padding: "8px 10px",
    color: "#fff",
    fontWeight: 600,
    fontSize: "11px",
    letterSpacing: "0.03em",
};

const tdStyle: React.CSSProperties = {
    padding: "7px 10px",
    borderBottom: "1px solid #e5e5e5",
    fontSize: "12px",
};

const summaryLabelStyle: React.CSSProperties = {
    padding: "5px 12px 5px 8px",
    textAlign: "left",
    color: "#444",
    borderBottom: "1px solid #e5e5e5",
};

const summaryValueStyle: React.CSSProperties = {
    padding: "5px 8px",
    textAlign: "right",
    borderBottom: "1px solid #e5e5e5",
    minWidth: "100px",
};
