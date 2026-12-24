import React from "react";
import { Radio, Activity } from "lucide-react";
import type { AmsatTransmitterStatus, SatelliteTransmission } from "../types";
import { getTransmissionLabel } from "../utils/satelliteTracker";
import { useAmsatStatus } from "../context/amsatContextValue";
import { resolveTransmissionAmsatStatus, type SatelliteIdentity } from "../utils/amsatStatus";

interface AmsatActiveBadgeProps {
	status: AmsatTransmitterStatus | null;
	compact?: boolean;
	className?: string;
}

/**
 * Displays an activity indicator badge when AMSAT status reports show the
 * transmitter was heard active within the last 48 hours (2 days).
 */
export const AmsatActiveBadge: React.FC<AmsatActiveBadgeProps> = ({
	status,
	compact = false,
	className = "",
}) => {
	if (!status || !status.isActive) return null;

	return (
		<span
			className={`amsat-active-badge ${compact ? "amsat-active-badge-compact" : ""} ${className}`.trim()}
			title={status.tooltip}
			aria-label={status.tooltip}
		>
			<Activity size={11} className="amsat-active-icon" />
			<span>{compact ? "Active" : "Active (48h)"}</span>
		</span>
	);
};

interface TransmissionSelectorCardProps {
	transmissions: SatelliteTransmission[];
	activeIndex: number;
	onSelectIndex: (index: number, transmission: SatelliteTransmission) => void;
	satellite?: SatelliteIdentity;
	className?: string;
	modeLabel?: string;
	frequencyLabel?: string;
	stopPropagation?: boolean;
}

/**
 * Interactive transmission selector and detail card showing mode chips,
 * band badge, frequency, type indicator, AMSAT 48h active status, and full description.
 */
export const TransmissionSelectorCard: React.FC<TransmissionSelectorCardProps> = ({
	transmissions,
	activeIndex,
	onSelectIndex,
	satellite,
	className = "",
	modeLabel = "Mode:",
	frequencyLabel = "Frequency:",
	stopPropagation = false,
}) => {
	const { entries: amsatEntries } = useAmsatStatus();
	const activeTrans = activeIndex >= 0 ? transmissions[activeIndex] : undefined;
	const activeAmsatStatus = resolveTransmissionAmsatStatus(satellite, activeTrans, amsatEntries);

	return (
		<div className={`pass-transmission-card ${className}`.trim()}>
			<div className="transmission-mode-header">
				<div className="mode-title-group">
					<span className="mode-label">{modeLabel}</span>
					<div className="trans-pill-group">
						{transmissions.map((t, idx) => {
							const isActive = idx === activeIndex;
							const label = getTransmissionLabel(transmissions, idx);
							const amsatStatus = resolveTransmissionAmsatStatus(satellite, t, amsatEntries);
							const baseTitle = t.description
								? `Switch to ${t.type} (${t.frequency}) — ${t.description}`
								: `Switch to ${t.type} (${t.frequency})`;
							const pillTitle = amsatStatus?.isActive
								? `${baseTitle} • ${amsatStatus.tooltip}`
								: baseTitle;

							return (
								<button
									key={`${t.type}-${t.frequency}-${idx}`}
									type="button"
									className={`trans-mode-pill ${isActive ? "active" : ""} ${
										amsatStatus?.isActive ? "trans-pill-amsat-active" : ""
									}`.trim()}
									onClick={(e) => {
										if (stopPropagation) e.stopPropagation();
										onSelectIndex(idx, t);
									}}
									title={pillTitle}
								>
									<span>{label}</span>
									{amsatStatus?.isActive && (
										<Activity
											size={11}
											className="amsat-pill-icon"
											aria-label="Reported active on AMSAT in last 48 hours"
										/>
									)}
								</button>
							);
						})}
					</div>
				</div>

				{activeTrans?.band && (
					<span className="freq-band-tag">{activeTrans.band}</span>
				)}
			</div>

			<div className="frequency-hero-display">
				<div className="freq-main-row">
					<div className="freq-left">
						<Radio size={14} className="text-cyan freq-icon-pulse" />
						<span className="freq-caption">{frequencyLabel}</span>
						<span className="freq-val highlight-cyan">
							{activeTrans?.frequency || "Unspecified"}
						</span>
					</div>
					<div className="freq-right-tags">
						<AmsatActiveBadge status={activeAmsatStatus} />
						{activeTrans?.type && (
							<span className="freq-mode-indicator">{activeTrans.type}</span>
						)}
					</div>
				</div>
				{activeTrans?.description && (
					<div className="freq-desc-text">{activeTrans.description}</div>
				)}
			</div>
		</div>
	);
};

interface TransmissionSpecListProps {
	transmissions: SatelliteTransmission[];
	satellite?: SatelliteIdentity;
	className?: string;
}

/**
 * Full list of all satellite transmissions showing type, frequency,
 * band badge, AMSAT 48h active status, and full description for each transmitter.
 */
export const TransmissionSpecList: React.FC<TransmissionSpecListProps> = ({
	transmissions,
	satellite,
	className = "",
}) => {
	const { entries: amsatEntries } = useAmsatStatus();

	if (transmissions.length === 0) return null;

	return (
		<div className={`transmissions-spec-list ${className}`.trim()}>
			{transmissions.map((t, idx) => {
				const amsatStatus = resolveTransmissionAmsatStatus(satellite, t, amsatEntries);
				return (
					<div
						key={`${t.type}-${t.frequency}-${idx}`}
						className="transmission-spec-item"
					>
						<div className="spec-item-header">
							<span className="spec-type-tag">{t.type}</span>
							<span className="spec-freq-val highlight-cyan">
								<Radio size={11} className="inline-icon" />
								{t.frequency}
							</span>
							{t.band && <span className="spec-band-pill">{t.band}</span>}
							<AmsatActiveBadge status={amsatStatus} />
						</div>
						{t.description && (
							<div className="spec-desc-text">{t.description}</div>
						)}
					</div>
				);
			})}
		</div>
	);
};
