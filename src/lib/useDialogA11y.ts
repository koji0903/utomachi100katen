"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(", ");

interface UseDialogA11yOptions {
    isOpen: boolean;
    onClose: () => void;
    closeOnEscape?: boolean;
}

/**
 * モーダル／ダイアログに Esc 閉じ・フォーカストラップ・閉鎖時フォーカス復帰を付与する共通フック。
 * 既存レイアウトを変更せず `ref={dialogRef} role="dialog" aria-modal="true"` だけで適用できる。
 */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>({
    isOpen,
    onClose,
    closeOnEscape = true,
}: UseDialogA11yOptions): RefObject<T | null> {
    const containerRef = useRef<T | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        if (!isOpen) return;

        const previousActive = document.activeElement as HTMLElement | null;
        const container = containerRef.current;

        // 初回フォーカスがモーダル外にあれば内部の先頭フォーカス可能要素（またはコンテナ）へ移動
        if (container && !container.contains(document.activeElement)) {
            const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
            if (focusables.length > 0) {
                focusables[0].focus();
            } else {
                if (!container.hasAttribute("tabindex")) {
                    container.setAttribute("tabindex", "-1");
                }
                container.focus();
            }
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (closeOnEscape && event.key === "Escape") {
                // ネイティブ <dialog>（ConfirmDialogContainer）が開いている場合はそちらを優先
                if (document.querySelector("dialog[open]")) return;
                event.preventDefault();
                onCloseRef.current();
                return;
            }

            if (event.key !== "Tab" || !container) return;
            if (document.querySelector("dialog[open]")) return;

            const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
                .filter((el) => el.offsetParent !== null || el === document.activeElement);
            if (focusables.length === 0) {
                event.preventDefault();
                return;
            }

            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            const active = document.activeElement as HTMLElement | null;

            if (event.shiftKey) {
                if (!active || active === first || !container.contains(active)) {
                    event.preventDefault();
                    last.focus();
                }
            } else {
                if (!active || active === last || !container.contains(active)) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("keydown", handleKeyDown);
            if (previousActive && typeof previousActive.focus === "function" && previousActive.isConnected) {
                previousActive.focus();
            }
        };
    }, [isOpen, closeOnEscape]);

    return containerRef;
}
