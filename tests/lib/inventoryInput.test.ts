import { expect, it } from "vitest";
import { assertAuditDraft, auditFields } from "../../src/lib/auditFields";
import { convertToCSV, parseCSV, productNumbers } from "../../src/lib/csvUtils";

const item = { productId: "a", productName: "商品", expectedStock: 3, actualStock: 0, diff: 9 };
const draft = { date: "2026-12-12", items: [item], remarks: "確認" };
it("確定時の実数で差異を再計算し、入力を変更しない", () => {
    expect(auditFields(draft)).toEqual({ ...draft, items: [{ ...item, diff: -3 }] });
    expect(item.diff).toBe(9);
});
it("確定済み・削除済み・不存在の棚卸しは保存しない", () => {
    expect(() => assertAuditDraft({ status: "draft" })).not.toThrow();
    for (const data of [undefined, { status: "completed" }, { status: "draft", isTrashed: true }]) {
        expect(() => assertAuditDraft(data)).toThrow();
    }
});
it("重複商品や非数値を在庫に加算しない", () => {
    expect(() => auditFields({ ...draft, items: [item, item] })).toThrow();
    expect(() => auditFields({ ...draft, items: [{ ...item, actualStock: NaN }] })).toThrow();
});
it("商品CSVの改行・引用符・カンマ・よみがなを保持", () => {
    const rows = [{ ID: "a", 商品名: '海苔,"特選"\r\n大', よみがな: "のり" }];
    expect(parseCSV("\uFEFF" + convertToCSV(rows))).toEqual(rows);
});
it.each(['a,b\n"abc', 'a,b\n1', 'a,a\n1,2'])("壊れたCSVを拒否 %s", csv => {
    expect(() => parseCSV(csv)).toThrow();
});
it("在庫ゼロ・負在庫・閾値ゼロと不正値を区別", () => {
    const row = { 仕入価格: "0", 販売価格: "100", 在庫数: "-1", アラート閾値: "0" };
    expect(productNumbers(row)).toMatchObject({ stock: -1, alertThreshold: 0 });
    expect(productNumbers({ ...row, 在庫数: "0" })?.stock).toBe(0);
    for (const value of [" ", "NaN", "Infinity", "abc"]) expect(productNumbers({ ...row, 在庫数: value })).toBeNull();
});
