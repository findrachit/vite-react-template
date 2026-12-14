import React, { useState, useEffect } from "react";
import {
	Clock,
	Compass,
	Radio,
	Sparkles,
	ArrowUpRight,
	Satellite,
	Radar,
	ChevronRight,
} from "lucide-react";
import type { SatellitePass, LiveTelemetry, IdealPassesSettings } from "../types";
import {
	formatDuration,
	getSatelliteTransmissions,
	getActiveTransmissionIndex,
	getTransmissionLabel,
	formatPredictionPeriod,
} from "../utils/satelliteTracker";
import {
	formatSkyAccessSummary,
	getPassPrimaryDirection,
	SKY_DIRECTION_INFO,
	isPassIdeal,
} from "../utils/idealPasses";

interface PassCountdownProps {
	activePasses: SatellitePass[];
	upcomingPasses: SatellitePass[];
	liveTelemetries: Record<string, LiveTelemetry | null>;
	onSelectPassForRadar: (pass: SatellitePass) => void;
	selectedTransmissionType?: string;
	onSelectTransmissionType?: (type: string) => void;
	timePeriodHours?: number;
	onViewAllPasses?: () => void;
	passCount?: number;
	idealPassesSettings?: IdealPassesSettings;
	onOpenIdealPassesModal?: () => void;
}

interface PassCardSharedProps {
	pass: SatellitePass;
	now: Date;
	effectiveTransmissionType?: string;
	overrideTransIndex?: number;
	onSelectTransmission: (passId: string, transIndex: number, type: string) => void;
	onSelectPassForRadar: (pass: SatellitePass) => void;
	onViewAllPasses?: () => void;
	passCount?: number;
	idealPassesSettings?: IdealPassesSettings;
}

interface ActivePassCardProps extends PassCardSharedProps {
	liveTelemetry: LiveTelemetry | null;
}

interface UpcomingPassCardProps extends PassCardSharedProps {
	isOverlappingActive: boolean;
	isSecondarySimultaneous: boolean;
}

const SatellitePill: React.FC<{ pass: SatellitePass; withGlow?: boolean }> = ({
	pass,
	withGlow = false,
}) => (
	<div
		className="satellite-pill"
		style={{
			borderColor: pass.satelliteColor,
			...(withGlow ? { boxShadow: `0 0 12px ${pass.satelliteColor}33` } : {}),
		}}
	>
		<Satellite size={14} style={{ color: pass.satelliteColor }} />
		<span className="sat-name-text">{pass.satelliteDisplayName}</span>
		<span className="sat-norad-tag">NORAD #{pass.noradId}</span>
	</div>
);

const ActivePassCard: React.FC<ActivePassCardProps> = ({
	pass,
	now,
	liveTelemetry,
	effectiveTransmissionType,
	overrideTransIndex,
	onSelectTransmission,
	onSelectPassForRadar,
	onViewAllPasses,
	passCount,
	idealPassesSettings,
}) => {
	const remainingSec = Math.max(0, Math.floor((pass.endTime.getTime() - now.getTime()) / 1000));
	const transmissions = getSatelliteTransmissions(pass);
	const activeTransIndex = getActiveTransmissionIndex(
		transmissions,
		effectiveTransmissionType,
		overrideTransIndex
	);
	const activeTrans = activeTransIndex >= 0 ? transmissions[activeTransIndex] : undefined;
	const isEntireSky = !idealPassesSettings || idealPassesSettings.entireSky;
	const isActiveIdeal = idealPassesSettings ? isPassIdeal(pass, idealPassesSettings) : true;
	const activePrimaryDir = getPassPrimaryDirection(pass);
	const activeDirInfo = SKY_DIRECTION_INFO[activePrimaryDir];

	return (
		<div className="countdown-card active-pass-glow">
			<div className="pass-status-header">
				<div className="active-badge-group">
					<div className="active-badge">
						<span className="pulsing-dot" />
						<span>SATELLITE PASS IN PROGRESS • OVERHEAD</span>
					</div>
					{isActiveIdeal && !isEntireSky && (
						<div className="ideal-tag-pill" title={`In view: ${activeDirInfo?.label}`}>
							<Compass size={13} className="text-cyan" />
							<span>Ideal • {activeDirInfo?.shortLabel} Sky</span>
						</div>
					)}
				</div>
				<SatellitePill pass={pass} withGlow />
			</div>

			<div className="countdown-content-grid">
				<div className="countdown-timer-group">
					<div className="time-remaining-label">TIME UNTIL LOS (LOSS OF SIGNAL)</div>
					<div className="timer-digits text-emerald">{formatDuration(remainingSec)}</div>
					<div className="pass-duration-hint">
						Total pass duration: {formatDuration(pass.durationSec)}
					</div>
				</div>

				{/* Live telemetry values */}
				<div className="live-telemetry-block">
					<div className="telemetry-item">
						<span className="tel-label">CURRENT ELEVATION</span>
						<span className="tel-val highlight-cyan">
							{liveTelemetry?.elevationDeg !== undefined
								? `${liveTelemetry.elevationDeg.toFixed(1)}°`
								: `${pass.maxElevation}° (Peak)`}
						</span>
					</div>
					<div className="telemetry-item">
						<span className="tel-label">AZIMUTH / HEADING</span>
						<span className="tel-val">
							{liveTelemetry?.azimuthDeg !== undefined
								? `${liveTelemetry.azimuthDeg.toFixed(0)}° ${liveTelemetry.direction}`
								: `${pass.peakAzimuth}° ${pass.peakDirection}`}
						</span>
					</div>
					<div className="telemetry-item">
						<span className="tel-label">SLANT RANGE</span>
						<span className="tel-val">
							{liveTelemetry?.rangeKm
								? `${Math.round(liveTelemetry.rangeKm)} km`
								: `${pass.minRangeKm} km`}
						</span>
					</div>
					<div className="telemetry-item">
						<span className="tel-label">MAX ELEVATION</span>
						<span className="tel-val text-amber">{pass.maxElevation}°</span>
					</div>
				</div>

				{/* Transmission mode & frequency */}
				<div className="countdown-transmission-banner">
					<div className="cd-trans-title">
						<Radio size={13} className="text-cyan" />
						<span>Downlink Frequency:</span>
					</div>
					<span className="cd-freq highlight-cyan">
						{activeTrans?.frequency || "Unspecified"}
					</span>
					<div className="cd-mode-chips">
						{transmissions.map((t, idx) => (
							<button
								key={`${t.type}-${t.frequency}-${idx}`}
								type="button"
								className={`cd-mode-chip ${idx === activeTransIndex ? "active" : ""}`}
								onClick={() => onSelectTransmission(pass.id, idx, t.type)}
								title={
									t.description
										? `${t.type}: ${t.frequency} — ${t.description}`
										: `${t.type}: ${t.frequency}`
								}
							>
								{getTransmissionLabel(transmissions, idx)}
							</button>
						))}
					</div>
				</div>
			</div>

			<div className="pass-footer-bar">
				<div className="pass-path-summary">
					<span>Trajectory:</span>
					<span className="path-node">
						{pass.startDirection} ({pass.startAzimuth}°)
					</span>
					<ChevronRight size={14} className="text-muted" />
					<span className="path-node peak-node">
						Max {pass.maxElevation}° ({pass.peakDirection})
					</span>
					<ChevronRight size={14} className="text-muted" />
					<span className="path-node">
						{pass.endDirection} ({pass.endAzimuth}°)
					</span>
				</div>

				<div className="hero-footer-actions">
					{onViewAllPasses && (
						<button type="button" className="btn-passes-jump" onClick={onViewAllPasses}>
							<Radio size={15} />
							<span>View All Passes {passCount !== undefined ? `(${passCount})` : ""}</span>
						</button>
					)}
					<button className="btn-radar-jump" onClick={() => onSelectPassForRadar(pass)}>
						<Radar size={15} />
						<span>Open Sky Radar Track</span>
					</button>
				</div>
			</div>
		</div>
	);
};

const UpcomingPassCard: React.FC<UpcomingPassCardProps> = ({
	pass,
	now,
	isOverlappingActive,
	isSecondarySimultaneous,
	effectiveTransmissionType,
	overrideTransIndex,
	onSelectTransmission,
	onSelectPassForRadar,
	onViewAllPasses,
	passCount,
	idealPassesSettings,
}) => {
	const transmissions = getSatelliteTransmissions(pass);
	const activeTransIndex = getActiveTransmissionIndex(
		transmissions,
		effectiveTransmissionType,
		overrideTransIndex
	);
	const activeTrans = activeTransIndex >= 0 ? transmissions[activeTransIndex] : undefined;
	const isEntireSky = !idealPassesSettings || idealPassesSettings.entireSky;
	const isIdealNext = idealPassesSettings ? isPassIdeal(pass, idealPassesSettings) : true;
	const nextPrimaryDir = getPassPrimaryDirection(pass);
	const nextDirInfo = SKY_DIRECTION_INFO[nextPrimaryDir];

	const diffMs = pass.startTime.getTime() - now.getTime();
	const diffSec = Math.max(0, Math.floor(diffMs / 1000));
	const hours = Math.floor(diffSec / 3600);
	const minutes = Math.floor((diffSec % 3600) / 60);
	const seconds = diffSec % 60;

	const isStartingSoon = diffSec < 600; // less than 10 mins
	const badgeLabel = isOverlappingActive
		? "OVERLAPPING UPCOMING PASS"
		: isSecondarySimultaneous
		? "SIMULTANEOUS UPCOMING PASS"
		: isIdealNext && !isEntireSky
		? "NEXT IDEAL PASS"
		: "NEXT UPCOMING PASS";

	return (
		<div className={`countdown-card ${isStartingSoon ? "starting-soon-glow" : ""}`}>
			<div className="pass-status-header">
				<div className="next-badge-group">
					<div className="next-badge">
						<Clock size={14} className="icon-cyan" />
						<span>{badgeLabel}</span>
					</div>
					{isOverlappingActive && (
						<div
							className="overlap-tag-pill"
							title="Starts before the currently active pass finishes"
						>
							<span>Overlaps Live Pass</span>
						</div>
					)}
					{isIdealNext && !isEntireSky && (
						<div
							className="ideal-tag-pill"
							title={`Ideal pass for your view: culminates in ${nextDirInfo?.label} (${pass.peakAzimuth}°)`}
						>
							<Compass size={13} className="text-cyan" />
							<span>{nextDirInfo?.shortLabel} Sky</span>
						</div>
					)}
				</div>
				<SatellitePill pass={pass} withGlow />
			</div>

			<div className="countdown-content-grid">
				<div className="countdown-timer-group">
					<div className="time-remaining-label">
						{isStartingSoon
							? "ACQUISITION IMMINENT"
							: "COUNTDOWN TO ACQUISITION OF SIGNAL (AOS)"}
					</div>
					<div className="timer-grid">
						<div className="timer-box">
							<span className="timer-num">{hours.toString().padStart(2, "0")}</span>
							<span className="timer-unit">HOURS</span>
						</div>
						<span className="timer-colon">:</span>
						<div className="timer-box">
							<span className="timer-num">{minutes.toString().padStart(2, "0")}</span>
							<span className="timer-unit">MINS</span>
						</div>
						<span className="timer-colon">:</span>
						<div className="timer-box">
							<span className="timer-num highlight-cyan">
								{seconds.toString().padStart(2, "0")}
							</span>
							<span className="timer-unit">SECS</span>
						</div>
					</div>
					<div className="pass-duration-hint">
						AOS at{" "}
						<strong className="text-white">
							{pass.startTime.toLocaleTimeString([], {
								hour: "2-digit",
								minute: "2-digit",
								second: "2-digit",
							})}
						</strong>{" "}
						• Duration: {formatDuration(pass.durationSec)}
					</div>
				</div>

				{/* Key Pass Highlights */}
				<div className="pass-highlights-block">
					<div className="elevation-arc-card">
						<div className="arc-header">
							<span className="arc-label">PEAK ELEVATION</span>
							<span
								className={`el-badge ${
									pass.maxElevation >= 50
										? "badge-high"
										: pass.maxElevation >= 25
										? "badge-med"
										: "badge-low"
								}`}
							>
								{pass.maxElevation}° Max
							</span>
						</div>
						<div className="arc-meter-track">
							<div
								className="arc-meter-fill"
								style={{
									width: `${(pass.maxElevation / 90) * 100}%`,
									backgroundColor: pass.satelliteColor,
								}}
							/>
						</div>
						<div className="arc-scale-labels">
							<span>0° Horizon</span>
							<span>45°</span>
							<span>90° Zenith</span>
						</div>
					</div>

					<div className="visibility-badge-row">
						{pass.visibility === "visible" ? (
							<div className="vis-tag vis-tag-bright">
								<Sparkles size={15} className="text-emerald" />
								<span>{pass.visibilityLabel}</span>
							</div>
						) : pass.visibility === "daylight" ? (
							<div className="vis-tag vis-tag-day">
								<Radio size={15} className="text-amber" />
								<span>Daytime Radio Pass (Antenna tracking)</span>
							</div>
						) : (
							<div className="vis-tag vis-tag-shadow">
								<Compass size={15} className="text-violet" />
								<span>In Earth Shadow (RF / Telemetry)</span>
							</div>
						)}
					</div>

					{/* Transmission mode & frequency banner */}
					<div className="countdown-transmission-banner">
						<div className="cd-trans-title">
							<Radio size={13} className="text-cyan" />
							<span>Downlink:</span>
						</div>
						<span className="cd-freq highlight-cyan">
							{activeTrans?.frequency || "Unspecified"}
						</span>
						<div className="cd-mode-chips">
							{transmissions.map((t, idx) => (
								<button
									key={`${t.type}-${t.frequency}-${idx}`}
									type="button"
									className={`cd-mode-chip ${idx === activeTransIndex ? "active" : ""}`}
									onClick={() => onSelectTransmission(pass.id, idx, t.type)}
									title={
										t.description
											? `${t.type}: ${t.frequency} — ${t.description}`
											: `${t.type}: ${t.frequency}`
									}
								>
									{getTransmissionLabel(transmissions, idx)}
								</button>
							))}
						</div>
					</div>
				</div>
			</div>

			<div className="pass-footer-bar">
				<div className="pass-path-summary">
					<span className="path-label">Sky Trajectory:</span>
					<span className="path-node">
						Rise: <strong>{pass.startDirection}</strong> ({pass.startAzimuth}°)
					</span>
					<ArrowUpRight size={14} className="text-cyan" />
					<span className="path-node peak-node">
						Peak: <strong>{pass.peakDirection}</strong> at {pass.maxElevation}°
					</span>
					<ArrowUpRight size={14} className="text-cyan rotate-90" />
					<span className="path-node">
						Set: <strong>{pass.endDirection}</strong> ({pass.endAzimuth}°)
					</span>
				</div>

				<div className="hero-footer-actions">
					{onViewAllPasses && (
						<button type="button" className="btn-passes-jump" onClick={onViewAllPasses}>
							<Radio size={15} />
							<span>View All Passes {passCount !== undefined ? `(${passCount})` : ""}</span>
						</button>
					)}
					<button className="btn-radar-jump" onClick={() => onSelectPassForRadar(pass)}>
						<Radar size={15} />
						<span>Track on Sky Radar</span>
					</button>
				</div>
			</div>
		</div>
	);
};

export const PassCountdown: React.FC<PassCountdownProps> = ({
	activePasses,
	upcomingPasses,
	liveTelemetries,
	onSelectPassForRadar,
	selectedTransmissionType,
	onSelectTransmissionType,
	timePeriodHours = 24,
	onViewAllPasses,
	passCount,
	idealPassesSettings,
	onOpenIdealPassesModal,
}) => {
	const [now, setNow] = useState(new Date());
	const [cardTransmissionOverrides, setCardTransmissionOverrides] = useState<
		Record<string, number>
	>({});

	useEffect(() => {
		const interval = setInterval(() => setNow(new Date()), 1000);
		return () => clearInterval(interval);
	}, []);

	const handleSelectTransmission = (passId: string, transIndex: number, type: string) => {
		setCardTransmissionOverrides((prev) => ({
			...prev,
			[passId]: transIndex,
		}));
		if (onSelectTransmissionType && activePasses.length + upcomingPasses.length <= 1) {
			onSelectTransmissionType(type);
		}
	};

	if (activePasses.length === 0 && upcomingPasses.length === 0) {
		const isFiltered = idealPassesSettings && !idealPassesSettings.entireSky;
		return (
			<div className="countdown-card empty-state">
				<Satellite className="empty-icon" size={32} />
				<div className="empty-title">
					{isFiltered
						? `No ideal passes detected in ${formatSkyAccessSummary(idealPassesSettings)} in the next ${formatPredictionPeriod(timePeriodHours)}`
						: `No passes detected in the next ${formatPredictionPeriod(timePeriodHours)}`}
				</div>
				<div className="empty-subtitle">
					{isFiltered
						? `Try adjusting your balcony sky view directions, enabling overhead passes, or extending the prediction time window.`
						: `Try extending the prediction time window, lowering the minimum elevation filter, or checking your ground station coordinates.`}
				</div>
				<div
					className="empty-state-actions"
					style={{
						marginTop: "18px",
						display: "flex",
						gap: "10px",
						justifyContent: "center",
						flexWrap: "wrap",
					}}
				>
					{isFiltered && onOpenIdealPassesModal && (
						<button
							type="button"
							className="btn-passes-jump btn-ideal-jump"
							onClick={onOpenIdealPassesModal}
						>
							<Compass size={15} />
							<span>Configure Sky Access</span>
						</button>
					)}
					{onViewAllPasses && (
						<button type="button" className="btn-passes-jump" onClick={onViewAllPasses}>
							<Radio size={15} />
							<span>View Pass Schedule</span>
						</button>
					)}
				</div>
			</div>
		);
	}

	const totalVisible = activePasses.length + upcomingPasses.length;
	const combinedPasses = [...activePasses, ...upcomingPasses];

	return (
		<div className="countdown-stack">
			{totalVisible > 1 && (
				<div
					className={`multi-pass-banner ${
						activePasses.length > 0 ? "multi-pass-banner-live" : ""
					}`}
				>
					<div className="multi-pass-banner-left">
						{activePasses.length > 0 ? (
							<span className="pulsing-dot" />
						) : (
							<Clock size={15} className="icon-cyan" />
						)}
						<div className="multi-pass-banner-text">
							<div className="multi-pass-title">
								{activePasses.length > 1
									? `${activePasses.length} SATELLITE PASSES CURRENTLY OVERHEAD • LIVE`
									: activePasses.length === 1
									? `LIVE PASS + ${upcomingPasses.length} OVERLAPPING UPCOMING ${
											upcomingPasses.length === 1 ? "PASS" : "PASSES"
									  }`
									: `${upcomingPasses.length} SIMULTANEOUS UPCOMING PASSES`}
							</div>
							<div className="multi-pass-subtitle">
								Showing concurrent passes in your area with independent countdowns and live telemetry
							</div>
						</div>
					</div>
					<div className="multi-pass-sat-chips">
						{combinedPasses.map((p) => (
							<span
								key={p.id}
								className="multi-pass-sat-chip"
								style={{ borderColor: p.satelliteColor }}
							>
								<span
									className="sat-indicator"
									style={{ backgroundColor: p.satelliteColor }}
								/>
								<span>{p.satelliteDisplayName}</span>
							</span>
						))}
					</div>
				</div>
			)}

			{activePasses.map((pass) => (
				<ActivePassCard
					key={pass.id}
					pass={pass}
					now={now}
					liveTelemetry={liveTelemetries[pass.satelliteId] ?? null}
					effectiveTransmissionType={selectedTransmissionType}
					overrideTransIndex={cardTransmissionOverrides[pass.id]}
					onSelectTransmission={handleSelectTransmission}
					onSelectPassForRadar={onSelectPassForRadar}
					onViewAllPasses={onViewAllPasses}
					passCount={passCount}
					idealPassesSettings={idealPassesSettings}
				/>
			))}

			{upcomingPasses.map((pass, idx) => (
				<UpcomingPassCard
					key={pass.id}
					pass={pass}
					now={now}
					isOverlappingActive={activePasses.length > 0}
					isSecondarySimultaneous={activePasses.length === 0 && idx > 0}
					effectiveTransmissionType={selectedTransmissionType}
					overrideTransIndex={cardTransmissionOverrides[pass.id]}
					onSelectTransmission={handleSelectTransmission}
					onSelectPassForRadar={onSelectPassForRadar}
					onViewAllPasses={onViewAllPasses}
					passCount={passCount}
					idealPassesSettings={idealPassesSettings}
				/>
			))}
		</div>
	);
};
