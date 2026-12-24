import React from "react";
import { Radio } from "lucide-react";
import type { SatelliteTransmission } from "../types";
import { getTransmissionLabel } from "../utils/satelliteTracker";

interface TransmissionSelectorCardProps {
	transmissions: SatelliteTransmission[];
	activeIndex: number;
	onSelectIndex: (index: number, transmission: SatelliteTransmission) => void;
	className?: string;
	modeLabel?: string;
	frequencyLabel?: string;
	stopPropagation?: boolean;
}

/**
 * Interactive transmission selector and detail card showing mode chips,
 * band badge, frequency, type indicator, and full description.
 */
export const TransmissionSelectorCard: React.FC<TransmissionSelectorCardProps> = ({
	transmissions,
	activeIndex,
	onSelectIndex,
	className = "",
	modeLabel = "Mode:",
	frequencyLabel = "Frequency:",
	stopPropagation = false,
}) => {
	const activeTrans = activeIndex >= 0 ? transmissions[activeIndex] : undefined;

	return (
		<div className={`pass-transmission-card ${className}`.trim()}>
			<div className="transmission-mode-header">
				<div className="mode-title-group">
					<span className="mode-label">{modeLabel}</span>
					<div className="trans-pill-group">
						{transmissions.map((t, idx) => {
							const isActive = idx === activeIndex;
							const label = getTransmissionLabel(transmissions, idx);
							return (
								<button
									key={`${t.type}-${t.frequency}-${idx}`}
									type="button"
									className={`trans-mode-pill ${isActive ? "active" : ""}`}
									onClick={(e) => {
										if (stopPropagation) e.stopPropagation();
										onSelectIndex(idx, t);
									}}
									title={
										t.description
											? `Switch to ${t.type} (${t.frequency}) — ${t.description}`
											: `Switch to ${t.type} (${t.frequency})`
									}
								>
									{label}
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
					{activeTrans?.type && (
						<span className="freq-mode-indicator">{activeTrans.type}</span>
					)}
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
	className?: string;
}

/**
 * Full list of all satellite transmissions showing type, frequency,
 * band badge, and full description for each transmitter.
 */
export const TransmissionSpecList: React.FC<TransmissionSpecListProps> = ({
	transmissions,
	className = "",
}) => {
	if (transmissions.length === 0) return null;

	return (
		<div className={`transmissions-spec-list ${className}`.trim()}>
			{transmissions.map((t, idx) => (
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
					</div>
					{t.description && (
						<div className="spec-desc-text">{t.description}</div>
					)}
				</div>
			))}
		</div>
	);
};
