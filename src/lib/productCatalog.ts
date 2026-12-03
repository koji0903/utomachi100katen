import type { Product } from "./store";

const japaneseOrder = new Intl.Collator("ja", { numeric: true });

function normalize(value: string) {
    return value.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g,
        char => String.fromCharCode(char.charCodeAt(0) - 0x60)).trim();
}

export function compareProducts(a: Product, b: Product) {
    return japaneseOrder.compare(normalize(a.nameKana?.trim() || a.name), normalize(b.nameKana?.trim() || b.name))
        || japaneseOrder.compare(a.name, b.name)
        || japaneseOrder.compare(a.variantName ?? "", b.variantName ?? "")
        || japaneseOrder.compare(a.id, b.id);
}

export function matchesProduct(product: Product, query: string, ...extra: string[]) {
    const fields = normalize([product.name, product.nameKana, product.variantName, product.id,
        product.janCode, product.amazonSku, ...extra].filter(Boolean).join(" "));
    return normalize(query).split(/\s+/).every(word => fields.includes(word));
}
