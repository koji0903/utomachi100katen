import { describe, expect, it } from "vitest";
import { cancelAllConfirms, confirmDialog, getCurrentConfirm, settleConfirm } from "../../src/lib/confirmDialog";

describe("confirmDialog", () => {
    it("順番に表示し、それぞれの結果を返す", async () => {
        const first = confirmDialog("1件目");
        const second = confirmDialog("2件目", { tone: "danger" });
        const firstId = getCurrentConfirm()!.id;
        settleConfirm(firstId, true);
        settleConfirm(firstId, false); // 二重操作は次の確認に影響しない
        expect(getCurrentConfirm()?.message).toBe("2件目");
        settleConfirm(getCurrentConfirm()!.id, false);
        expect(await first).toBe(true);
        expect(await second).toBe(false);
        expect(getCurrentConfirm()).toBeNull();
    });

    it("一括キャンセルはすべて false になる", async () => {
        const pending = [confirmDialog("a"), confirmDialog("b")];
        cancelAllConfirms();
        expect(await Promise.all(pending)).toEqual([false, false]);
        expect(getCurrentConfirm()).toBeNull();
    });
});
