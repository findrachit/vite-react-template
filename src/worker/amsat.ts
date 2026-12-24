/**
 * AMSAT Live OSCAR Satellite Status Integration
 * API Docs: https://status.amsat.org/api/v1/overview.php
 *
 * Usage Guidelines followed:
 * - Descriptive User-Agent header
 * - Poll upstream no more often than every 5 minutes (enforced via KV + memory cache)
 */

export const AMSAT_API_BASE = "https://status.amsat.org/api/v1";
export const AMSAT_STATUS_KV_KEY = "amsat:status:48h:v1";
export const AMSAT_WINDOW_HOURS = 48;
export const AMSAT_CACHE_FRESH_MS = 10 * 60 * 1000; // 10 minutes
export const AMSAT_MIN_POLL_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes (API TOS minimum)
const AMSAT_KV_TTL_SECONDS = 24 * 3600; // Keep stale fallback in KV up to 24h

interface AmsatCatalogItem {
	id: number;
	name: string;
	display_name: string;
	website?: string;
	norad_cat_id: number | null;
}

interface AmsatSummaryItem {
	name: string;
	satellite_display_name: string;
	report: "Heard" | "Crew Active" | "Telemetry Only" | "Not Heard" | string;
	report_count: number;
	latest_observation_time?: string;
	latest_reported_time?: string;
}

export interface AmsatModeSummary {
	amsatName: string;
	displayName: string;
	baseName: string;
	modeTag: string;
	noradId: number | null;
	website?: string;
	isActive: boolean;
	heardCount: number;
	telemetryOnlyCount: number;
	notHeardCount: number;
	latestActiveTime?: string;
	latestReportTime?: string;
}

export interface AmsatStatusPayload {
	hours: number;
	fetchedAt: string;
	source: "amsat-live" | "kv-cache" | "memory-cache" | "stale-fallback";
	entries: AmsatModeSummary[];
}

let memoryCache: AmsatStatusPayload | null = null;
let lastUpstreamPollMs = 0;

function parseDisplayNameParts(displayName: string): { baseName: string; modeTag: string } {
	const match = displayName.match(/^(.*?)\s*\[([^\]]+)\]\s*$/);
	if (match) {
		return {
			baseName: match[1].trim(),
			modeTag: match[2].trim(),
		};
	}
	return {
		baseName: displayName.trim(),
		modeTag: "",
	};
}

function maxIsoTime(a?: string, b?: string): string | undefined {
	if (!a) return b;
	if (!b) return a;
	const ta = Date.parse(a);
	const tb = Date.parse(b);
	if (isNaN(ta)) return b;
	if (isNaN(tb)) return a;
	return tb > ta ? b : a;
}

async function fetchAmsatJson<T>(path: string, timeoutMs = 5000): Promise<T> {
	const controller = new AbortController();
	const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

	try {
		const res = await fetch(`${AMSAT_API_BASE}${path}`, {
			signal: controller.signal,
			headers: {
				Accept: "application/json",
				"User-Agent": "AstroPass/1.0 (+https://status.amsat.org/api/v1/overview.php)",
			},
		});

		if (!res.ok) {
			throw new Error(`AMSAT API ${path} returned HTTP ${res.status}`);
		}

		return (await res.json()) as T;
	} finally {
		clearTimeout(timeoutId);
	}
}

function buildNormalizedEntries(
	catalog: AmsatCatalogItem[],
	summary: AmsatSummaryItem[]
): AmsatModeSummary[] {
	const map = new Map<string, AmsatModeSummary>();

	for (const cat of catalog) {
		if (!cat || !cat.name) continue;
		const displayName = cat.display_name || cat.name.replace(/_/g, " ");
		const { baseName, modeTag } = parseDisplayNameParts(displayName);
		map.set(cat.name, {
			amsatName: cat.name,
			displayName,
			baseName,
			modeTag,
			noradId: typeof cat.norad_cat_id === "number" ? cat.norad_cat_id : null,
			website: cat.website || undefined,
			isActive: false,
			heardCount: 0,
			telemetryOnlyCount: 0,
			notHeardCount: 0,
		});
	}

	const nowMs = Date.now();
	const windowMs = AMSAT_WINDOW_HOURS * 3600 * 1000;

	for (const row of summary) {
		if (!row || !row.name) continue;
		let entry = map.get(row.name);
		if (!entry) {
			const displayName = row.satellite_display_name || row.name.replace(/_/g, " ");
			const { baseName, modeTag } = parseDisplayNameParts(displayName);
			entry = {
				amsatName: row.name,
				displayName,
				baseName,
				modeTag,
				noradId: null,
				isActive: false,
				heardCount: 0,
				telemetryOnlyCount: 0,
				notHeardCount: 0,
			};
			map.set(row.name, entry);
		}

		const count = typeof row.report_count === "number" && row.report_count > 0 ? row.report_count : 0;
		const reportTime = row.latest_reported_time || row.latest_observation_time;
		entry.latestReportTime = maxIsoTime(entry.latestReportTime, reportTime);

		if (row.report === "Heard" || row.report === "Crew Active") {
			entry.heardCount += count;
			entry.latestActiveTime = maxIsoTime(entry.latestActiveTime, reportTime);
			const activeMs = entry.latestActiveTime ? Date.parse(entry.latestActiveTime) : nowMs;
			if (entry.heardCount > 0 && (!isNaN(activeMs) ? nowMs - activeMs <= windowMs : true)) {
				entry.isActive = true;
			}
		} else if (row.report === "Telemetry Only") {
			entry.telemetryOnlyCount += count;
		} else if (row.report === "Not Heard") {
			entry.notHeardCount += count;
		}
	}

	// Only return entries that have at least one report in the 48h window to keep payload lean
	return Array.from(map.values()).filter(
		(e) => e.heardCount > 0 || e.telemetryOnlyCount > 0 || e.notHeardCount > 0
	);
}

/**
 * Retrieves AMSAT 48-hour satellite transmitter activity summaries.
 * Respects AMSAT's minimum 5-minute poll interval via memory & Workers KV caching.
 */
export async function getAmsatStatusSummary(
	env?: Env,
	options?: { forceRefresh?: boolean }
): Promise<AmsatStatusPayload> {
	const nowMs = Date.now();
	const forceRefresh = options?.forceRefresh === true;
	const maxAllowedAgeMs = forceRefresh ? AMSAT_MIN_POLL_INTERVAL_MS : AMSAT_CACHE_FRESH_MS;

	// 1. Check in-memory cache first
	if (memoryCache) {
		const memAge = nowMs - Date.parse(memoryCache.fetchedAt);
		if (!isNaN(memAge) && memAge < maxAllowedAgeMs) {
			return { ...memoryCache, source: "memory-cache" };
		}
	}

	// 2. Check Cloudflare Workers KV cache
	let kvCached: AmsatStatusPayload | null = null;
	if (env?.SATELLITES_KV) {
		try {
			const cached = (await env.SATELLITES_KV.get(AMSAT_STATUS_KV_KEY, "json")) as AmsatStatusPayload | null;
			if (cached && Array.isArray(cached.entries) && cached.fetchedAt) {
				kvCached = cached;
				const kvAge = nowMs - Date.parse(cached.fetchedAt);
				if (!isNaN(kvAge) && kvAge < maxAllowedAgeMs) {
					memoryCache = cached;
					return { ...cached, source: "kv-cache" };
				}
			}
		} catch (err) {
			console.warn("AMSAT KV cache read error:", err);
		}
	}

	// 3. Enforce strict 5-minute minimum upstream poll interval
	if (nowMs - lastUpstreamPollMs < AMSAT_MIN_POLL_INTERVAL_MS) {
		if (memoryCache) return { ...memoryCache, source: "memory-cache" };
		if (kvCached) return { ...kvCached, source: "kv-cache" };
	}

	// 4. Query AMSAT catalog and 48h summary concurrently
	lastUpstreamPollMs = nowMs;
	try {
		const [catalogRes, summaryRes] = await Promise.all([
			fetchAmsatJson<{ data?: AmsatCatalogItem[] }>("/catalog.php"),
			fetchAmsatJson<{ data?: AmsatSummaryItem[] }>(`/summary.php?hours=${AMSAT_WINDOW_HOURS}`),
		]);

		const catalog = Array.isArray(catalogRes?.data) ? catalogRes.data : [];
		const summary = Array.isArray(summaryRes?.data) ? summaryRes.data : [];
		const entries = buildNormalizedEntries(catalog, summary);

		const payload: AmsatStatusPayload = {
			hours: AMSAT_WINDOW_HOURS,
			fetchedAt: new Date().toISOString(),
			source: "amsat-live",
			entries,
		};

		memoryCache = payload;

		if (env?.SATELLITES_KV) {
			try {
				await env.SATELLITES_KV.put(AMSAT_STATUS_KV_KEY, JSON.stringify(payload), {
					expirationTtl: AMSAT_KV_TTL_SECONDS,
				});
			} catch (err) {
				console.warn("AMSAT KV cache write error:", err);
			}
		}

		return payload;
	} catch (err) {
		console.warn("Failed to fetch AMSAT status:", err);
		if (kvCached) {
			return { ...kvCached, source: "stale-fallback" };
		}
		if (memoryCache) {
			return { ...memoryCache, source: "stale-fallback" };
		}
		return {
			hours: AMSAT_WINDOW_HOURS,
			fetchedAt: new Date().toISOString(),
			source: "stale-fallback",
			entries: [],
		};
	}
}
