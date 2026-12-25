import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { withCronSecret, internalError, logError } from "@/lib/apiAuth";

export const dynamic = "force-dynamic";

/**
 * Vercel Cron Job: 毎日全店舗の天気情報を取得して保存する
 * Schedule: 0 3 * * * (JST 12:00)
 */
export const GET = withCronSecret(async () => {
    if (!adminDb) {
        logError("cron/fetch-weather", new Error("Firebase Admin is not initialized"));
        return internalError();
    }

    const apiKey = process.env.OPENWEATHER_API_KEY;
    if (!apiKey) {
        logError("cron/fetch-weather", new Error("OPENWEATHER_API_KEY not configured"));
        return internalError();
    }

    try {
        // 2. Fetch all stores
        const storesSnap = await adminDb.collection("retailStores").where("isTrashed", "==", false).get();
        const stores = storesSnap.docs.map((doc: any) => ({ id: doc.id, ...doc.data() }));

        const results = {
            total: stores.length,
            success: 0,
            failed: 0,
            skipped: 0,
            details: [] as any[]
        };

        const today = new Date();
        const japanTime = new Date(today.getTime() + (9 * 60 * 60 * 1000)); // JST
        const todayStr = japanTime.toISOString().split('T')[0];

        // 3. Process stores with bounded concurrency and batch Firestore writes
        const CONCURRENCY = 5;
        const writes: Array<{ docId: string; data: Record<string, unknown> }> = [];

        const validStores = stores.filter((store: any) => {
            const { lat, lng } = store;
            const latNum = Number(lat);
            const lngNum = Number(lng);
            if (
                lat === undefined || lat === null || lat === "" ||
                lng === undefined || lng === null || lng === "" ||
                !Number.isFinite(latNum) || !Number.isFinite(lngNum) ||
                latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180
            ) {
                results.skipped++;
                return false;
            }
            return true;
        });

        for (let i = 0; i < validStores.length; i += CONCURRENCY) {
            const chunk = validStores.slice(i, i + CONCURRENCY);
            await Promise.allSettled(
                chunk.map(async (store: any) => {
                    const latNum = Number(store.lat);
                    const lngNum = Number(store.lng);
                    const name = store.name;
                    try {
                        const weatherUrl = `https://api.openweathermap.org/data/2.5/forecast?lat=${latNum}&lon=${lngNum}&appid=${apiKey}&units=metric&lang=ja`;
                        const weatherRes = await fetch(weatherUrl, {
                            cache: "no-store",
                            signal: AbortSignal.timeout(8000),
                        });
                        if (!weatherRes.ok) throw new Error(`Weather API Error: ${weatherRes.status}`);

                        const data = await weatherRes.json();
                        const first = data.list?.[0];
                        const todayForecasts = (data.list || []).filter((item: any) => {
                            if (!item.dt) return false;
                            const jstDate = new Date(item.dt * 1000 + 9 * 60 * 60 * 1000).toISOString().split('T')[0];
                            return jstDate === todayStr;
                        });

                        let tempMin = first?.main?.temp_min ?? 0;
                        let tempMax = first?.main?.temp_max ?? 0;

                        if (todayForecasts.length > 0) {
                            tempMin = Math.min(...todayForecasts.map((f: any) => f.main.temp_min));
                            tempMax = Math.max(...todayForecasts.map((f: any) => f.main.temp_max));
                        }

                        const weatherData = {
                            storeId: store.id,
                            date: todayStr,
                            weather: first?.weather?.[0]?.description ?? "不明",
                            weatherMain: first?.weather?.[0]?.main ?? "Clear",
                            temp: Math.round(first?.main?.temp ?? 0),
                            tempMin: Math.round(tempMin),
                            tempMax: Math.round(tempMax),
                            humidity: first?.main?.humidity ?? 0,
                            windSpeed: Math.round((first?.wind?.speed ?? 0) * 10) / 10,
                            updatedAt: new Date().toISOString()
                        };

                        writes.push({ docId: `${store.id}_${todayStr}`, data: weatherData });
                        results.success++;
                        results.details.push({ store: name, status: "success" });
                    } catch (err) {
                        logError("cron/fetch-weather:store", err, { storeId: store.id });
                        results.failed++;
                        results.details.push({ store: name, status: "failed" });
                    }
                })
            );
        }

        const BATCH_SIZE = 400;
        for (let i = 0; i < writes.length; i += BATCH_SIZE) {
            const batch = adminDb.batch();
            for (const w of writes.slice(i, i + BATCH_SIZE)) {
                batch.set(adminDb.collection("daily_weather").doc(w.docId), w.data, { merge: true });
            }
            await batch.commit();
        }

        return NextResponse.json(results);

    } catch (err) {
        logError("cron/fetch-weather", err);
        return NextResponse.json({ error: "Internal server error" }, { status: 500 });
    }
});
