import * as sat from "satellite.js";
import { KNOWN_METADATA } from "./knownMetadata";
import type {
	SatelliteInfo,
	ObserverLocation,
	SatellitePass,
	PassPoint,
	LiveTelemetry,
	PassVisibility,
	ElevationCategory,
	SatelliteTransmission,
	TimePeriodOption,
} from "../types";

export const DEFAULT_PREDICTION_HOURS = 24;
export const DEFAULT_MIN_ELEVATION = 3;

export const TIME_PERIOD_OPTIONS: TimePeriodOption[] = [
	{ hours: 12, label: "12 Hours (0.5 days)", shortLabel: "12H" },
	{ hours: 24, label: "24 Hours (1 day) - Default", shortLabel: "24H" },
	{ hours: 36, label: "36 Hours (1.5 days)", shortLabel: "36H" },
	{ hours: 48, label: "48 Hours (2 days)", shortLabel: "48H" },
	{ hours: 60, label: "60 Hours (2.5 days)", shortLabel: "60H" },
	{ hours: 72, label: "72 Hours (3 days)", shortLabel: "72H" },
	{ hours: 84, label: "84 Hours (3.5 days)", shortLabel: "84H" },
	{ hours: 96, label: "96 Hours (4 days)", shortLabel: "96H" },
	{ hours: 108, label: "108 Hours (4.5 days)", shortLabel: "108H" },
	{ hours: 120, label: "120 Hours (5 days)", shortLabel: "120H" },
	{ hours: 132, label: "132 Hours (5.5 days)", shortLabel: "132H" },
	{ hours: 144, label: "144 Hours (6 days)", shortLabel: "144H" },
	{ hours: 156, label: "156 Hours (6.5 days)", shortLabel: "156H" },
	{ hours: 168, label: "168 Hours (7 days - Max)", shortLabel: "168H" },
];

export function formatPredictionPeriod(hours: number): string {
	if (hours === 24) return "24 hours (1 day)";
	if (hours % 24 === 0) {
		const days = hours / 24;
		return `${hours} hours (${days} day${days > 1 ? "s" : ""})`;
	}
	const days = (hours / 24).toFixed(1).replace(/\.0$/, "");
	return `${hours} hours (${days} days)`;
}

export function rad2deg(rad: number): number {
	return rad * (180 / Math.PI);
}

export function deg2rad(deg: number): number {
	return deg * (Math.PI / 180);
}

export function getJulianDate(date: Date): number {
	return date.getTime() / 86400000 + 2440587.5;
}

/**
 * Parses the TLE epoch timestamp (UTC milliseconds) from TLE Line 1 columns 19-32.
 */
export function parseTleEpochMs(tleLine1?: string): number | null {
	if (!tleLine1 || tleLine1.length < 32) return null;
	const epochStr = tleLine1.substring(18, 32).trim();
	if (!/^\d{5}(\.\d+)?$/.test(epochStr)) return null;

	const yy = parseInt(epochStr.slice(0, 2), 10);
	const dayOfYear = parseFloat(epochStr.slice(2));
	if (isNaN(yy) || isNaN(dayOfYear) || dayOfYear < 1 || dayOfYear >= 367) return null;

	const fullYear = yy < 57 ? 2000 + yy : 1900 + yy;
	return Date.UTC(fullYear, 0, 1) + (dayOfYear - 1) * 86400000;
}

/**
 * Returns true if candidate TLE has a strictly newer epoch than current TLE.
 */
export function isNewerTle(candidateLine1: string, currentLine1?: string): boolean {
	const candEpoch = parseTleEpochMs(candidateLine1);
	if (candEpoch === null) return false;
	if (!currentLine1) return true;
	const currEpoch = parseTleEpochMs(currentLine1);
	if (currEpoch === null) return true;
	return candEpoch > currEpoch;
}

export function getSunEci(date: Date): { x: number; y: number; z: number } {
	const jd = getJulianDate(date);
	const tut1 = (jd - 2451545.0) / 36525.0;
	const meanlong = (280.46 + 36000.77 * tut1) % 360;
	let meananomaly = ((357.5277233 + 35999.05034 * tut1) * (Math.PI / 180)) % (2 * Math.PI);
	if (meananomaly < 0) meananomaly += 2 * Math.PI;

	const eclplong =
		(((meanlong +
			1.914666471 * Math.sin(meananomaly) +
			0.019994643 * Math.sin(2 * meananomaly)) %
			360) *
			(Math.PI / 180));
	const obliquity = (23.439291 - 0.0130042 * tut1) * (Math.PI / 180);

	const magr =
		(1.000140612 -
			0.016708617 * Math.cos(meananomaly) -
			0.000139589 * Math.cos(2 * meananomaly)) *
		149597870.7; // km

	return {
		x: magr * Math.cos(eclplong),
		y: magr * Math.cos(obliquity) * Math.sin(eclplong),
		z: magr * Math.sin(obliquity) * Math.sin(eclplong),
	};
}

export function isSatelliteSunlit(
	satPosKm: { x: number; y: number; z: number },
	sunEciKm: { x: number; y: number; z: number }
): boolean {
	const sunMag = Math.sqrt(
		sunEciKm.x * sunEciKm.x + sunEciKm.y * sunEciKm.y + sunEciKm.z * sunEciKm.z
	);
	const sunUx = sunEciKm.x / sunMag;
	const sunUy = sunEciKm.y / sunMag;
	const sunUz = sunEciKm.z / sunMag;

	const dot = satPosKm.x * sunUx + satPosKm.y * sunUy + satPosKm.z * sunUz;
	if (dot > 0) return true; // on day side of Earth

	const satMagSq = satPosKm.x * satPosKm.x + satPosKm.y * satPosKm.y + satPosKm.z * satPosKm.z;
	const perpDistSq = satMagSq - dot * dot;
	const earthRadiusSq = 6378.137 * 6378.137;

	return perpDistSq > earthRadiusSq;
}

const COMPASS_DIRECTIONS = [
	"N",
	"NNE",
	"NE",
	"ENE",
	"E",
	"ESE",
	"SE",
	"SSE",
	"S",
	"SSW",
	"SW",
	"WSW",
	"W",
	"WNW",
	"NW",
	"NNW",
];

export function azimuthToDirection(deg: number): string {
	const normalized = ((deg % 360) + 360) % 360;
	const index = Math.round(normalized / 22.5) % 16;
	return COMPASS_DIRECTIONS[index];
}

export function formatDegrees(deg: number, decimals = 1): string {
	return `${deg.toFixed(decimals)}°`;
}

export function formatDuration(seconds: number): string {
	const m = Math.floor(seconds / 60);
	const s = Math.floor(seconds % 60);
	if (m === 0) return `${s}s`;
	return `${m}m ${s.toString().padStart(2, "0")}s`;
}

export function getSunElevation(date: Date, observer: ObserverLocation): number {
	try {
		const sunEci = getSunEci(date);
		const gmst = sat.gstime(date);
		const sunEcf = sat.eciToEcf(sunEci, gmst);
		const obsGd = {
			latitude: sat.degreesToRadians(observer.latitude),
			longitude: sat.degreesToRadians(observer.longitude),
			height: observer.altitude || 0.05,
		};
		const sunLook = sat.ecfToLookAngles(obsGd, sunEcf);
		return rad2deg(sunLook.elevation);
	} catch {
		return 0;
	}
}

export function calculateLiveTelemetry(
	satellite: SatelliteInfo,
	observer: ObserverLocation,
	date: Date = new Date()
): LiveTelemetry | null {
	try {
		const satrec = sat.twoline2satrec(satellite.tleLine1, satellite.tleLine2);
		const posVel = sat.propagate(satrec, date);

		if (!posVel || !posVel.position || typeof posVel.position === "boolean") {
			return null;
		}

		const gmst = sat.gstime(date);
		const geodetic = sat.eciToGeodetic(posVel.position, gmst);
		const posEcf = sat.eciToEcf(posVel.position, gmst);

		const obsGd = {
			latitude: sat.degreesToRadians(observer.latitude),
			longitude: sat.degreesToRadians(observer.longitude),
			height: observer.altitude || 0.05,
		};
		const lookAngles = sat.ecfToLookAngles(obsGd, posEcf);

		const elevationDeg = rad2deg(lookAngles.elevation);
		const azimuthDeg = rad2deg(lookAngles.azimuth);

		let velocityKmS = 7.6;
		if (posVel.velocity && typeof posVel.velocity !== "boolean") {
			velocityKmS = Math.sqrt(
				posVel.velocity.x * posVel.velocity.x +
					posVel.velocity.y * posVel.velocity.y +
					posVel.velocity.z * posVel.velocity.z
			);
		}

		const sunEci = getSunEci(date);
		const isSunlit = isSatelliteSunlit(posVel.position, sunEci);
		const sunElevationDeg = getSunElevation(date, observer);

		return {
			satelliteId: satellite.id,
			time: date,
			latitude: sat.degreesLat(geodetic.latitude),
			longitude: sat.degreesLong(geodetic.longitude),
			altitudeKm: geodetic.height,
			velocityKmS,
			azimuthDeg,
			elevationDeg,
			rangeKm: lookAngles.rangeSat,
			direction: azimuthToDirection(azimuthDeg),
			isOverhead: elevationDeg > 0,
			isSunlit,
			sunElevationDeg,
		};
	} catch (e) {
		console.error("Telemetry calculation error:", e);
		return null;
	}
}

interface LookEval {
	timeMs: number;
	elevationDeg: number;
	azimuthDeg: number;
	rangeKm: number;
	position: sat.EciVec3<number>;
}

function evaluateLookAt(
	satrec: sat.SatRec,
	obsGd: sat.GeodeticLocation,
	timeMs: number
): LookEval | null {
	const date = new Date(timeMs);
	const posVel = sat.propagate(satrec, date);
	if (!posVel || !posVel.position || typeof posVel.position === "boolean") {
		return null;
	}
	const gmst = sat.gstime(date);
	const posEcf = sat.eciToEcf(posVel.position, gmst);
	const look = sat.ecfToLookAngles(obsGd, posEcf);
	return {
		timeMs,
		elevationDeg: rad2deg(look.elevation),
		azimuthDeg: rad2deg(look.azimuth),
		rangeKm: look.rangeSat,
		position: posVel.position,
	};
}

/**
 * Refines a 0° horizon crossing (AOS or LOS) to ~1 second precision using binary search.
 */
function refineHorizonCrossing(
	satrec: sat.SatRec,
	obsGd: sat.GeodeticLocation,
	tBelowMs: number,
	tAboveMs: number
): LookEval | null {
	let lo = tBelowMs;
	let hi = tAboveMs;

	for (let i = 0; i < 10; i++) {
		const mid = (lo + hi) / 2;
		const evalMid = evaluateLookAt(satrec, obsGd, mid);
		if (!evalMid) break;
		if (evalMid.elevationDeg > 0) {
			hi = mid;
		} else {
			lo = mid;
		}
	}

	const crossingMs = Math.round(((lo + hi) / 2) / 1000) * 1000;
	return evaluateLookAt(satrec, obsGd, crossingMs) || evaluateLookAt(satrec, obsGd, tAboveMs);
}

/**
 * Refines peak elevation and culmination time to ~1 second precision using golden-section search.
 */
function refinePeakElevation(
	satrec: sat.SatRec,
	obsGd: sat.GeodeticLocation,
	tLowMs: number,
	tHighMs: number
): LookEval | null {
	let a = tLowMs;
	let b = tHighMs;
	const invPhi = (Math.sqrt(5) - 1) / 2;

	let c = b - invPhi * (b - a);
	let d = a + invPhi * (b - a);
	let evalC = evaluateLookAt(satrec, obsGd, c);
	let evalD = evaluateLookAt(satrec, obsGd, d);

	for (let i = 0; i < 14 && b - a > 1000; i++) {
		const elC = evalC ? evalC.elevationDeg : -90;
		const elD = evalD ? evalD.elevationDeg : -90;
		if (elC < elD) {
			a = c;
			c = d;
			evalC = evalD;
			d = a + invPhi * (b - a);
			evalD = evaluateLookAt(satrec, obsGd, d);
		} else {
			b = d;
			d = c;
			evalD = evalC;
			c = b - invPhi * (b - a);
			evalC = evaluateLookAt(satrec, obsGd, c);
		}
	}

	const peakMs = Math.round(((a + b) / 2) / 1000) * 1000;
	return evaluateLookAt(satrec, obsGd, peakMs);
}

export function calculatePasses(
	satellites: SatelliteInfo[],
	observer: ObserverLocation,
	startTime: Date = new Date(),
	durationHours = DEFAULT_PREDICTION_HOURS,
	minPeakElevation = DEFAULT_MIN_ELEVATION
): SatellitePass[] {
	const allPasses: SatellitePass[] = [];
	const startMs = startTime.getTime();
	const endMs = startMs + durationHours * 3600 * 1000;
	const stepMs = 30 * 1000; // 30 second coarse scan step; AOS/peak/LOS refined to 1s
	const leadMs = 20 * 60 * 1000; // Capture true AOS for passes already in progress at startTime
	const scanStartMs = startMs - leadMs;
	const scanEndMs = endMs + leadMs;

	const obsGd = {
		latitude: sat.degreesToRadians(observer.latitude),
		longitude: sat.degreesToRadians(observer.longitude),
		height: observer.altitude || 0.05,
	};

	const buildPoint = (ev: LookEval, clampZero = false): PassPoint => {
		const date = new Date(ev.timeMs);
		const sunEci = getSunEci(date);
		const isSunlit = isSatelliteSunlit(ev.position, sunEci);
		const sunEl = getSunElevation(date, observer);
		return {
			time: date,
			azimuth: ev.azimuthDeg,
			elevation: clampZero ? Math.max(0, ev.elevationDeg) : ev.elevationDeg,
			rangeKm: ev.rangeKm,
			isSunlit,
			sunElevation: sunEl,
		};
	};

	for (const satellite of satellites) {
		try {
			const satrec = sat.twoline2satrec(satellite.tleLine1, satellite.tleLine2);

			let inPass = false;
			let currentPoints: PassPoint[] = [];
			let riseTime: Date | null = null;
			let maxEl = -90;
			let maxElTime: Date | null = null;
			let maxElAz = 0;
			let minRange = Infinity;
			let passSunlitCount = 0;
			let passNightCount = 0;
			let prevTimeMs = scanStartMs;
			let prevWasBelow = false;

			for (let t = scanStartMs; t <= scanEndMs; t += stepMs) {
				const ev = evaluateLookAt(satrec, obsGd, t);
				if (!ev) {
					continue;
				}

				if (ev.elevationDeg > 0) {
					if (!inPass) {
						// Don't start brand-new passes after the requested prediction window ends
						if (t > endMs) break;

						inPass = true;
						let aosEval = ev;
						if (prevWasBelow) {
							aosEval = refineHorizonCrossing(satrec, obsGd, prevTimeMs, t) || ev;
						}
						riseTime = new Date(aosEval.timeMs);
						maxEl = ev.elevationDeg;
						maxElTime = new Date(t);
						maxElAz = ev.azimuthDeg;
						minRange = ev.rangeKm;

						const aosPoint = buildPoint(aosEval, true);
						currentPoints = [aosPoint];
						if (aosPoint.isSunlit) passSunlitCount++;
						if (aosPoint.sunElevation < -6) passNightCount++;

						if (t - aosEval.timeMs >= 1000) {
							const samplePoint = buildPoint(ev);
							currentPoints.push(samplePoint);
							if (samplePoint.isSunlit) passSunlitCount++;
							if (samplePoint.sunElevation < -6) passNightCount++;
						}
					} else {
						const point = buildPoint(ev);
						currentPoints.push(point);
						if (point.isSunlit) passSunlitCount++;
						if (point.sunElevation < -6) passNightCount++;

						if (ev.elevationDeg > maxEl) {
							maxEl = ev.elevationDeg;
							maxElTime = new Date(t);
							maxElAz = ev.azimuthDeg;
							minRange = ev.rangeKm;
						}
					}
					prevWasBelow = false;
				} else {
					if (inPass && riseTime && maxElTime) {
						inPass = false;
						const losEval = refineHorizonCrossing(satrec, obsGd, t, prevTimeMs) || ev;
						const setTime = new Date(losEval.timeMs);
						const losPoint = buildPoint(losEval, true);
						if (losEval.timeMs - currentPoints[currentPoints.length - 1].time.getTime() >= 1000) {
							currentPoints.push(losPoint);
						}

						// Refine peak elevation and time around the highest coarse sample
						const peakSearchLow = Math.max(riseTime.getTime(), maxElTime.getTime() - stepMs);
						const peakSearchHigh = Math.min(setTime.getTime(), maxElTime.getTime() + stepMs);
						const refinedPeak = refinePeakElevation(satrec, obsGd, peakSearchLow, peakSearchHigh);
						if (refinedPeak && refinedPeak.elevationDeg >= maxEl) {
							maxEl = refinedPeak.elevationDeg;
							maxElTime = new Date(refinedPeak.timeMs);
							maxElAz = refinedPeak.azimuthDeg;
							minRange = Math.min(minRange, refinedPeak.rangeKm);
						}

						const durationSec = Math.round((setTime.getTime() - riseTime.getTime()) / 1000);

						if (
							setTime.getTime() > startMs &&
							riseTime.getTime() <= endMs &&
							maxEl >= minPeakElevation &&
							currentPoints.length >= 2
						) {
							const startPoint = currentPoints[0];
							const endPoint = currentPoints[currentPoints.length - 1];

							let visibility: PassVisibility = "daylight";
							let visibilityLabel = "Daytime Radio Pass";

							const isMostlyNight = passNightCount >= currentPoints.length * 0.4;
							const isMostlySunlit = passSunlitCount >= currentPoints.length * 0.4;

							if (isMostlyNight && isMostlySunlit) {
								visibility = "visible";
								visibilityLabel = "Visible to Naked Eye";
							} else if (isMostlyNight && !isMostlySunlit) {
								visibility = "shadow";
								visibilityLabel = "Night Shadow (RF Only)";
							}

							let elevationCategory: ElevationCategory = "low";
							if (maxEl >= 50) {
								elevationCategory = "high";
							} else if (maxEl >= 25) {
								elevationCategory = "medium";
							}

							allPasses.push({
								id: `${satellite.id}-${riseTime.getTime()}`,
								satelliteId: satellite.id,
								satelliteName: satellite.name,
								satelliteDisplayName: satellite.displayName || satellite.name,
								satelliteColor: satellite.color || "#38bdf8",
								noradId: satellite.noradId,
								category: satellite.category,
								frequency: satellite.frequency,
								transmissions: satellite.transmissions,
								startTime: riseTime,
								peakTime: maxElTime,
								endTime: setTime,
								durationSec,
								maxElevation: Math.round(maxEl * 10) / 10,
								startAzimuth: Math.round(startPoint.azimuth * 10) / 10,
								startDirection: azimuthToDirection(startPoint.azimuth),
								peakAzimuth: Math.round(maxElAz * 10) / 10,
								peakDirection: azimuthToDirection(maxElAz),
								endAzimuth: Math.round(endPoint.azimuth * 10) / 10,
								endDirection: azimuthToDirection(endPoint.azimuth),
								minRangeKm: Math.round(minRange),
								visibility,
								visibilityLabel,
								elevationCategory,
								points: currentPoints,
							});
						}

						currentPoints = [];
						riseTime = null;
						maxEl = -90;
						maxElTime = null;
						passSunlitCount = 0;
						passNightCount = 0;
					}
					prevWasBelow = true;
				}
				prevTimeMs = t;
			}
		} catch (err) {
			console.error(`Error calculating passes for ${satellite.name}:`, err);
		}
	}

	return allPasses.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
}

/**
 * Extracts or parses structured transmissions for any satellite or pass.
 * Falls back to parsing legacy frequency strings if structured transmissions aren't directly provided.
 */
export function getSatelliteTransmissions(
	item?: {
		transmissions?: SatelliteTransmission[];
		frequency?: string;
		noradId?: number;
	} | null
): SatelliteTransmission[] {
	if (!item) return [];
	if (Array.isArray(item.transmissions) && item.transmissions.length > 0) {
		return item.transmissions;
	}

	// Auto-enrich from known metadata registry if present
	if (item.noradId && KNOWN_METADATA[item.noradId]?.transmissions) {
		const knownTrans = KNOWN_METADATA[item.noradId].transmissions;
		if (Array.isArray(knownTrans) && knownTrans.length > 0) {
			return knownTrans;
		}
	}

	const freqStr = (item.frequency || (item.noradId ? KNOWN_METADATA[item.noradId]?.frequency : undefined))?.trim();
	if (!freqStr) {
		return [{ type: "Beacon", frequency: "Unspecified" }];
	}

	// Parse fallback strings
	const results: SatelliteTransmission[] = [];
	const segments = freqStr.split("/").map((s) => s.trim()).filter(Boolean);

	for (const segment of segments) {
		const freqMatch = segment.match(/(\d+(?:\.\d+)?\s*(?:MHz|GHz|kHz))/i);
		const freq = freqMatch ? freqMatch[1] : segment;
		const descMatch = segment.match(/\(([^)]+)\)/);
		const desc = descMatch ? descMatch[1].trim() : "";

		const lowerDesc = desc.toLowerCase();
		if (lowerDesc.includes("gmsk") && lowerDesc.includes("sstv")) {
			results.push({
				type: "GMSK Telemetry",
				frequency: freq,
				band: freq.includes("43") ? "UHF" : freq.includes("14") ? "VHF" : undefined,
				description: "GMSK Telemetry & Sensor Beacon",
			});
			results.push({
				type: "SSTV",
				frequency: freq,
				band: freq.includes("43") ? "UHF" : freq.includes("14") ? "VHF" : undefined,
				description: "Slow-Scan TV Image Downlink",
			});
		} else if (desc) {
			let type = desc;
			if (lowerDesc.includes("gmsk")) type = "GMSK Telemetry";
			else if (lowerDesc.includes("sstv")) type = "SSTV";
			else if (lowerDesc.includes("fm voice") || lowerDesc.includes("voice")) type = "FM Voice";
			else if (lowerDesc.includes("aprs")) type = "APRS";
			else if (lowerDesc.includes("repeater")) type = "Crossband Repeater";

			results.push({
				type,
				frequency: freq,
				band: freq.includes("43") ? "UHF" : freq.includes("14") ? "VHF" : undefined,
				description: desc,
			});
		} else {
			results.push({
				type: freq.includes("43") ? "UHF Downlink" : freq.includes("14") ? "VHF Downlink" : "Downlink",
				frequency: freq,
			});
		}
	}

	return results.length > 0 ? results : [{ type: "Telemetry", frequency: freqStr }];
}

/**
 * Checks whether a list of transmissions contains the requested transmission type.
 */
export function matchesTransmissionType(
	transmissions: SatelliteTransmission[],
	selectedType: string
): boolean {
	if (!selectedType || selectedType === "all") return true;
	const normTarget = selectedType.trim().toLowerCase();
	return transmissions.some((t) => {
		const normType = t.type.trim().toLowerCase();
		return normType === normTarget || normType.includes(normTarget) || normTarget.includes(normType);
	});
}

/**
 * Returns the index of the active transmission from a list based on an explicit
 * per-card override index or chosen transmission type, defaulting to 0.
 */
export function getActiveTransmissionIndex(
	transmissions: SatelliteTransmission[],
	selectedType?: string,
	overrideIndex?: number
): number {
	if (!transmissions || transmissions.length === 0) return -1;
	if (
		overrideIndex !== undefined &&
		Number.isInteger(overrideIndex) &&
		overrideIndex >= 0 &&
		overrideIndex < transmissions.length
	) {
		return overrideIndex;
	}
	if (!selectedType || selectedType === "all") return 0;
	const normTarget = selectedType.trim().toLowerCase();
	const matchIdx = transmissions.findIndex((t) => {
		const normType = t.type.trim().toLowerCase();
		return normType === normTarget || normType.includes(normTarget) || normTarget.includes(normType);
	});
	return matchIdx !== -1 ? matchIdx : 0;
}

/**
 * Returns the matching transmission from a list based on chosen type, or defaults to the first one.
 */
export function getActiveTransmission(
	transmissions: SatelliteTransmission[],
	selectedType?: string
): SatelliteTransmission | undefined {
	const idx = getActiveTransmissionIndex(transmissions, selectedType);
	return idx >= 0 ? transmissions[idx] : undefined;
}

/**
 * Returns a display label for a transmission button, disambiguating when a satellite
 * has multiple transmitters sharing the same type (e.g., multiple "Transmitter" or "Transceiver" entries).
 */
export function getTransmissionLabel(
	transmissions: SatelliteTransmission[],
	index: number
): string {
	const target = transmissions[index];
	if (!target) return "";

	const normTargetType = target.type.trim();
	const sameTypeIndices: number[] = [];
	for (let i = 0; i < transmissions.length; i++) {
		if (transmissions[i].type.trim() === normTargetType) {
			sameTypeIndices.push(i);
		}
	}

	if (sameTypeIndices.length <= 1) {
		return target.type;
	}

	const posInGroup = sameTypeIndices.indexOf(index);
	const extractPrimaryFreq = (freq: string): string =>
		freq.split("/")[0].replace(/\s*\((?:Down|Up)\)/gi, "").trim();

	const shortFreqs = sameTypeIndices.map((i) => extractPrimaryFreq(transmissions[i].frequency || ""));
	const allFreqsMeaningful = shortFreqs.every(
		(f) => f.length > 0 && f !== "Frequency TBD" && f !== "Unspecified"
	);
	if (allFreqsMeaningful && new Set(shortFreqs).size === sameTypeIndices.length) {
		return `${target.type} (${shortFreqs[posInGroup]})`;
	}

	const bands = sameTypeIndices.map((i) => transmissions[i].band?.trim() || "");
	if (bands.every((b) => b.length > 0) && new Set(bands).size === sameTypeIndices.length) {
		return `${target.type} (${bands[posInGroup]})`;
	}

	return `${target.type} #${posInGroup + 1}`;
}
