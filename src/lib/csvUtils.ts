// src/lib/csvUtils.ts

/**
 * CSV インジェクション（数式インジェクション）対策として、
 * 先頭が =, +, -, @, \t, \r で始まる文字列セルにシングルクォートを付与する。
 */
export function sanitizeCsvCell(val: unknown): string {
    if (val === null || val === undefined) return "";
    if (typeof val === "number" && Number.isFinite(val)) {
        return String(val);
    }
    const str = String(val);
    if (/^[=+\-@\t\r]/.test(str)) {
        return `'${str}`;
    }
    return str;
}

/**
 * Converts an array of objects to a CSV string.
 */
export function convertToCSV<T extends object>(data: T[]): string {
    if (data.length === 0) return "";

    const headers = Object.keys(data[0]) as (keyof T)[];
    const csvRows = [];

    // Header row
    csvRows.push(headers.join(","));

    // Data rows
    for (const row of data) {
        const values = headers.map(header => {
            const val = row[header];
            const escaped = sanitizeCsvCell(val).replace(/"/g, '""');
            return `"${escaped}"`;
        });
        csvRows.push(values.join(","));
    }

    return csvRows.join("\n");
}

/**
 * Parses a CSV string into an array of objects.
 */
export function parseCSV(csvText: string): Record<string, string>[] {
    const rows: string[][] = [];
    let row: string[] = [];
    let value = "";
    let quoted = false;
    let closed = false;
    const text = csvText.replace(/^\uFEFF/, "");
    for (let i = 0; i <= text.length; i++) {
        const char = text[i] ?? "\n";
        if (quoted) {
            if (char !== '"') value += char;
            else if (text[i + 1] === '"') { value += '"'; i++; }
            else { quoted = false; closed = true; }
        } else if (char === "," || char === "\n" || char === "\r") {
            row.push(value);
            value = "";
            closed = false;
            if (char !== ",") {
                if (row.some(cell => cell.trim())) rows.push(row);
                row = [];
            }
        } else if (char === '"' && !value && !closed) {
            quoted = true;
        } else if (closed || char === '"') {
            throw new Error("CSVの引用符が不正です。");
        } else value += char;
    }
    if (quoted) throw new Error("CSVの引用符が閉じていません。");
    const headers = rows.shift()?.map(cell => cell.trim()) ?? [];
    if (new Set(headers).size !== headers.length) throw new Error("CSVの列名が重複しています。");
    return rows.map(cells => {
        if (cells.length !== headers.length) throw new Error("CSVの列数が一致しません。");
        return Object.fromEntries(headers.map((key, index) => [key, cells[index]]));
    });
}

export function productNumbers(row: Record<string, string>) {
    const keys = ["仕入価格", "販売価格", "在庫数", "アラート閾値"];
    if (keys.some(key => !row[key]?.trim() || !Number.isFinite(Number(row[key])))) return null;
    const [costPrice, sellingPrice, stock, alertThreshold] = keys.map(key => Number(row[key]));
    if (costPrice < 0 || sellingPrice < 0 || alertThreshold < 0) return null;
    return { costPrice, sellingPrice, stock, alertThreshold };
}

/**
 * Triggers a file download in the browser.
 */
export function downloadCSV(csvContent: string, fileName: string) {
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
