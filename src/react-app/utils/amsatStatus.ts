import type {
	AmsatModeSummary,
	AmsatTransmitterStatus,
	SatelliteTransmission,
} from "../types";

const TWO_DAYS_MS = 48 * 3600 * 1000;

export interface SatelliteIdentity {
	noradId?: number;
	name?: string;
	displayName?: string;
}

function stripDiacritics(input: string): string {
	return input.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeToken(input: string): string {
	return stripDiacritics(input)
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "");
}

function extractSatelliteTokens(sat: SatelliteIdentity): Set<string> {
	const tokens = new Set<string>();
	const sources = [sat.name, sat.displayName].filter((s): s is string => Boolean(s && s.trim()));

	for (const raw of sources) {
		const full = normalizeToken(raw);
		if (full.length >= 2) tokens.add(full);

		// Split on parens, slashes, commas, pipes, colons
		const segments = raw.split(/[()/|,[\]]+/);
		for (const seg of segments) {
			const cleaned = seg.trim();
			if (!cleaned) continue;
			const norm = normalizeToken(cleaned);
			if (norm.length >= 2) tokens.add(norm);
		}
	}

	return tokens;
}

/**
 * Finds all AMSAT status entries belonging to a satellite (by NORAD ID,
 * or by exact name/alias token when AMSAT catalog omits norad_cat_id).
 */
export function findCandidateAmsatEntries(
	satellite: SatelliteIdentity | null | undefined,
	amsatEntries: AmsatModeSummary[]
): AmsatModeSummary[] {
	if (!satellite || !amsatEntries || amsatEntries.length === 0) return [];

	const noradId = satellite.noradId;
	const tokens = extractSatelliteTokens(satellite);

	return amsatEntries.filter((entry) => {
		if (typeof entry.noradId === "number") {
			return noradId !== undefined && entry.noradId === noradId;
		}
		if (tokens.size === 0 || !entry.baseName) return false;
		const entryToken = normalizeToken(entry.baseName);
		return entryToken.length >= 2 && tokens.has(entryToken);
	});
}

function parseFirstFreqMhz(text?: string): number | null {
	if (!text) return null;
	const m = text.match(/(\d+(?:\.\d+)?)\s*(GHz|MHz|kHz)/i);
	if (!m) return null;
	const val = parseFloat(m[1]);
	if (isNaN(val) || val <= 0) return null;
	const unit = m[2].toLowerCase();
	if (unit === "ghz") return val * 1000;
	if (unit === "khz") return val / 1000;
	return val;
}

function bandFromMhz(mhz: number | null): string | undefined {
	if (mhz === null || isNaN(mhz) || mhz <= 0) return undefined;
	if (mhz >= 3 && mhz < 30) return "HF";
	if (mhz >= 30 && mhz < 300) return "VHF";
	if (mhz >= 300 && mhz < 1000) return "UHF";
	if (mhz >= 1000 && mhz < 2000) return "L-Band";
	if (mhz >= 2000 && mhz < 4000) return "S-Band";
	if (mhz >= 4000 && mhz < 8000) return "C-Band";
	if (mhz >= 8000 && mhz < 12000) return "X-Band";
	return undefined;
}

function isAmateurFrequencyMhz(mhz: number | null): boolean {
	if (mhz === null) return true; // If frequency isn't specified, don't reject on band alone
	return (
		(mhz >= 28 && mhz <= 29.7) || // 10m
		(mhz >= 144 && mhz <= 148) || // 2m
		(mhz >= 430 && mhz <= 440) || // 70cm
		(mhz >= 1240 && mhz <= 1300) || // 23cm
		(mhz >= 2300 && mhz <= 2450) || // 13cm
		(mhz >= 5650 && mhz <= 5850) || // 5cm
		(mhz >= 10450 && mhz <= 10500) // 3cm
	);
}

interface TransmissionTraits {
	combinedText: string;
	typeLower: string;
	modeLower: string;
	descLower: string;
	downlinkBand?: string;
	uplinkBand?: string;
	downlinkMhz: number | null;
	uplinkMhz: number | null;
}

function extractTransmissionTraits(tx: SatelliteTransmission): TransmissionTraits {
	const typeLower = (tx.type || "").toLowerCase();
	const modeLower = (tx.mode || "").toLowerCase();
	const descLower = (tx.description || "").toLowerCase();
	const freqStr = tx.frequency || "";

	// Determine downlink MHz
	let downlinkMhz = parseFirstFreqMhz(tx.downlink);
	if (downlinkMhz === null) {
		const downSegment = freqStr.split("/").find((seg) => /\(down\)/i.test(seg));
		downlinkMhz = parseFirstFreqMhz(downSegment || freqStr);
	}

	// Determine uplink MHz
	let uplinkMhz = parseFirstFreqMhz(tx.uplink);
	if (uplinkMhz === null) {
		const upSegment = freqStr.split("/").find((seg) => /\(up\)/i.test(seg));
		if (upSegment) {
			uplinkMhz = parseFirstFreqMhz(upSegment);
		} else {
			const descUpMatch = descLower.match(/uplink:\s*([\d.]+\s*(?:-\s*[\d.]+\s*)?(?:ghz|mhz|khz))/i);
			if (descUpMatch) {
				uplinkMhz = parseFirstFreqMhz(descUpMatch[1]);
			}
		}
	}

	const downlinkBand = tx.band?.trim() || bandFromMhz(downlinkMhz);
	const uplinkBand = bandFromMhz(uplinkMhz);

	return {
		combinedText: `${typeLower} ${modeLower} ${descLower}`.trim(),
		typeLower,
		modeLower,
		descLower,
		downlinkBand,
		uplinkBand,
		downlinkMhz,
		uplinkMhz,
	};
}

function isNonAmateurSpacecraftChannel(text: string): boolean {
	return /\b(soyuz|zarya|zvezda|rassvet|kvant|orlan|suit\s*\d*|emu|dragon|falcon|progress|toru|regul|mystery)\b/.test(
		text
	);
}

function doesTransmissionMatchAmsatMode(
	traits: TransmissionTraits,
	entry: AmsatModeSummary,
	hasCrewSibling: boolean
): boolean {
	const tag = entry.modeTag.trim().toLowerCase();
	const { combinedText, typeLower, modeLower, downlinkBand, uplinkBand, downlinkMhz } = traits;

	if (!tag) return false;

	if (isNonAmateurSpacecraftChannel(combinedText)) {
		return false;
	}

	// 1. Crew voice contact (e.g., ISS [Crew])
	if (tag === "crew") {
		if (/\bcrew\b/.test(combinedText)) return true;
		if (
			downlinkMhz !== null &&
			Math.abs(downlinkMhz - 145.8) < 0.01 &&
			/\bfm\b|\bvoice\b/.test(combinedText) &&
			!/\bsstv\b|\baprs\b|\bdigi|\brepeater\b|\bcrossband\b/.test(combinedText)
		) {
			return true;
		}
		return false;
	}

	// 2. FM Voice / FM Repeater (e.g., [FM], [V/u FM], [A/u FM])
	if (tag === "fm" || tag.endsWith(" fm")) {
		if (!isAmateurFrequencyMhz(downlinkMhz)) return false;
		if (hasCrewSibling && /\bcrew\b/.test(combinedText)) return false;
		if (
			/\bsstv\b|\bssdv\b|\baprs\b|\bdigi|\bpacket\b|\btlm\b|\btelemetry\b|\bbeacon\b|\bafsk\b|\bgmsk\b|\bgfsk\b|\bbpsk\b|\bcw\b|\bduv\b/.test(
				combinedText
			) &&
			!/\bfm voice\b|\brepeater\b/.test(combinedText)
		) {
			return false;
		}
		const isFm =
			/\bfm\b|\bvoice\b|\brepeater\b|\bcrossband\b/.test(combinedText) ||
			modeLower === "fm" ||
			(typeLower === "transceiver" && /\bfm\b/.test(combinedText));
		return isFm;
	}

	// 3. SSTV
	if (tag === "sstv") {
		return /\bsstv\b|slow-scan|slow scan/.test(combinedText) || modeLower === "sstv";
	}

	// 4. SSDV
	if (tag === "ssdv") {
		return /\bssdv\b/.test(combinedText);
	}

	// 5. Digipeaters / APRS (e.g., [VHF Digi], [UHF Digi], [V/u Digi], [U/u Digi])
	if (tag.includes("digi")) {
		const isDigi =
			/\baprs\b|\bdigi|\bpacket\b/.test(combinedText) ||
			(typeLower === "transceiver" && /\bax\.?25\b|\bafsk\b|\bgfsk\b|\bgmsk\b/.test(combinedText));
		if (!isDigi) return false;

		if (tag.startsWith("vhf")) return downlinkBand === "VHF";
		if (tag.startsWith("uhf") || tag.startsWith("u/u")) return downlinkBand === "UHF";
		if (tag.startsWith("v/u")) {
			return downlinkBand === "UHF" && (!uplinkBand || uplinkBand === "VHF");
		}
		return true;
	}

	// 6. Linear Transponders ([U/v], [V/u], [V/a])
	if (tag === "u/v" || tag === "v/u" || tag === "v/a") {
		if (/\bsstv\b|\bssdv\b|\bbeacon\b|\btlm\b|\btelemetry\b/.test(combinedText)) {
			return false;
		}
		const isTransponder =
			/\btransponder\b|\blinear\b|\blin\b|\bssb\b/.test(combinedText) ||
			typeLower === "transponder";
		if (!isTransponder) return false;

		if (tag === "u/v") {
			const downOk = downlinkBand === "VHF";
			const upOk = !uplinkBand || uplinkBand === "UHF";
			return downOk && upOk;
		}
		if (tag === "v/u") {
			const downOk = downlinkBand === "UHF";
			const upOk = !uplinkBand || uplinkBand === "VHF";
			return downOk && upOk;
		}
		if (tag === "v/a") {
			const downOk = downlinkBand === "HF";
			const upOk = !uplinkBand || uplinkBand === "VHF";
			return downOk && upOk;
		}
	}

	// 7. Telemetry / Beacon ([TLM], [UHF TLM], [5.8G TLM])
	if (tag === "tlm" || tag.endsWith(" tlm")) {
		const isTlm = /\btelemetry\b|\btlm\b|\bbeacon\b|\bgmsk\b|\bbpsk\b|\bfsk\b|\bduv\b|\bcw\b/.test(
			combinedText
		);
		if (!isTlm) return false;
		if (tag.startsWith("uhf")) return downlinkBand === "UHF";
		if (tag.startsWith("5.8g")) return downlinkBand === "C-Band";
		return true;
	}

	// 8. Digital ATV / DVB-S2
	if (tag === "datv" || tag === "dvb-s2") {
		return /\bdatv\b|\bdvb-?s2?\b|\bhamtv\b/.test(combinedText);
	}

	// 9. QO-100 Narrowband / Wideband
	if (tag === "nb") {
		return /\bnarrowband\b|\bnb\b/.test(combinedText) || (downlinkMhz !== null && downlinkMhz >= 10489 && downlinkMhz < 10490);
	}
	if (tag === "wb") {
		return /\bwideband\b|\bwb\b|\bdvb\b/.test(combinedText) || (downlinkMhz !== null && downlinkMhz >= 10491);
	}

	// 10. Miscellaneous tags ([FSK], [CODEC2], [Music], [C/x])
	if (tag === "fsk") return /\bfsk\b/.test(combinedText);
	if (tag === "codec2") return /\bcodec2\b/.test(combinedText);
	if (tag === "music") return /\bmusic\b|\baudio\b/.test(combinedText);
	if (tag === "c/x") return downlinkBand === "X-Band" || downlinkBand === "C-Band";

	return false;
}

function formatUtcTimestampShort(iso?: string): string | null {
	if (!iso) return null;
	const ms = Date.parse(iso);
	if (isNaN(ms)) return null;
	return new Date(ms).toLocaleString("en-US", {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
		timeZone: "UTC",
	}) + " UTC";
}

function isEntryActiveInLastTwoDays(entry: AmsatModeSummary, nowMs: number): boolean {
	if (!entry.isActive || entry.heardCount <= 0) return false;
	if (!entry.latestActiveTime) return true;
	const activeMs = Date.parse(entry.latestActiveTime);
	if (isNaN(activeMs)) return true;
	return nowMs - activeMs <= TWO_DAYS_MS;
}

function buildTooltip(entry: AmsatModeSummary, active: boolean): string {
	const parts: string[] = [];
	if (entry.heardCount > 0) parts.push(`${entry.heardCount}× Heard`);
	if (entry.telemetryOnlyCount > 0) parts.push(`${entry.telemetryOnlyCount}× TLM Only`);
	if (entry.notHeardCount > 0) parts.push(`${entry.notHeardCount}× Not Heard`);

	const summary = parts.length > 0 ? parts.join(", ") : "No recent reports";
	const latest = formatUtcTimestampShort(active ? entry.latestActiveTime : entry.latestReportTime);

	if (active) {
		return `Reported active on AMSAT (${entry.displayName}): ${summary} in last 48h${
			latest ? ` • Latest active: ${latest}` : ""
		}`;
	}
	return `AMSAT status (${entry.displayName}): ${summary} in last 48h${
		latest ? ` • Latest: ${latest}` : ""
	}`;
}

/**
 * Resolves the AMSAT 48-hour activity status for a single satellite transmitter.
 * Returns null if no AMSAT entry corresponds to this satellite/transmitter.
 */
export function resolveTransmissionAmsatStatus(
	satellite: SatelliteIdentity | null | undefined,
	transmission: SatelliteTransmission | null | undefined,
	amsatEntries: AmsatModeSummary[],
	nowMs = Date.now()
): AmsatTransmitterStatus | null {
	if (!satellite || !transmission || !amsatEntries || amsatEntries.length === 0) {
		return null;
	}

	const candidates = findCandidateAmsatEntries(satellite, amsatEntries);
	if (candidates.length === 0) return null;

	const hasCrewSibling = candidates.some((c) => c.modeTag.trim().toLowerCase() === "crew");
	const traits = extractTransmissionTraits(transmission);
	const matches = candidates.filter((entry) =>
		doesTransmissionMatchAmsatMode(traits, entry, hasCrewSibling)
	);

	if (matches.length === 0) return null;

	// Prefer an active match if multiple entries matched
	const activeMatch = matches.find((m) => isEntryActiveInLastTwoDays(m, nowMs));
	const chosen = activeMatch || matches[0];
	const isActive = Boolean(activeMatch);

	return {
		isActive,
		amsatDisplayName: chosen.displayName,
		modeTag: chosen.modeTag,
		heardCount: chosen.heardCount,
		telemetryOnlyCount: chosen.telemetryOnlyCount,
		notHeardCount: chosen.notHeardCount,
		latestActiveTime: chosen.latestActiveTime,
		latestReportTime: chosen.latestReportTime,
		website: chosen.website,
		tooltip: buildTooltip(chosen, isActive),
	};
}

/**
 * Summarizes AMSAT active status for a satellite across its transmitters (or all its AMSAT modes
 * when detailed transmitters haven't been parsed yet, e.g., in search results).
 */
export function getSatelliteAmsatActiveSummary(
	satellite: SatelliteIdentity | null | undefined,
	transmissions: SatelliteTransmission[] | undefined,
	amsatEntries: AmsatModeSummary[],
	nowMs = Date.now()
): { activeCount: number; activeLabels: string[]; tooltip: string } {
	if (!satellite || !amsatEntries || amsatEntries.length === 0) {
		return { activeCount: 0, activeLabels: [], tooltip: "" };
	}

	if (transmissions && transmissions.length > 0) {
		const matchedActive = new Map<string, AmsatTransmitterStatus>();
		for (const tx of transmissions) {
			const status = resolveTransmissionAmsatStatus(satellite, tx, amsatEntries, nowMs);
			if (status?.isActive && !matchedActive.has(status.amsatDisplayName)) {
				matchedActive.set(status.amsatDisplayName, status);
			}
		}
		if (matchedActive.size > 0) {
			const statuses = Array.from(matchedActive.values());
			return {
				activeCount: statuses.length,
				activeLabels: statuses.map((s) => s.modeTag || s.amsatDisplayName),
				tooltip: statuses.map((s) => s.tooltip).join(" | "),
			};
		}
	}

	// Fallback: check candidate AMSAT entries directly by satellite identity
	const activeCandidates = findCandidateAmsatEntries(satellite, amsatEntries).filter((e) =>
		isEntryActiveInLastTwoDays(e, nowMs)
	);
	if (activeCandidates.length === 0) {
		return { activeCount: 0, activeLabels: [], tooltip: "" };
	}

	return {
		activeCount: activeCandidates.length,
		activeLabels: activeCandidates.map((e) => e.modeTag || e.displayName),
		tooltip: activeCandidates.map((e) => buildTooltip(e, true)).join(" | "),
	};
}
