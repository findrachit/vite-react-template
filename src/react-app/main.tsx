import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { AmsatStatusProvider } from "./context/AmsatContext.tsx";

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<AmsatStatusProvider>
			<App />
		</AmsatStatusProvider>
	</StrictMode>,
);
