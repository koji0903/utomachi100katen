export function getLoginDestination(value: string | null): string {
    if (!value?.startsWith('/') || /^\/[\/\\]/.test(value) || /[\\\s\x00-\x1f]/.test(value)) return '/';
    const base = 'https://local.invalid';
    const url = new URL(value, base);
    const path = decodePath(url.pathname);
    if (url.origin !== base || !path || /^\/(?:login|api)(?:\/|$)/i.test(path) || /^\/[\/\\]/.test(path)) return '/';
    return url.pathname + url.search + url.hash;
}

function decodePath(path: string): string | null {
    try {
        return decodeURIComponent(path);
    } catch {
        return null;
    }
}

export function recordHref(path: string, id: string): string {
    return `${path}?${new URLSearchParams({ id })}`;
}

export function getSalesTab(tab: string | null, date: string | null, id: string | null) {
    if (date || id) return 'log';
    if (tab === 'log' || tab === 'analysis' || tab === 'input') return tab;
    return 'input';
}

export function consumeNavigationParams(...keys: string[]) {
    const url = new URL(window.location.href);
    for (const key of keys) url.searchParams.delete(key);
    window.history.replaceState(null, '', url);
}

export function getReportType(type: string | null) {
    return type === 'office' || type === 'store' || type === 'activity' ? type : 'all';
}

export function matchesPurchaseDate(purchase: {
    orderDate: string;
    arrivalDate?: string;
    receivedDate?: string;
    paymentDate?: string;
}, date: string | null) {
    return !date || [purchase.orderDate, purchase.arrivalDate, purchase.receivedDate, purchase.paymentDate].includes(date);
}
