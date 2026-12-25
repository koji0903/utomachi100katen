"use client";

import { useEffect } from "react";

export default function AppError({
    error,
    reset,
}: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    useEffect(() => {
        console.error("[AppError]", {
            name: error.name,
            message: error.message,
            digest: error.digest,
        });
    }, [error]);

    return (
        <div className="min-h-[60dvh] flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-6 text-center shadow-sm">
                <h2 className="text-xl font-black text-slate-900 mb-2">
                    画面の表示中にエラーが発生しました
                </h2>
                <p className="text-sm text-slate-600 mb-6">
                    通信状態をご確認のうえ再読み込みをお試しください。解消しない場合は管理者へご連絡ください。
                </p>
                <button
                    type="button"
                    onClick={reset}
                    className="min-h-11 px-6 py-2.5 bg-[#1e3a8a] text-white text-sm font-bold rounded-xl hover:bg-blue-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1e3a8a] focus-visible:ring-offset-2"
                >
                    再読み込みする
                </button>
            </div>
        </div>
    );
}
