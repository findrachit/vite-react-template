import { useState, useEffect, useMemo, useCallback } from "react";
import "./App.css";
import defaultSatellitesJson from "../data/satellites.json";
import type {
	SatelliteInfo,
	ObserverLocation,
	SatellitePass,
	LiveTelemetry,
	IdealPassesSettings,
} from "./types";
import {
	calculatePasses,
	calculateLiveTelemetry,
	DEFAULT_PREDICTION_HOURS,
	DEFAULT_MIN_ELEVATION,
	isNewerTle,
} from "./utils/satelliteTracker";
import {
	loadIdealPassesSettings,
	saveIdealPassesSettings,
	isPassIdeal,
} from "./utils/idealPasses";
import { TabType, resolveTabFromPath, ROUTE_PATHS, TAB_TITLES } from "./routes";
import { Starfield } from "./components/Starfield";
import { Header } from "./components/Header";
import { NavigationTabs } from "./components/NavigationTabs";
import { PassCountdown } from "./components/PassCountdown";
import { PassList } from "./components/PassList";
import { SkyRadar } from "./components/SkyRadar";
import { SatelliteFleet } from "./components/SatelliteFleet";
import { LocationModal } from "./components/LocationModal";
import { AddSatelliteModal } from "./components/AddSatelliteModal";
import { FleetAccessModal } from "./components/FleetAccessModal";
import { IdealPassesModal } from "./components/IdealPassesModal";
import { Check, AlertCircle, X, ShieldCheck } from "lucide-react";
import { KNOWN_METADATA } from "./utils/knownMetadata";

const STORAGE_KEY_LOCATION = "astropass_user_location";
const STORAGE_KEY_SATELLITES = "astropass_custom_satellites";
const STORAGE_KEY_AUTH_TOKEN = "astropass_fleet_auth_token";
const STORAGE_KEY_TIME_PERIOD = "astropass_pass_duration_hours";

const DEFAULT_OBSERVER: ObserverLocation = {
	name: "London (Observer)",
	latitude: 51.5074,
	longitude: -0.1278,
	altitude: 0.05,
	isGps: false,
};

function enrichSatelliteMetadata(sat: SatelliteInfo): SatelliteInfo {
	const known = KNOWN_METADATA[sat.noradId];
	if (!known) return sat;
	return {
		...sat,
		displayName: sat.displayName && !sat.displayName.startsWith("Satellite ") ? sat.displayName : (known.displayName || sat.displayName),
		category: sat.category && sat.category !== "Tracked Asset" && sat.category !== "User Tracked Asset" ? sat.category : (known.category || sat.category),
		color: sat.color || known.color || "#38bdf8",
		frequency: sat.frequency || known.frequency,
		transmissions: sat.transmissions && sat.transmissions.length > 0 ? sat.transmissions : known.transmissions,
	};
}

export function App() {
	// 1. Satellites State
	const [satellites, setSatellites] = useState<SatelliteInfo[]>(() => {
		const defaultList = defaultSatellitesJson as SatelliteInfo[];
		try {
			const saved = localStorage.getItem(STORAGE_KEY_SATELLITES);
			if (saved) {
				const custom = JSON.parse(saved) as SatelliteInfo[];
				const ids = new Set(defaultList.map((s) => s.id));
				const noradIds = new Set(defaultList.map((s) => s.noradId));
				const extras = custom
					.filter((s) => !ids.has(s.id) && !noradIds.has(s.noradId))
					.map(enrichSatelliteMetadata);
				return [...defaultList, ...extras];
			}
		} catch {
			// ignore localStorage error
		}
		return defaultList;
	});

	// 2. Observer Location State
	const [location, setLocation] = useState<ObserverLocation>(() => {
		try {
			const saved = localStorage.getItem(STORAGE_KEY_LOCATION);
			if (saved) return JSON.parse(saved);
		} catch {
			// ignore localStorage error
		}
		return DEFAULT_OBSERVER;
	});

	// 3. UI and Modals State
	const [activeTab, setActiveTab] = useState<TabType>(() => {
		if (typeof window !== "undefined") {
			return resolveTabFromPath(window.location.pathname);
		}
		return "hero";
	});
	const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
	const [isAddModalOpen, setIsAddModalOpen] = useState(false);
	const [isAccessModalOpen, setIsAccessModalOpen] = useState(false);
	const [selectedPass, setSelectedPass] = useState<SatellitePass | null>(null);
	const [selectedTransmissionType, setSelectedTransmissionType] = useState<string>("all");
	const [isRefreshing, setIsRefreshing] = useState(false);

	// Synchronize URL and handle browser back/forward buttons
	useEffect(() => {
		const initialPath = window.location.pathname;
		const matchedTab = resolveTabFromPath(initialPath);

		if (initialPath === "/" || initialPath === "") {
			window.history.replaceState({ tab: matchedTab }, "", ROUTE_PATHS.hero);
		} else {
			window.history.replaceState({ tab: matchedTab }, "", initialPath);
		}

		const handlePopState = (e: PopStateEvent) => {
			const currentPath = window.location.pathname;
			const targetTab = (e.state && e.state.tab) || resolveTabFromPath(currentPath);
			setActiveTab(targetTab);
		};

		window.addEventListener("popstate", handlePopState);
		return () => window.removeEventListener("popstate", handlePopState);
	}, []);

	// Update document title dynamically based on active view
	useEffect(() => {
		document.title = TAB_TITLES[activeTab] || "AstroPass";
	}, [activeTab]);

	const navigateToTab = useCallback((tab: TabType) => {
		setActiveTab(tab);
		const targetPath = ROUTE_PATHS[tab];
		if (window.location.pathname !== targetPath) {
			window.history.pushState({ tab }, "", targetPath);
		}
	}, []);

	// 4. Access Control State
	const [authToken, setAuthToken] = useState<string>(() => {
		try {
			return localStorage.getItem(STORAGE_KEY_AUTH_TOKEN) || "";
		} catch {
			return "";
		}
	});
	const [isAuthorized, setIsAuthorized] = useState<boolean>(false);
	const [toast, setToast] = useState<{
		type: "success" | "error" | "info";
		message: string;
	} | null>(null);

	// 5. Passes State (Configurable prediction window, default 24 hours)
	const [refreshKey, setRefreshKey] = useState(0);
	const [currentTime, setCurrentTime] = useState(new Date());
	const [timePeriodHours, setTimePeriodHours] = useState<number>(() => {
		try {
			const saved = localStorage.getItem(STORAGE_KEY_TIME_PERIOD);
			if (saved) {
				const parsed = parseInt(saved, 10);
				if (!isNaN(parsed) && parsed >= 12 && parsed <= 168 && parsed % 12 === 0) {
					return parsed;
				}
			}
		} catch {
			// ignore localStorage error
		}
		return DEFAULT_PREDICTION_HOURS;
	});

	const handleSelectTimePeriod = useCallback((hours: number) => {
		setTimePeriodHours(hours);
		try {
			localStorage.setItem(STORAGE_KEY_TIME_PERIOD, hours.toString());
		} catch {
			// ignore localStorage error
		}
	}, []);

	// 6. Ideal Passes (Sky Access & Balcony Profile) State
	const [idealPassesSettings, setIdealPassesSettings] = useState<IdealPassesSettings>(() => {
		return loadIdealPassesSettings();
	});
	const [isIdealPassesModalOpen, setIsIdealPassesModalOpen] = useState(false);

	const handleSaveIdealPassesSettings = useCallback((newSettings: IdealPassesSettings) => {
		setIdealPassesSettings(newSettings);
		saveIdealPassesSettings(newSettings);
	}, []);

	// Auto-dismiss toast notification after 5 seconds
	useEffect(() => {
		if (!toast) return;
		const timer = setTimeout(() => setToast(null), 5000);
		return () => clearTimeout(timer);
	}, [toast]);

	// Initialize and verify authentication from localStorage
	useEffect(() => {
		let isMounted = true;

		async function initAuth() {
			let candidateToken = "";

			try {
				candidateToken = localStorage.getItem(STORAGE_KEY_AUTH_TOKEN) || "";
			} catch {
				// ignore
			}

			if (!candidateToken) {
				if (isMounted) setIsAuthorized(false);
				return;
			}

			try {
				const res = await fetch("/api/auth/verify", {
					method: "POST",
					headers: {
						Authorization: `Bearer ${candidateToken}`,
					},
				});

				if (!isMounted) return;

				if (res.ok) {
					setAuthToken(candidateToken);
					setIsAuthorized(true);
				} else {
					setIsAuthorized(false);
				}
			} catch (err) {
				console.warn("Auth check error:", err);
				if (isMounted) setIsAuthorized(false);
			}
		}

		initAuth();

		return () => {
			isMounted = false;
		};
	}, []);

	// Helper to refresh TLEs for any local-only satellites not present on the server
	const refreshLocalTles = useCallback(
		async (sats: SatelliteInfo[], forceRefresh = false): Promise<SatelliteInfo[]> => {
			return Promise.all(
				sats.map(async (s) => {
					try {
						const res = await fetch(
							`/api/tle/${s.noradId}${forceRefresh ? "?refresh=1" : ""}`
						);
						if (!res.ok) return s;
						const data = (await res.json()) as {
							tleLine1?: string;
							tleLine2?: string;
						};
						if (
							data.tleLine1 &&
							data.tleLine2 &&
							isNewerTle(data.tleLine1, s.tleLine1)
						) {
							return {
								...s,
								tleLine1: data.tleLine1,
								tleLine2: data.tleLine2,
							};
						}
					} catch {
						// Ignore per-satellite TLE refresh error
					}
					return s;
				})
			);
		},
		[]
	);

	// Synchronize satellite fleet with server storage (and refresh live TLEs)
	useEffect(() => {
		let isMounted = true;

		async function fetchFleetFromKV() {
			try {
				const res = await fetch("/api/satellites");
				if (!res.ok) throw new Error("Failed to fetch fleet");
				const kvSats = (await res.json()) as SatelliteInfo[];
				if (!isMounted || !Array.isArray(kvSats) || kvSats.length === 0) return;

				const enrichedKv = kvSats.map(enrichSatelliteMetadata);

				// Check if there are local offline additions to sync to server
				try {
					const saved = localStorage.getItem(STORAGE_KEY_SATELLITES);
					if (saved) {
						const custom = JSON.parse(saved) as SatelliteInfo[];
						const kvByNorad = new Map(enrichedKv.map((s) => [s.noradId, s]));
						const kvIds = new Set(enrichedKv.map((s) => s.id));

						// Keep local custom TLEs in sync with fresher server TLEs
						const syncedCustom = custom.map((c) => {
							const serverMatch = kvByNorad.get(c.noradId);
							if (serverMatch && isNewerTle(serverMatch.tleLine1, c.tleLine1)) {
								return {
									...c,
									tleLine1: serverMatch.tleLine1,
									tleLine2: serverMatch.tleLine2,
								};
							}
							return c;
						});

						const unsynced = syncedCustom.filter(
							(s) => !kvIds.has(s.id) && !kvByNorad.has(s.noradId)
						);

						const refreshedUnsynced =
							unsynced.length > 0 ? await refreshLocalTles(unsynced) : [];

						// Persist updated local custom TLEs back to localStorage
						const updatedCustom = syncedCustom.map((c) => {
							const refreshed = refreshedUnsynced.find((u) => u.noradId === c.noradId);
							return refreshed || c;
						});
						try {
							localStorage.setItem(STORAGE_KEY_SATELLITES, JSON.stringify(updatedCustom));
						} catch {
							// ignore
						}

						// If user has a valid auth token, sync custom satellites to server
						if (refreshedUnsynced.length > 0 && authToken) {
							for (const s of refreshedUnsynced) {
								await fetch("/api/satellites", {
									method: "POST",
									headers: {
										"Content-Type": "application/json",
										Authorization: `Bearer ${authToken}`,
									},
									body: JSON.stringify(s),
								}).catch(() => {});
							}
						}

						if (!isMounted) return;

						if (refreshedUnsynced.length > 0) {
							const enrichedUnsynced = refreshedUnsynced.map(enrichSatelliteMetadata);
							setSatellites([...enrichedKv, ...enrichedUnsynced]);
							return;
						}
					}
				} catch {
					// ignore localStorage sync error
				}

				if (isMounted) {
					setSatellites(enrichedKv);
				}
			} catch (err) {
				console.warn("Using offline / initial satellite catalog:", err);
			}
		}

		fetchFleetFromKV();

		return () => {
			isMounted = false;
		};
	}, [authToken, refreshLocalTles]);

	// Auto-detect GPS location on initial load if not already saved
	useEffect(() => {
		if (localStorage.getItem(STORAGE_KEY_LOCATION)) return;

		if ("geolocation" in navigator) {
			navigator.geolocation.getCurrentPosition(
				(pos) => {
					const gpsLoc: ObserverLocation = {
						name: "My Current Location",
						latitude: pos.coords.latitude,
						longitude: pos.coords.longitude,
						altitude: (pos.coords.altitude || 50) / 1000,
						isGps: true,
					};
					setLocation(gpsLoc);
					try {
						localStorage.setItem(STORAGE_KEY_LOCATION, JSON.stringify(gpsLoc));
					} catch {
						// ignore
					}
				},
				() => {
					// User declined or error, stick with default
				},
				{ timeout: 8000 }
			);
		}
	}, []);

	// Recalculate passes for configured prediction window with useMemo
	const passes = useMemo(() => {
		if (refreshKey < 0) return [];
		const now = new Date();
		return calculatePasses(satellites, location, now, timePeriodHours, DEFAULT_MIN_ELEVATION);
	}, [satellites, location, refreshKey, timePeriodHours]);

	const recomputePasses = useCallback(async () => {
		setIsRefreshing(true);
		try {
			const res = await fetch("/api/satellites?refresh=1");
			if (res.ok) {
				const kvSats = (await res.json()) as SatelliteInfo[];
				if (Array.isArray(kvSats) && kvSats.length > 0) {
					const enrichedKv = kvSats.map(enrichSatelliteMetadata);
					const kvByNorad = new Map(enrichedKv.map((s) => [s.noradId, s]));

					// Also refresh any local-only custom satellites not in KV
					const localOnly = satellites.filter((s) => !kvByNorad.has(s.noradId));
					const refreshedLocal =
						localOnly.length > 0 ? await refreshLocalTles(localOnly, true) : [];

					const merged = [...enrichedKv, ...refreshedLocal.map(enrichSatelliteMetadata)];
					setSatellites(merged);

					try {
						const customOnly = merged.filter(
							(s) => !defaultSatellitesJson.some((d) => d.id === s.id || d.noradId === s.noradId)
						);
						localStorage.setItem(STORAGE_KEY_SATELLITES, JSON.stringify(customOnly));
					} catch {
						// ignore
					}
				}
			}
		} catch (err) {
			console.warn("Failed to refresh live TLEs:", err);
		} finally {
			setRefreshKey((k) => k + 1);
			setTimeout(() => setIsRefreshing(false), 300);
		}
	}, [satellites, refreshLocalTles]);

	// Live telemetry ticker (every 1 second)
	const [liveTelemetries, setLiveTelemetries] = useState<Record<string, LiveTelemetry | null>>({});

	useEffect(() => {
		const tick = () => {
			const now = new Date();
			setCurrentTime(now);

			const updated: Record<string, LiveTelemetry | null> = {};
			satellites.forEach((sat) => {
				updated[sat.id] = calculateLiveTelemetry(sat, location, now);
			});
			setLiveTelemetries(updated);
		};

		tick();
		const interval = setInterval(tick, 1000);
		return () => clearInterval(interval);
	}, [satellites, location]);

	// Identify active pass (right now) and immediate next upcoming pass
	const { activePass, nextPass } = useMemo(() => {
		const nowMs = currentTime.getTime();
		let active: SatellitePass | null = null;
		let next: SatellitePass | null = null;

		// When restricted sky access is set (e.g. east & south balconies), focus on passes the observer can track
		const candidatePasses = idealPassesSettings.entireSky
			? passes
			: passes.filter((p) => isPassIdeal(p, idealPassesSettings));

		const effectivePasses = candidatePasses.length > 0 ? candidatePasses : passes;

		for (const p of effectivePasses) {
			const startMs = p.startTime.getTime();
			const endMs = p.endTime.getTime();

			if (nowMs >= startMs && nowMs <= endMs) {
				active = p;
				break;
			}
			if (startMs > nowMs && !next) {
				next = p;
			}
		}

		return { activePass: active, nextPass: next };
	}, [passes, currentTime, idealPassesSettings]);

	// Location saving handler
	const handleSaveLocation = (newLoc: ObserverLocation) => {
		setLocation(newLoc);
		try {
			localStorage.setItem(STORAGE_KEY_LOCATION, JSON.stringify(newLoc));
		} catch {
			// ignore
		}
	};

	// Auth token verification & save handler
	const handleSaveToken = async (candidate: string): Promise<boolean> => {
		try {
			const res = await fetch("/api/auth/verify", {
				method: "POST",
				headers: {
					Authorization: `Bearer ${candidate}`,
				},
			});

			if (res.ok) {
				setAuthToken(candidate);
				setIsAuthorized(true);
				try {
					localStorage.setItem(STORAGE_KEY_AUTH_TOKEN, candidate);
				} catch {
					// ignore
				}
				setToast({
					type: "success",
					message: "Fleet access authorized! Full management unlocked.",
				});
				return true;
			}
		} catch (err) {
			console.error("Token verification failed:", err);
		}
		return false;
	};

	// Clear auth token (lock fleet)
	const handleClearToken = () => {
		setAuthToken("");
		setIsAuthorized(false);
		try {
			localStorage.removeItem(STORAGE_KEY_AUTH_TOKEN);
		} catch {
			// ignore
		}
		setToast({
			type: "info",
			message: "Fleet locked. Management capabilities returned to Read-Only mode.",
		});
	};

	// Add satellite with access-control check
	const handleAddSatellite = async (newSat: SatelliteInfo) => {
		if (!isAuthorized && !authToken) {
			setToast({
				type: "error",
				message: "Access Denied: Please enter a valid fleet access token to add satellites.",
			});
			setIsAccessModalOpen(true);
			return;
		}

		try {
			const res = await fetch("/api/satellites", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${authToken}`,
				},
				body: JSON.stringify(newSat),
			});

			if (res.status === 401) {
				setIsAuthorized(false);
				setToast({
					type: "error",
					message: "Access Denied: Invalid fleet token. Enter a valid token to add satellites.",
				});
				setIsAccessModalOpen(true);
				return;
			}

			if (!res.ok) {
				const errData = await res.json().catch(() => ({}));
				throw new Error(errData.error || "Failed to save satellite");
			}

			// Update state only on verified server success
			setSatellites((prev) => {
				const exists = prev.some((s) => s.id === newSat.id || s.noradId === newSat.noradId);
				const updated = exists
					? prev.map((s) => (s.id === newSat.id || s.noradId === newSat.noradId ? newSat : s))
					: [...prev, newSat];
				try {
					const customOnly = updated.filter(
						(s) => !defaultSatellitesJson.some((d) => d.id === s.id || d.noradId === s.noradId)
					);
					localStorage.setItem(STORAGE_KEY_SATELLITES, JSON.stringify(customOnly));
				} catch {
					// ignore
				}
				return updated;
			});

			setToast({
				type: "success",
				message: `Satellite ${newSat.displayName} added to fleet!`,
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : "Failed to persist satellite";
			setToast({ type: "error", message: msg });
		}
	};

	// Delete satellite with access-control check
	const handleDeleteSatellite = async (idOrNorad: string | number) => {
		const targetStr = idOrNorad.toString();

		if (!isAuthorized && !authToken) {
			setToast({
				type: "error",
				message: "Access Denied: Please enter a valid fleet access token to delete satellites.",
			});
			setIsAccessModalOpen(true);
			return;
		}

		try {
			const res = await fetch(`/api/satellites/${targetStr}`, {
				method: "DELETE",
				headers: {
					Authorization: `Bearer ${authToken}`,
				},
			});

			if (res.status === 401) {
				setIsAuthorized(false);
				setToast({
					type: "error",
					message: "Access Denied: Invalid fleet token. Enter a valid token to delete satellites.",
				});
				setIsAccessModalOpen(true);
				return;
			}

			if (!res.ok) {
				const errData = await res.json().catch(() => ({}));
				throw new Error(errData.error || "Failed to delete satellite");
			}

			// Update state only on verified server success
			setSatellites((prev) => {
				const updated = prev.filter((s) => s.id !== targetStr && s.noradId.toString() !== targetStr);
				try {
					const customOnly = updated.filter(
						(s) => !defaultSatellitesJson.some((d) => d.id === s.id || d.noradId === s.noradId)
					);
					localStorage.setItem(STORAGE_KEY_SATELLITES, JSON.stringify(customOnly));
				} catch {
					// ignore
				}
				return updated;
			});

			setToast({
				type: "success",
				message: "Satellite removed from fleet.",
			});
		} catch (err: unknown) {
			const msg = err instanceof Error ? err.message : "Failed to delete satellite";
			setToast({ type: "error", message: msg });
		}
	};

	// Reset fleet to default catalog with access-control check
	const handleResetFleet = async () => {
		if (!isAuthorized && !authToken) {
			setToast({
				type: "error",
				message: "Access Denied: Please enter a valid fleet access token to reset the fleet.",
			});
			setIsAccessModalOpen(true);
			return;
		}

		try {
			const res = await fetch("/api/satellites/reset", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${authToken}`,
				},
			});

			if (res.status === 401) {
				setIsAuthorized(false);
				setToast({
					type: "error",
					message: "Access Denied: Invalid fleet token. Enter a valid token to reset fleet.",
				});
				setIsAccessModalOpen(true);
				return;
			}

			if (res.ok) {
				const data = await res.json();
				if (Array.isArray(data.satellites)) {
					setSatellites(data.satellites);
					try {
						localStorage.removeItem(STORAGE_KEY_SATELLITES);
					} catch {
						// ignore
					}
					setToast({
						type: "success",
						message: "Fleet reset back to default catalog.",
					});
					return;
				}
			}
		} catch (err) {
			console.warn("Reset failed:", err);
			setToast({
				type: "error",
				message: "Failed to reset fleet.",
			});
		}
	};

	const handleSelectPassForRadar = useCallback((pass: SatellitePass) => {
		setSelectedPass(pass);
		navigateToTab("radar");
		const tabsEl = document.getElementById("main-nav-tabs");
		if (tabsEl) {
			tabsEl.scrollIntoView({ behavior: "smooth" });
		} else {
			window.scrollTo({ top: 0, behavior: "smooth" });
		}
	}, [navigateToTab]);

	const activeSelectedPass = useMemo(() => {
		if (selectedPass && passes.some((p) => p.id === selectedPass.id)) {
			return selectedPass;
		}
		return passes[0] || null;
	}, [selectedPass, passes]);

	return (
		<div className="app-wrapper">
			{/* Animated cosmic background */}
			<Starfield />

			{/* Floating Access / Action Toast Banner */}
			{toast && (
				<div className={`toast-banner toast-${toast.type}`}>
					<div className="toast-content">
						{toast.type === "success" && <Check size={18} className="toast-icon" />}
						{toast.type === "error" && <AlertCircle size={18} className="toast-icon" />}
						{toast.type === "info" && <ShieldCheck size={18} className="toast-icon" />}
						<span>{toast.message}</span>
					</div>
					<button className="toast-close-btn" onClick={() => setToast(null)} title="Dismiss">
						<X size={14} />
					</button>
				</div>
			)}

			{/* Main Mission Control Header */}
			<Header
				location={location}
				onOpenLocationModal={() => setIsLocationModalOpen(true)}
				onOpenAddSatelliteModal={() => setIsAddModalOpen(true)}
				onRefresh={recomputePasses}
				isRefreshing={isRefreshing}
				isAuthorized={isAuthorized}
				onOpenAccessModal={() => setIsAccessModalOpen(true)}
				timePeriodHours={timePeriodHours}
				onSelectTimePeriod={handleSelectTimePeriod}
				onNavigateHome={() => navigateToTab("hero")}
				idealPassesSettings={idealPassesSettings}
				onOpenIdealPassesModal={() => setIsIdealPassesModalOpen(true)}
			/>

			{/* Main Dashboard Content */}
			<main className="main-content">
				{/* Dashboard Navigation Tabs */}
				<NavigationTabs
					activeTab={activeTab}
					onSelectTab={navigateToTab}
					passCount={
						idealPassesSettings.entireSky
							? passes.length
							: passes.filter((p) => isPassIdeal(p, idealPassesSettings)).length
					}
					satelliteCount={satellites.length}
					hasActivePass={Boolean(activePass)}
				/>

				{/* Tab 1: Next Upcoming Pass (Hero View) */}
				{activeTab === "hero" && (
					<div className="hero-page-view">
						<PassCountdown
							nextPass={nextPass}
							activePass={activePass}
							liveTelemetry={activePass ? liveTelemetries[activePass.satelliteId] : null}
							onSelectPassForRadar={handleSelectPassForRadar}
							selectedTransmissionType={selectedTransmissionType}
							onSelectTransmissionType={setSelectedTransmissionType}
							timePeriodHours={timePeriodHours}
							onViewAllPasses={() => navigateToTab("passes")}
							passCount={passes.length}
							idealPassesSettings={idealPassesSettings}
							onOpenIdealPassesModal={() => setIsIdealPassesModalOpen(true)}
						/>
					</div>
				)}

				{/* Tab 2: Configured Pass Schedule */}
				{activeTab === "passes" && (
					<PassList
						passes={passes}
						satellites={satellites}
						onSelectPassForRadar={handleSelectPassForRadar}
						selectedPassId={activeSelectedPass?.id}
						selectedTransmissionType={selectedTransmissionType}
						onSelectTransmissionType={setSelectedTransmissionType}
						timePeriodHours={timePeriodHours}
						onSelectTimePeriod={handleSelectTimePeriod}
						idealPassesSettings={idealPassesSettings}
						onSaveIdealPassesSettings={handleSaveIdealPassesSettings}
						onOpenIdealPassesModal={() => setIsIdealPassesModalOpen(true)}
					/>
				)}

				{/* Tab 3: Sky Radar & Polar Dome */}
				{activeTab === "radar" && (
					<SkyRadar
						passes={passes}
						selectedPass={activeSelectedPass}
						onSelectPass={setSelectedPass}
						liveTelemetries={liveTelemetries}
						satellites={satellites}
						idealPassesSettings={idealPassesSettings}
						onOpenIdealPassesModal={() => setIsIdealPassesModalOpen(true)}
					/>
				)}

				{/* Tab 4: Tracked Fleet Specifications & Telemetry */}
				{activeTab === "fleet" && (
					<SatelliteFleet
						satellites={satellites}
						liveTelemetries={liveTelemetries}
						location={location}
						onOpenAddModal={() => setIsAddModalOpen(true)}
						onDeleteSatellite={handleDeleteSatellite}
						onResetFleet={handleResetFleet}
						isAuthorized={isAuthorized}
						onOpenAccessModal={() => setIsAccessModalOpen(true)}
					/>
				)}
			</main>

			{/* Location Setting Modal */}
			<LocationModal
				isOpen={isLocationModalOpen}
				onClose={() => setIsLocationModalOpen(false)}
				currentLocation={location}
				onSaveLocation={handleSaveLocation}
			/>

			{/* Ideal Passes (Sky Access & Balcony View) Setting Modal */}
			{isIdealPassesModalOpen && (
				<IdealPassesModal
					isOpen={isIdealPassesModalOpen}
					onClose={() => setIsIdealPassesModalOpen(false)}
					settings={idealPassesSettings}
					onSaveSettings={handleSaveIdealPassesSettings}
					passes={passes}
				/>
			)}

			{/* Add Satellite Modal */}
			<AddSatelliteModal
				isOpen={isAddModalOpen}
				onClose={() => setIsAddModalOpen(false)}
				onAddSatellite={handleAddSatellite}
				isAuthorized={isAuthorized}
				onOpenAccessModal={() => setIsAccessModalOpen(true)}
				existingSatellites={satellites}
			/>

			{/* Fleet Access Control Modal */}
			<FleetAccessModal
				isOpen={isAccessModalOpen}
				onClose={() => setIsAccessModalOpen(false)}
				authToken={authToken}
				isAuthorized={isAuthorized}
				onSaveToken={handleSaveToken}
				onClearToken={handleClearToken}
			/>
		</div>
	);
}

export default App;
