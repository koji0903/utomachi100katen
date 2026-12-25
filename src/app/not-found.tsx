import Link from "next/link";

export default function NotFound() {
    return (
        <div className="min-h-[60dvh] flex items-center justify-center p-6">
            <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
                <p className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2">404 Not Found</p>
                <h1 className="text-xl font-black text-slate-900 mb-2">ページが見つかりません</h1>
                <p className="text-sm text-slate-600 mb-6">
                    指定されたURLは存在しないか、移動された可能性があります。
                </p>
                <Link
                    href="/"
                    className="inline-flex items-center justify-center min-h-11 px-6 py-2.5 bg-[#1e3a8a] text-white text-sm font-bold rounded-xl hover:bg-blue-800 transition-colors"
                >
                    ダッシュボードへ戻る
                </Link>
            </div>
        </div>
    );
}
