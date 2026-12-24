import React, { useState, useEffect, useCallback } from "react";
import type { AmsatModeSummary, AmsatStatusResponse } from "../types";
import { AmsatContext } from "./amsatContextValue";

const CLIENT_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

export const AmsatStatusProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const [entries, setEntries] = useState<AmsatModeSummary[]>([]);
	const [fetchedAt, setFetchedAt] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState<boolean>(false);

	const fetchAmsatStatus = useCallback(async (forceRefresh = false) => {
		setIsLoading(true);
		try {
			const url = forceRefresh ? "/api/amsat/status?refresh=1" : "/api/amsat/status";
			const res = await fetch(url);
			if (!res.ok) return;
			const data = (await res.json()) as AmsatStatusResponse;
			if (data && Array.isArray(data.entries)) {
				setEntries(data.entries);
				setFetchedAt(data.fetchedAt || new Date().toISOString());
			}
		} catch (err) {
			console.warn("Unable to load AMSAT status reports:", err);
		} finally {
			setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		let isMounted = true;

		async function initialLoad() {
			if (!isMounted) return;
			await fetchAmsatStatus(false);
		}

		initialLoad();
		const interval = setInterval(() => {
			fetchAmsatStatus(false);
		}, CLIENT_REFRESH_INTERVAL_MS);

		return () => {
			isMounted = false;
			clearInterval(interval);
		};
	}, [fetchAmsatStatus]);

	const refreshAmsat = useCallback(async () => {
		await fetchAmsatStatus(true);
	}, [fetchAmsatStatus]);

	return (
		<AmsatContext.Provider value={{ entries, fetchedAt, isLoading, refreshAmsat }}>
			{children}
		</AmsatContext.Provider>
	);
};
