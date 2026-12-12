import type { InventoryAudit } from "./store";

export function assertAuditDraft(record?: { status?: string; isTrashed?: boolean }) {
    if (!record || record.isTrashed) throw new Error("棚卸し記録が見つかりません。");
    if (record.status !== "draft") throw new Error("確定済みの棚卸しは変更できません。一覧から最新の記録を確認してください。");
}

export function auditFields(audit: Pick<InventoryAudit, "items" | "date" | "remarks">) {
    const seen = new Set<string>();
    const items = audit.items.map(item => {
        const diff = item.actualStock - item.expectedStock;
        if (!item.productId || seen.has(item.productId) || !Number.isFinite(item.actualStock)
            || !Number.isFinite(item.expectedStock) || !Number.isFinite(diff)) {
            throw new Error("棚卸し明細の商品重複または数量を確認してください。");
        }
        seen.add(item.productId);
        return { ...item, diff };
    });
    return { items, date: audit.date, remarks: audit.remarks ?? "" };
}
