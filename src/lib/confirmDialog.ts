// window.confirm の代わりに使う、アプリ内確認ダイアログの呼び出し口。
// 表示は ConfirmDialogContainer（ルートレイアウトに1つ）が担当する。

export interface ConfirmOptions {
    title?: string;
    confirmLabel?: string;
    /** danger: 削除など元に戻しにくい操作（赤いボタン） */
    tone?: "default" | "danger";
}

export interface ConfirmRequest extends ConfirmOptions {
    id: number;
    message: string;
    resolve: (result: boolean) => void;
}

let queue: ConfirmRequest[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(listener => listener());

export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
    return new Promise(resolve => {
        queue = [...queue, { ...options, id: nextId++, message, resolve }];
        emit();
    });
}

/** 指定した確認を一度だけ完了させる。処理済みのIDは無視する。 */
export function settleConfirm(id: number, result: boolean) {
    const request = queue.find(item => item.id === id);
    if (!request) return;
    queue = queue.filter(item => item.id !== id);
    request.resolve(result);
    emit();
}

/** 画面遷移時など、残っている確認をすべてキャンセル扱いにする。 */
export function cancelAllConfirms() {
    const pending = queue;
    if (!pending.length) return;
    queue = [];
    pending.forEach(request => request.resolve(false));
    emit();
}

export const getCurrentConfirm = (): ConfirmRequest | null => queue[0] ?? null;

export function subscribeConfirm(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}
