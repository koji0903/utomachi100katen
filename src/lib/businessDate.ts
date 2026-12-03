export function japanDate(daysAgo = 0, now = new Date()) {
    const day = new Date(now.getTime() - daysAgo * 86_400_000);
    return day.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
}
