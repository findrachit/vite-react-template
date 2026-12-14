import type { IdealPassesSettings, SatellitePass } from "../types";
import { isPassIdeal } from "./idealPasses";

export interface HeroPassesSelection {
	activePasses: SatellitePass[];
	upcomingPasses: SatellitePass[];
}

/**
 * Selects all currently active passes and any immediate upcoming passes
 * that overlap with the active or next pass window, respecting sky access settings.
 */
export function selectHeroPasses(
	passes: SatellitePass[],
	nowMs: number,
	idealPassesSettings: IdealPassesSettings
): HeroPassesSelection {
	const candidatePasses = idealPassesSettings.entireSky
		? passes
		: passes.filter((p) => isPassIdeal(p, idealPassesSettings));

	const effectivePasses = candidatePasses.length > 0 ? candidatePasses : passes;

	const activePasses: SatellitePass[] = [];
	const futurePasses: SatellitePass[] = [];

	for (const p of effectivePasses) {
		const startMs = p.startTime.getTime();
		const endMs = p.endTime.getTime();

		if (nowMs >= startMs && nowMs <= endMs) {
			activePasses.push(p);
		} else if (startMs > nowMs) {
			futurePasses.push(p);
		}
	}

	const byStartThenEnd = (a: SatellitePass, b: SatellitePass) =>
		a.startTime.getTime() - b.startTime.getTime() ||
		a.endTime.getTime() - b.endTime.getTime();

	activePasses.sort(byStartThenEnd);
	futurePasses.sort(byStartThenEnd);

	let upcomingPasses: SatellitePass[] = [];
	if (activePasses.length > 0) {
		const maxActiveEndMs = Math.max(...activePasses.map((p) => p.endTime.getTime()));
		upcomingPasses = futurePasses.filter((p) => p.startTime.getTime() <= maxActiveEndMs);
	} else if (futurePasses.length > 0) {
		const firstNext = futurePasses[0];
		const firstEndMs = firstNext.endTime.getTime();
		upcomingPasses = futurePasses.filter((p) => p.startTime.getTime() <= firstEndMs);
	}

	return { activePasses, upcomingPasses };
}
