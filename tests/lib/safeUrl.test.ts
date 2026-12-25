import { describe, expect, it } from "vitest";
import { isAllowedStoragePath, isSafeHttpUrl, isTrustedStorageUrl, isValidPdfBase64, toSafeHttpUrl } from "@/lib/safeUrl";

describe("safeUrl", () => {
    it("http/https URL のみ安全と判定し、javascript: や data: を拒否する", () => {
        expect(isSafeHttpUrl("https://example.com/doc")).toBe(true);
        expect(isSafeHttpUrl("http://example.com/doc")).toBe(true);
        expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
        expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(false);
        expect(isSafeHttpUrl("")).toBe(false);
        expect(toSafeHttpUrl("javascript:alert(1)")).toBeUndefined();
        expect(toSafeHttpUrl("https://example.com/a")).toBe("https://example.com/a");
    });

    it("Firebase Storage ホストのみ信頼されたストレージURLとして許可する", () => {
        expect(
            isTrustedStorageUrl("https://firebasestorage.googleapis.com/v0/b/utomachi100katen/o/file.pdf?alt=media")
        ).toBe(true);
        expect(isTrustedStorageUrl("https://storage.googleapis.com/utomachi100katen/file.pdf")).toBe(true);
        expect(isTrustedStorageUrl("https://evil.example.com/file.html")).toBe(false);
        expect(isTrustedStorageUrl("data:text/html,<h1>xss</h1>")).toBe(false);
        expect(isTrustedStorageUrl("http://firebasestorage.googleapis.com/v0/b/x/o/y")).toBe(false);
    });

    it("PDF Base64 の %PDF- マジックバイトを検証する", () => {
        const validPdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj").toString("base64");
        const htmlPayload = Buffer.from("<html><script>alert(1)</script></html>").toString("base64");

        expect(isValidPdfBase64(validPdf)).toBe(true);
        expect(isValidPdfBase64(`data:application/pdf;base64,${validPdf}`)).toBe(true);
        expect(isValidPdfBase64(htmlPayload)).toBe(false);
        expect(isValidPdfBase64("not-valid-base64!!!")).toBe(false);
        expect(isValidPdfBase64("")).toBe(false);
    });

    it("許可されたストレージパスのみ受理し、パストラバーサルや未許可フォルダを拒否する", () => {
        expect(isAllowedStoragePath("print-archives/1700000000_doc.pdf")).toBe(true);
        expect(isAllowedStoragePath("invoices/2026/inv-001.pdf")).toBe(true);
        expect(isAllowedStoragePath("reports/activity/photo.jpg")).toBe(true);
        expect(isAllowedStoragePath("print-archives/../secrets/key.json")).toBe(false);
        expect(isAllowedStoragePath("/print-archives/doc.pdf")).toBe(false);
        expect(isAllowedStoragePath("unknown-folder/doc.pdf")).toBe(false);
        expect(isAllowedStoragePath("print-archives")).toBe(false);
        expect(isAllowedStoragePath("")).toBe(false);
    });
});
