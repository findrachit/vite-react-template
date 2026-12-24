import { createContext, useContext } from "react";
import type { AmsatModeSummary } from "../types";

export interface AmsatContextValue {
	entries: AmsatModeSummary[];
	fetchedAt: string | null;
	isLoading: boolean;
	refreshAmsat: () => Promise<void>;
}

export const AmsatContext = createContext<AmsatContextValue>({
	entries: [],
	fetchedAt: null,
	isLoading: false,
	refreshAmsat: async () => {},
});

export function useAmsatStatus(): AmsatContextValue {
	return useContext(AmsatContext);
}
