"use client";

import { useEffect } from "react";

export default function GlobalError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error("[GlobalError]", {
            name: error.name,
            message: error.message,
            digest: error.digest,
        });
    }, [error]);

    return (
        <html lang="ja">
            <body className="bg-slate-50 text-slate-800 antialiased">
                <div className="min-h-dvh flex items-center justify-center p-6">
                    <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
                        <h1 className="text-xl font-black text-slate-900 mb-2">
                            アプリケーションエラーが発生しました
                        </h1>
                        <p className="text-sm text-slate-600 mb-6">
                            予期しないエラーが発生しました。再読み込みしても解消しない場合は管理者へご連絡ください。
                        </p>
                        <button
                            type="button"
                            onClick={reset}
                            className="min-h-11 px-6 py-2.5 bg-[#1e3a8a] text-white text-sm font-bold rounded-xl hover:bg-blue-800 transition-colors"
                        >
                            再読み込みする
                        </button>
                    </div>
                </div>
            </body>
        </html>
    );
}
