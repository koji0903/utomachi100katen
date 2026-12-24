"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { AlertTriangle, HelpCircle } from "lucide-react";
import {
    cancelAllConfirms, getCurrentConfirm, settleConfirm, subscribeConfirm, type ConfirmRequest,
} from "@/lib/confirmDialog";

export function ConfirmDialogContainer() {
    const request = useSyncExternalStore(subscribeConfirm, getCurrentConfirm, () => null);
    const pathname = usePathname();

    // 別の画面へ移動したら、前の画面の操作は実行しない
    useEffect(() => () => cancelAllConfirms(), [pathname]);

    return request ? <ConfirmDialog key={request.id} request={request} /> : null;
}

function ConfirmDialog({ request }: { request: ConfirmRequest }) {
    const ref = useRef<HTMLDialogElement>(null);
    const danger = request.tone === "danger";
    const Icon = danger ? AlertTriangle : HelpCircle;

    useEffect(() => {
        const dialog = ref.current;
        const previous = document.activeElement as HTMLElement | null;
        if (dialog && !dialog.open) dialog.showModal();
        return () => {
            dialog?.close();
            previous?.focus?.();
        };
    }, []);

    return (
        <dialog
            ref={ref}
            aria-labelledby="confirm-dialog-title"
            aria-describedby="confirm-dialog-message"
            onCancel={event => { event.preventDefault(); settleConfirm(request.id, false); }}
            // ブラウザ側で強制的に閉じられた場合もキャンセル扱いにする
            onClose={event => { if (!event.currentTarget.open) settleConfirm(request.id, false); }}
            // 背面の画面のキーボード操作（Esc・⌘K など）には伝えない
            onKeyDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
            className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/60 backdrop:backdrop-blur-sm print:hidden"
        >
            <div className="flex gap-4 p-6">
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${danger ? "bg-red-50 text-red-600" : "bg-blue-50 text-blue-600"}`}>
                    <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                    <h2 id="confirm-dialog-title" className="font-bold">{request.title ?? "確認"}</h2>
                    <p id="confirm-dialog-message" className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-slate-600">
                        {request.message}
                    </p>
                </div>
            </div>
            <div className="flex flex-col-reverse gap-2 bg-slate-50 px-6 py-4 sm:flex-row sm:justify-end">
                {/* 誤操作を防ぐため、先頭（初期フォーカス）はキャンセル側 */}
                <button
                    type="button"
                    onClick={() => settleConfirm(request.id, false)}
                    className="min-h-11 rounded-xl border border-slate-200 bg-white px-5 text-sm font-bold text-slate-600 hover:bg-slate-100"
                >
                    キャンセル
                </button>
                <button
                    type="button"
                    // ダブルクリックの2打目では確定させない
                    onClick={event => { if (event.detail <= 1) settleConfirm(request.id, true); }}
                    className={`min-h-11 rounded-xl px-5 text-sm font-bold text-white ${danger ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}
                >
                    {request.confirmLabel ?? "OK"}
                </button>
            </div>
        </dialog>
    );
}
