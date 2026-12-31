import React, { useState, useMemo } from "react";
import {
	Radio,
	Sparkles,
	Clock,
	CalendarClock,
	Compass,
	ArrowRight,
	Satellite,
	Radar,
	SlidersHorizontal,
	RotateCcw,
	Building2,
	Activity,
} from "lucide-react";
import type { SatellitePass, SatelliteInfo, IdealPassesSettings, SkyDirection } from "../types";
import {
	formatDuration,
	getSatelliteTransmissions,
	matchesTransmissionType,
	getActiveTransmissionIndex,
	TIME_PERIOD_OPTIONS,
	formatPredictionPeriod,
	DEFAULT_MIN_ELEVATION,
} from "../utils/satelliteTracker";
import { TransmissionSelectorCard, AmsatActiveBadge } from "./TransmissionInfo";
import { useAmsatStatus } from "../context/amsatContextValue";
import { resolveTransmissionAmsatStatus, getSatelliteAmsatActiveSummary } from "../utils/amsatStatus";
import {
	ALL_SKY_DIRECTIONS,
	SKY_DIRECTION_INFO,
	DEFAULT_IDEAL_PASSES_SETTINGS,
	DEFAULT_OVERHEAD_THRESHOLD,
	isPassIdeal,
	isPassOverhead,
	getPassPrimaryDirection,
	formatSkyAccessSummary,
} from "../utils/idealPasses";

interface PassListProps {
	passes: SatellitePass[];
	satellites: SatelliteInfo[];
	onSelectPassForRadar: (pass: SatellitePass) => void;
	selectedPassId?: string;
	selectedTransmissionType?: string;
	onSelectTransmissionType?: (type: string) => void;
	timePeriodHours: number;
	onSelectTimePeriod: (hours: number) => void;
	idealPassesSettings?: IdealPassesSettings;
	onSaveIdealPassesSettings?: (settings: IdealPassesSettings) => void;
	onOpenIdealPassesModal?: () => void;
}

export const PassList: React.FC<PassListProps> = ({
	passes,
	satellites,
	onSelectPassForRadar,
	selectedPassId,
	selectedTransmissionType: propSelectedTransmissionType,
	onSelectTransmissionType,
	timePeriodHours,
	onSelectTimePeriod,
	idealPassesSettings = DEFAULT_IDEAL_PASSES_SETTINGS,
	onSaveIdealPassesSettings,
	onOpenIdealPassesModal,
}) => {
	const [selectedSatelliteId, setSelectedSatelliteId] = useState<string>("all");
	const [minElevationFilter, setMinElevationFilter] = useState<number>(DEFAULT_MIN_ELEVATION);
	const [visibleOnly, setVisibleOnly] = useState<boolean>(false);
	const [activeTransmittingOnly, setActiveTransmittingOnly] = useState<boolean>(false);
	const [timeMode, setTimeMode] = useState<"local" | "utc">("local");
	const [localTransmissionType, setLocalTransmissionType] = useState<string>("all");
	const { entries: amsatEntries, isLoading: isAmsatLoading } = useAmsatStatus();

	// Local overrides per pass card (by transmission index) if user clicks a transmission chip on that specific card
	const [cardTransmissionOverrides, setCardTransmissionOverrides] = useState<Record<string, number>>({});

	const selectedTransmission = propSelectedTransmissionType ?? localTransmissionType;

	const handleSelectTransmission = (type: string) => {
		if (onSelectTransmissionType) {
			onSelectTransmissionType(type);
		}
		setLocalTransmissionType(type);
		setCardTransmissionOverrides({});
	};

	const handleSetCardTransmission = (passId: string, transIndex: number) => {
		setCardTransmissionOverrides((prev) => ({
			...prev,
			[passId]: transIndex,
		}));
	};

	// Collect unique transmission types across the fleet
	const availableTransmissionTypes = useMemo(() => {
		const typeSet = new Set<string>();
		satellites.forEach((sat) => {
			const trans = getSatelliteTransmissions(sat);
			trans.forEach((t) => typeSet.add(t.type));
		});

		// Prioritize popular ones (e.g. GMSK Telemetry, FM Voice, SSTV)
		const priority = ["GMSK Telemetry", "FM Voice", "SSTV", "APRS", "Crossband Repeater"];
		return Array.from(typeSet).sort((a, b) => {
			const idxA = priority.indexOf(a);
			const idxB = priority.indexOf(b);
			if (idxA !== -1 && idxB !== -1) return idxA - idxB;
			if (idxA !== -1) return -1;
			if (idxB !== -1) return 1;
			return a.localeCompare(b);
		});
	}, [satellites]);

	// Identify satellites with at least one transmitter reported active on AMSAT (last 48h)
	const activeTransmittingSatIds = useMemo(() => {
		const activeIds = new Set<string>();
		if (amsatEntries.length === 0) return activeIds;

		const checkedSatIds = new Set<string>();
		for (const sat of satellites) {
			checkedSatIds.add(sat.id);
			const summary = getSatelliteAmsatActiveSummary(
				{ noradId: sat.noradId, name: sat.name, displayName: sat.displayName },
				getSatelliteTransmissions(sat),
				amsatEntries
			);
			if (summary.activeCount > 0) {
				activeIds.add(sat.id);
			}
		}

		for (const pass of passes) {
			if (checkedSatIds.has(pass.satelliteId)) continue;
			checkedSatIds.add(pass.satelliteId);
			const summary = getSatelliteAmsatActiveSummary(
				{
					noradId: pass.noradId,
					name: pass.satelliteName,
					displayName: pass.satelliteDisplayName,
				},
				getSatelliteTransmissions(pass),
				amsatEntries
			);
			if (summary.activeCount > 0) {
				activeIds.add(pass.satelliteId);
			}
		}

		return activeIds;
	}, [satellites, passes, amsatEntries]);

	const activeTransmittingPassCount = useMemo(
		() => passes.filter((p) => activeTransmittingSatIds.has(p.satelliteId)).length,
		[passes, activeTransmittingSatIds]
	);

	const isEntireSkyActive =
		idealPassesSettings.entireSky ||
		(ALL_SKY_DIRECTIONS.every((d) => idealPassesSettings.directions.includes(d)) &&
			idealPassesSettings.includeOverhead);

	const handleToggleSkyDirection = (dir: SkyDirection) => {
		if (!onSaveIdealPassesSettings) return;
		const prev = idealPassesSettings;
		// If currently entire sky, clicking a direction focuses on that direction
		if (isEntireSkyActive) {
			onSaveIdealPassesSettings({
				entireSky: false,
				directions: [dir],
				includeOverhead: false,
				maxElevationThreshold: prev.maxElevationThreshold ?? DEFAULT_OVERHEAD_THRESHOLD,
			});
			return;
		}

		const exists = prev.directions.includes(dir);
		let nextDirs: SkyDirection[];
		if (exists) {
			nextDirs = prev.directions.filter((d) => d !== dir);
		} else {
			nextDirs = [...prev.directions, dir];
		}

		const hasAll = ALL_SKY_DIRECTIONS.every((d) => nextDirs.includes(d));
		onSaveIdealPassesSettings({
			...prev,
			entireSky: hasAll && prev.includeOverhead,
			directions: nextDirs,
		});
	};

	const handleSelectEntireSky = () => {
		onSaveIdealPassesSettings?.({ ...DEFAULT_IDEAL_PASSES_SETTINGS });
	};

	const handleToggleOverheadQuick = () => {
		if (!onSaveIdealPassesSettings) return;
		const prev = idealPassesSettings;
		const nextOverhead = !prev.includeOverhead;
		const hasAll = ALL_SKY_DIRECTIONS.every((d) => prev.directions.includes(d));
		onSaveIdealPassesSettings({
			...prev,
			includeOverhead: nextOverhead,
			entireSky: hasAll && nextOverhead,
		});
	};

	// Filter passes
	const filteredPasses = passes.filter((pass) => {
		if (selectedSatelliteId !== "all" && pass.satelliteId !== selectedSatelliteId) {
			return false;
		}
		if (pass.maxElevation < minElevationFilter) {
			return false;
		}
		if (visibleOnly && pass.visibility !== "visible") {
			return false;
		}
		if (activeTransmittingOnly && !activeTransmittingSatIds.has(pass.satelliteId)) {
			return false;
		}
		if (selectedTransmission !== "all") {
			const passTrans = getSatelliteTransmissions(pass);
			if (!matchesTransmissionType(passTrans, selectedTransmission)) {
				return false;
			}
		}
		if (!isPassIdeal(pass, idealPassesSettings)) {
			return false;
		}
		return true;
	});

	// Group passes by calendar day
	const groupedPasses: Record<string, SatellitePass[]> = {};
	filteredPasses.forEach((pass) => {
		const dayKey = pass.startTime.toLocaleDateString([], {
			weekday: "short",
			month: "short",
			day: "numeric",
			year: "numeric",
		});
		if (!groupedPasses[dayKey]) groupedPasses[dayKey] = [];
		groupedPasses[dayKey].push(pass);
	});

	const formatTime = (date: Date) => {
		if (timeMode === "utc") {
			return `${date.toUTCString().slice(17, 22)} UTC`;
		}
		return date.toLocaleTimeString([], {
			hour: "2-digit",
			minute: "2-digit",
		});
	};

	const formatExactTime = (date: Date) => {
		if (timeMode === "utc") {
			return `${date.toUTCString().slice(17, 25)} UTC`;
		}
		return date.toLocaleTimeString([], {
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
	};

	const resetFilters = () => {
		setSelectedSatelliteId("all");
		setMinElevationFilter(DEFAULT_MIN_ELEVATION);
		setVisibleOnly(false);
		setActiveTransmittingOnly(false);
		handleSelectTransmission("all");
		setCardTransmissionOverrides({});
		onSaveIdealPassesSettings?.({ ...DEFAULT_IDEAL_PASSES_SETTINGS });
	};

	return (
		<div className="pass-list-section">
			{/* Controls and Filters */}
			<div className="filters-card">
				{/* Row 1: Satellite & Elevation/Time Filters */}
				<div className="filters-row">
					{/* Satellite Filter Tabs */}
					<div className="filter-group satellite-filter-group">
						<span className="filter-label">Satellite:</span>
						<div
							className="btn-tab-group satellite-tabs"
							role="tablist"
							aria-label="Filter passes by satellite"
						>
							<button
								role="tab"
								aria-selected={selectedSatelliteId === "all"}
								className={`filter-chip ${selectedSatelliteId === "all" ? "active" : ""}`}
								onClick={(e) => {
									setSelectedSatelliteId("all");
									e.currentTarget.scrollIntoView({
										behavior: "smooth",
										block: "nearest",
										inline: "nearest",
									});
								}}
							>
								All Fleet ({passes.length})
							</button>
							{satellites.map((s) => {
								const satPassCount = passes.filter((p) => p.satelliteId === s.id).length;
								return (
									<button
										key={s.id}
										role="tab"
										aria-selected={selectedSatelliteId === s.id}
										className={`filter-chip ${selectedSatelliteId === s.id ? "active" : ""}`}
										onClick={(e) => {
											setSelectedSatelliteId(s.id);
											e.currentTarget.scrollIntoView({
												behavior: "smooth",
												block: "nearest",
												inline: "nearest",
											});
										}}
									>
										<span
											className="sat-indicator"
											style={{ backgroundColor: s.color }}
										/>
										{s.displayName.split(" ")[0]} ({satPassCount})
									</button>
								);
							})}
						</div>
					</div>

					{/* Elevation, Time Window and Visibility Filters */}
					<div className="filter-group-right">
						{/* Prediction Time Period Filter */}
						<div className="filter-group">
							<span className="filter-label flex-align-gap">
								<CalendarClock size={13} className="text-cyan" />
								<span>Period:</span>
							</span>
							<select
								value={timePeriodHours}
								onChange={(e) => onSelectTimePeriod(Number(e.target.value))}
								className="select-field time-period-select"
								aria-label="Select pass prediction time period"
							>
								{TIME_PERIOD_OPTIONS.map((opt) => (
									<option key={opt.hours} value={opt.hours}>
										{opt.label}
									</option>
								))}
							</select>
						</div>

						{/* Min Elevation Filter */}
						<div className="filter-group">
							<span className="filter-label">Min Elevation:</span>
							<select
								value={minElevationFilter}
								onChange={(e) => setMinElevationFilter(Number(e.target.value))}
								className="select-field"
							>
								<option value={DEFAULT_MIN_ELEVATION}>All Passes (≥{DEFAULT_MIN_ELEVATION}°)</option>
								<option value={10}>Standard Passes (≥10°)</option>
								<option value={25}>Good Passes (≥25°)</option>
								<option value={50}>Overhead Passes (≥50°)</option>
							</select>
						</div>

						{/* Visible only toggle */}
						<button
							type="button"
							className={`toggle-btn ${visibleOnly ? "active" : ""}`}
							onClick={() => setVisibleOnly(!visibleOnly)}
							aria-pressed={visibleOnly}
						>
							<Sparkles size={14} className={visibleOnly ? "text-emerald" : ""} />
							<span>Naked-Eye Visible Only</span>
						</button>

						{/* Actively transmitting satellite toggle */}
						<button
							type="button"
							className={`toggle-btn ${activeTransmittingOnly ? "active" : ""}`}
							onClick={() => setActiveTransmittingOnly(!activeTransmittingOnly)}
							aria-pressed={activeTransmittingOnly}
							title="Filter to passes for satellites actively transmitting on at least one transmitter (AMSAT 48h reports)"
						>
							<Activity size={14} className={activeTransmittingOnly ? "text-emerald" : ""} />
							<span>Actively Transmitting Only</span>
							<span className="filter-count-badge">
								{isAmsatLoading && amsatEntries.length === 0
									? "(...)"
									: `(${activeTransmittingPassCount})`}
							</span>
						</button>

						{/* Local vs UTC time toggle */}
						<button
							className="time-mode-btn"
							onClick={() => setTimeMode(timeMode === "local" ? "utc" : "local")}
						>
							<Clock size={14} />
							<span>{timeMode === "local" ? "Local Time" : "UTC Time"}</span>
						</button>
					</div>
				</div>

				{/* Row 2: Transmission Type Selector */}
				<div className="filters-row filters-row-secondary">
					<div className="filter-group">
						<span className="filter-label flex-align-gap">
							<Radio size={13} className="text-cyan" />
							<span>Transmission Type:</span>
						</span>
						<div className="btn-tab-group transmission-tabs">
							<button
								className={`filter-chip ${selectedTransmission === "all" ? "active" : ""}`}
								onClick={() => handleSelectTransmission("all")}
							>
								All Modes ({passes.length})
							</button>
							{availableTransmissionTypes.map((type) => {
								const count = passes.filter((p) =>
									matchesTransmissionType(getSatelliteTransmissions(p), type)
								).length;
								return (
									<button
										key={type}
										className={`filter-chip ${selectedTransmission === type ? "active" : ""}`}
										onClick={() => handleSelectTransmission(type)}
									>
										<span>{type}</span>
										<span className="filter-count-badge">({count})</span>
									</button>
								);
							})}
						</div>
					</div>

					{selectedTransmission !== "all" && (
						<div className="transmission-active-indicator">
							<span className="active-mode-tag">
								Filtering: <strong>{selectedTransmission}</strong>
							</span>
							<button
								className="btn-clear-mode"
								onClick={() => handleSelectTransmission("all")}
								title="Show all transmission types"
							>
								<RotateCcw size={12} />
								<span>Show All Modes</span>
							</button>
						</div>
					)}
				</div>

				{/* Row 3: Ideal Passes (Sky Access & Balcony View) */}
				<div className="filters-row filters-row-secondary filters-row-ideal-passes">
					<div className="filter-group">
						<span className="filter-label flex-align-gap">
							<Compass size={13} className="text-cyan" />
							<span>Ideal Passes:</span>
						</span>
						<div className="btn-tab-group sky-direction-tabs">
							<button
								type="button"
								className={`filter-chip ${isEntireSkyActive ? "active" : ""}`}
								onClick={handleSelectEntireSky}
								title="Reset to Entire Sky (View all directions)"
							>
								Entire Sky ({passes.length})
							</button>
							{ALL_SKY_DIRECTIONS.map((dir) => {
								const isChecked = !isEntireSkyActive && idealPassesSettings.directions.includes(dir);
								const dirInfo = SKY_DIRECTION_INFO[dir];
								const countInDir = passes.filter((p) => getPassPrimaryDirection(p) === dir).length;
								return (
									<button
										key={dir}
										type="button"
										className={`filter-chip ${isChecked ? "active" : ""}`}
										onClick={() => handleToggleSkyDirection(dir)}
										title={`Toggle ${dirInfo.label} (${dirInfo.azimuthRange})`}
									>
										<span>{dirInfo.shortLabel}</span>
										<span className="filter-count-badge">({countInDir})</span>
									</button>
								);
							})}
							<button
								type="button"
								className={`filter-chip chip-overhead ${!idealPassesSettings.includeOverhead && !isEntireSkyActive ? "chip-blocked" : ""}`}
								onClick={handleToggleOverheadQuick}
								title="Toggle overhead passes (≥60° zenith) - uncheck for balcony ceilings"
							>
								<span>Overhead (≥60°)</span>
								<span className="filter-count-badge">
									{idealPassesSettings.includeOverhead || isEntireSkyActive ? "Allowed" : "Blocked"}
								</span>
							</button>
							{onOpenIdealPassesModal && (
								<button
									type="button"
									className="btn-configure-sky"
									onClick={onOpenIdealPassesModal}
									title="Open full Sky Access & Balcony Setup modal"
								>
									<SlidersHorizontal size={13} />
									<span>Configure View</span>
								</button>
							)}
						</div>
					</div>

					{!isEntireSkyActive && (
						<div className="transmission-active-indicator ideal-active-indicator">
							<span className="active-mode-tag">
								<Building2 size={12} className="text-cyan inline-icon" />
								Sky Access: <strong>{formatSkyAccessSummary(idealPassesSettings)}</strong>
							</span>
							<button
								type="button"
								className="btn-clear-mode"
								onClick={handleSelectEntireSky}
								title="Reset to Entire Sky"
							>
								<RotateCcw size={12} />
								<span>Show Entire Sky</span>
							</button>
						</div>
					)}
				</div>
			</div>

			{/* Pass count status */}
			<div className="pass-count-summary">
				Showing <strong>{filteredPasses.length}</strong> {isEntireSkyActive ? "satellite passes" : "ideal passes"}
				{activeTransmittingOnly && (
					<span>
						{" "}from <strong>actively transmitting</strong> satellites
					</span>
				)}
				{selectedTransmission !== "all" && (
					<span>
						{" "}for <strong>{selectedTransmission}</strong>
					</span>
				)}
				{!isEntireSkyActive && (
					<span>
						{" "}matching <strong>{formatSkyAccessSummary(idealPassesSettings)}</strong>
						{passes.length > filteredPasses.length && (
							<span className="text-muted"> ({passes.length - filteredPasses.length} obstructed passes hidden)</span>
						)}
					</span>
				)}{" "}
				across the next {formatPredictionPeriod(timePeriodHours)}
			</div>

			{/* Pass Groupings */}
			{Object.keys(groupedPasses).length === 0 ? (
				<div className="empty-results-box">
					<Satellite className="empty-icon" size={28} />
					<div className="empty-title">No passes match current filters</div>
					<div className="empty-subtitle">
						{activeTransmittingOnly && isAmsatLoading && amsatEntries.length === 0
							? "Loading recent AMSAT transmitter activity reports..."
							: activeTransmittingOnly && amsatEntries.length === 0
							? `AMSAT transmitter activity data is currently unavailable. Try disabling "Actively Transmitting Only" or resetting all filters.`
							: activeTransmittingOnly
							? `No passes found for satellites actively transmitting on one of their transmitters under current filters. Try disabling "Actively Transmitting Only" or adjusting other filters.`
							: !isEntireSkyActive
							? `No passes found matching your sky access (${formatSkyAccessSummary(idealPassesSettings)}). Try selecting additional sky directions or resetting to Entire Sky.`
							: selectedTransmission !== "all"
							? `No passes found supporting ${selectedTransmission} under current filters. Try selecting "All Modes" or lowering the minimum elevation.`
							: `Try clearing the "Naked-Eye Visible" toggle or setting the minimum elevation back to ${DEFAULT_MIN_ELEVATION}°.`}
					</div>
					<button
						className="btn-secondary mt-12"
						onClick={resetFilters}
					>
						<SlidersHorizontal size={14} />
						<span>Reset All Filters</span>
					</button>
				</div>
			) : (
				Object.entries(groupedPasses).map(([dayString, dayPasses]) => (
					<div key={dayString} className="day-group">
						<div className="day-header">
							<div className="day-title">{dayString}</div>
							<div className="day-badge">{dayPasses.length} passes</div>
						</div>

						<div className="pass-grid">
							{dayPasses.map((pass) => {
								const isSelected = selectedPassId === pass.id;
								const transmissions = getSatelliteTransmissions(pass);

								// Determine active transmission for this pass card by index:
								// 1. Specific card override index if clicked by user
								// 2. Or matching transmission if global filter is active
								// 3. Or first AMSAT-active transmission when "Actively Transmitting Only" is enabled
								// 4. Or first transmission in list
								const satIdentity = {
									noradId: pass.noradId,
									name: pass.satelliteName,
									displayName: pass.satelliteDisplayName,
								};
								let activeTransIndex = getActiveTransmissionIndex(
									transmissions,
									selectedTransmission,
									cardTransmissionOverrides[pass.id]
								);
								if (
									activeTransmittingOnly &&
									selectedTransmission === "all" &&
									cardTransmissionOverrides[pass.id] === undefined &&
									activeTransIndex >= 0
								) {
									const currentStatus = resolveTransmissionAmsatStatus(
										satIdentity,
										transmissions[activeTransIndex],
										amsatEntries
									);
									if (!currentStatus?.isActive) {
										const firstActiveIdx = transmissions.findIndex(
											(t) =>
												resolveTransmissionAmsatStatus(
													satIdentity,
													t,
													amsatEntries
												)?.isActive
										);
										if (firstActiveIdx !== -1) {
											activeTransIndex = firstActiveIdx;
										}
									}
								}
								const activeTrans = activeTransIndex >= 0 ? transmissions[activeTransIndex] : undefined;

								const isIdeal = isPassIdeal(pass, idealPassesSettings);
								const primaryDir = getPassPrimaryDirection(pass);
								const dirInfo = SKY_DIRECTION_INFO[primaryDir];
								const isOverhead = isPassOverhead(pass, idealPassesSettings.maxElevationThreshold);

								return (
									<div
										key={pass.id}
										className={`pass-card ${isSelected ? "selected-pass-card" : ""}`}
									>
										{/* Top Row: Satellite + Visibility Badge */}
										<div className="pass-card-header">
											<div className="sat-title-group">
												<div
													className="sat-avatar-dot"
													style={{ backgroundColor: pass.satelliteColor }}
												/>
												<div>
													<span className="sat-card-name">
														{pass.satelliteDisplayName}
													</span>
													<span className="sat-card-category">
														{pass.category || "Satellite"} • #{pass.noradId}
													</span>
												</div>
											</div>

											<div className="pass-badges-wrapper">
												{isIdeal && !isEntireSkyActive && (
													<span
														className="vis-pill vis-pill-cyan"
														title={`Ideal pass for your view (culminates in ${dirInfo.label} at ${pass.peakAzimuth}°)`}
													>
														<Compass size={13} />
														<span>Ideal • {dirInfo.shortLabel}</span>
													</span>
												)}
												{isOverhead && (
													<span
														className="vis-pill vis-pill-amber"
														title={`Max elevation reaches ${pass.maxElevation}° (Overhead / Zenith)`}
													>
														Overhead
													</span>
												)}
												{pass.visibility === "visible" ? (
													<span className="vis-pill vis-pill-emerald">
														<Sparkles size={13} />
														<span>Naked Eye</span>
													</span>
												) : pass.visibility === "daylight" ? (
													<span className="vis-pill vis-pill-amber">
														<Radio size={13} />
														<span>Daytime RF</span>
													</span>
												) : (
													<span className="vis-pill vis-pill-violet">
														<Compass size={13} />
														<span>Earth Shadow</span>
													</span>
												)}
											</div>
										</div>

										{/* Time Timeline & Elevation Gauge */}
										<div className="pass-card-body">
											<div className="time-col">
												<div className="time-segment">
													<span className="t-label">AOS (Rise)</span>
													<span className="t-val" title={formatExactTime(pass.startTime)}>{formatTime(pass.startTime)}</span>
													<span className="t-sub">{pass.startDirection} ({pass.startAzimuth}°)</span>
												</div>
												<div className="timeline-arrow">
													<ArrowRight size={14} className="text-muted" />
												</div>
												<div className="time-segment peak-highlight">
													<span className="t-label">MAX CULMINATION</span>
													<span className="t-val highlight-cyan" title={formatExactTime(pass.peakTime)}>{formatTime(pass.peakTime)}</span>
													<span className="t-sub">{pass.peakDirection} ({pass.peakAzimuth}°)</span>
												</div>
												<div className="timeline-arrow">
													<ArrowRight size={14} className="text-muted" />
												</div>
												<div className="time-segment">
													<span className="t-label">LOS (Set)</span>
													<span className="t-val" title={formatExactTime(pass.endTime)}>{formatTime(pass.endTime)}</span>
													<span className="t-sub">{pass.endDirection} ({pass.endAzimuth}°)</span>
												</div>
											</div>

											{/* Elevation Arc & Duration */}
											<div className="elevation-col">
												<div className="el-badge-display">
													<span
														className={`badge-elevation-pill ${
															pass.maxElevation >= 50
																? "el-high"
																: pass.maxElevation >= 25
																? "el-med"
																: "el-low"
														}`}
													>
														{pass.maxElevation}° Max
													</span>
													<span className="duration-pill">
														{formatDuration(pass.durationSec)}
													</span>
												</div>
												<div className="range-info">
													Slant Range: <strong>{pass.minRangeKm} km</strong>
												</div>
											</div>
										</div>

										{/* Transmission Mode & Corresponding Frequency Section */}
										<TransmissionSelectorCard
											transmissions={transmissions}
											activeIndex={activeTransIndex}
											onSelectIndex={(idx) => handleSetCardTransmission(pass.id, idx)}
											satellite={satIdentity}
											stopPropagation
										/>

										{/* Card Footer: Summary and Radar Action */}
										<div className="pass-card-footer">
											<div
												className="pass-footer-summary"
												title={activeTrans ? `${activeTrans.type}: ${activeTrans.frequency}` : ""}
											>
												<span className="summary-dot" />
												<span className="summary-text">
													{activeTrans ? `${activeTrans.type} • ${activeTrans.frequency}` : "Active pass"}
												</span>
												<AmsatActiveBadge
													status={resolveTransmissionAmsatStatus(
														satIdentity,
														activeTrans,
														amsatEntries
													)}
													compact
												/>
											</div>
											<button
												className="radar-view-btn"
												onClick={() => onSelectPassForRadar(pass)}
											>
												<Radar size={14} />
												<span>Track on Radar</span>
											</button>
										</div>
									</div>
								);
							})}
						</div>
					</div>
				))
			)}
		</div>
	);
};
