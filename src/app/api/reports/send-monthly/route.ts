import { NextResponse } from "next/server";
import { z } from "zod";
import nodemailer from "nodemailer";
import { withAuth, parseJson, internalError, logError } from "@/lib/apiAuth";
import { isRecipientAllowed } from "@/lib/emailWhitelist";
import { isValidPdfBase64 } from "@/lib/safeUrl";

const MAX_PDF_BYTES = 15 * 1024 * 1024;

const storeTotalSchema = z.object({
    storeName: z.string().max(200),
    storeTotalQuantity: z.number(),
    storeTotalAmount: z.number(),
}).passthrough();

const summaryDataSchema = z.object({
    grandTotalAmount: z.number(),
    grandTotalQuantity: z.number(),
    totals: z.array(storeTotalSchema).max(500),
    totalExpenses: z.number().optional(),
    netProfit: z.number().optional(),
}).passthrough();

const bodySchema = z.object({
    recipient: z.string().email().max(254),
    month: z.string().min(1).max(32),
    pdfBase64: z.string().min(1),
    summaryData: summaryDataSchema,
});

export const POST = withAuth(async (req, ctx) => {
    const parsed = await parseJson(req, bodySchema);
    if (parsed instanceof NextResponse) return parsed;
    const { recipient, month, pdfBase64, summaryData } = parsed;

    if (pdfBase64.length > MAX_PDF_BYTES) {
        return NextResponse.json({ error: "Attachment too large" }, { status: 413 });
    }

    if (!isValidPdfBase64(pdfBase64)) {
        return NextResponse.json({ error: "Invalid PDF attachment" }, { status: 400 });
    }

    if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
        logError("reports/send-monthly", new Error("mail env missing"));
        return internalError();
    }

    if (!(await isRecipientAllowed(recipient))) {
        return NextResponse.json({ error: "Recipient not allowed" }, { status: 403 });
    }

    try {
        const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {
                user: process.env.GMAIL_USER,
                pass: process.env.GMAIL_APP_PASSWORD,
            },
        });

        await transporter.verify();

        const reportMonth = month.replace(/[\r\n]/g, " ").replace(/-/g, "/");
        const safeMonth = month.replace(/[^0-9A-Za-z._-]/g, "_").slice(0, 32) || "report";
        const subject = `【月次損益レポート】${reportMonth}月分 月次損益（P&L）報告書`;

        const storeBreakdown = summaryData.totals
            .map((s) => `・${s.storeName.padEnd(20)}: ${s.storeTotalQuantity.toLocaleString().padStart(5)}個 / ¥${s.storeTotalAmount.toLocaleString().padStart(10)}`)
            .join("\n");

        const expensesText = summaryData.totalExpenses !== undefined ? `・一般営業経費: ¥${summaryData.totalExpenses.toLocaleString()}` : '';
        const netProfitText = summaryData.netProfit !== undefined ? `・最終純利益: ¥${summaryData.netProfit.toLocaleString()}` : '';

        const textBody = `
ウトマチ 運営担当者 様

${reportMonth}月の月次損益（P&L）レポートをお送りいたします。
売上高、委託手数料、営業経費、および最終損益の集計結果をお知らせいたします。
詳細は添付のPDFファイルをご確認ください。

【${reportMonth}月 損益総合サマリ】
・合計売上高: ¥${summaryData.grandTotalAmount.toLocaleString()}
・合計売上個数: ${summaryData.grandTotalQuantity.toLocaleString()} 個
${expensesText}
${netProfitText}
・対象店舗数: ${summaryData.totals.length} 店舗

【店舗別売上サマリ】
${storeBreakdown}

---
ウトマチプラットフォーム
Automated Reporting System
`.trim();

        const cleanPdfBase64 = pdfBase64.includes("base64,") ? pdfBase64.split("base64,")[1] : pdfBase64;

        const info = await transporter.sendMail({
            from: `"ウトマチプラットフォーム" <${process.env.GMAIL_USER}>`,
            to: recipient,
            subject,
            text: textBody,
            attachments: [
                {
                    filename: `monthly_report_${safeMonth}.pdf`,
                    content: cleanPdfBase64,
                    encoding: "base64",
                },
            ],
        });

        return NextResponse.json({ success: true, messageId: info.messageId });
    } catch (err) {
        logError("reports/send-monthly", err, { uid: ctx.uid });
        return internalError();
    }
});
