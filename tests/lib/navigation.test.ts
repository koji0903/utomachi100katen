import { describe, expect, it } from "vitest";
import { getLoginDestination, getReportType, getSalesTab, matchesPurchaseDate, recordHref } from "@/lib/navigation";

describe("業務画面のリンク", () => {
    it("ログイン後も絞り込みやアンカーを保持する", () => {
        expect(getLoginDestination("/reports?type=store&date=2026-11-30#report-1"))
            .toBe("/reports?type=store&date=2026-11-30#report-1");
    });
    it.each([null, "https://example.com", "//example.com", "/\\example.com", "/%2fexample.com",
        "/login?next=/sales", "/%6cogin", "/api/weather", "/other/../login"])("不正な戻り先 %s を拒否する", value => {
        expect(getLoginDestination(value)).toBe("/");
    });
    it("売上の個別リンク・日付リンクで実績ログを開く", () => {
        expect(getSalesTab(null, null, "sale-1")).toBe("log");
        expect(getSalesTab("input", "2026-11-30", null)).toBe("log");
        expect(getSalesTab("invalid", null, null)).toBe("input");
        expect(getSalesTab("analysis", null, null)).toBe("analysis");
        expect(recordHref("/sales", "a&b")).toBe("/sales?id=a%26b");
    });
    it("カレンダーからの日報種別を受け取る", () => {
        expect(getReportType("store")).toBe("store");
        expect(getReportType("other")).toBe("all");
    });
    it("発注・入荷・支払日の仕入記録を表示する", () => {
        const purchase = { orderDate: "2026-11-01", receivedDate: "2026-11-02", paymentDate: "2026-11-30" };
        for (const date of Object.values(purchase)) expect(matchesPurchaseDate(purchase, date)).toBe(true);
        expect(matchesPurchaseDate(purchase, "2026-12-01")).toBe(false);
    });
});
