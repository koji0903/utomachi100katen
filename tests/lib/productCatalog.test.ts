import { describe, expect, it } from "vitest";
import type { Product } from "@/lib/store";
import { compareProducts, matchesProduct } from "@/lib/productCatalog";

describe("商品カタログ", () => {
    const tea = { id: "p1", name: "宇土茶", nameKana: "ウトチャ", variantName: "10袋", janCode: "123456" } as Product;
    it("登録した読みと規格の数値で並べ、読みのない商品も残す", () => {
        const small = { ...tea, id: "p2", variantName: "2袋" };
        const first = { id: "p3", name: "あおさ" } as Product;
        expect([tea, small, first].sort(compareProducts)).toEqual([first, small, tea]);
    });
    it("かなと文字幅をそろえ、複数語をブランド・JAN・規格にも照合する", () => {
        expect(matchesProduct(tea, "ｳﾄﾁｬ　１２３ １０袋 海", "海産")).toBe(true);
        expect(matchesProduct(tea, "うとちゃ 20袋")).toBe(false);
    });
});
