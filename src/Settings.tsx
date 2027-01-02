import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { SettingsWindow } from "./settings/SettingsWindow";
import { startGlass } from "./glass";
import "./Settings.css";

startGlass();

createRoot(document.getElementById("root") as HTMLElement).render(
	<StrictMode>
		<SettingsWindow />
	</StrictMode>
);
