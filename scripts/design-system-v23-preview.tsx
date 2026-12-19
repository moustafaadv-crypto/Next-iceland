import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BloomButton, BloomNotice, BloomSwitch } from "../src/design-system/controls";
import "../src/design-system/tokens.css";
const light = new URLSearchParams(location.search).get("theme") === "light";
document.documentElement.classList.toggle("light-mode", light);
function Preview() {
	const [on, setOn] = useState(false);
	return (
		<main
			className="bloom-design-system"
			dir="ltr"
			style={{ padding: 24, minHeight: "100vh", background: "var(--ui-surface)" }}
		>
			<h1 style={{ fontSize: "var(--ui-display)" }}>Bloom shared controls</h1>
			<p>Actual V2.3 components, independent of Settings layout CSS.</p>
			<p>
				<BloomSwitch
					aria-label="Preview switch"
					checked={on}
					onChange={(e) => setOn(e.target.checked)}
				/>
			</p>
			<p>
				<BloomSwitch aria-label="Disabled preview switch" disabled checked readOnly />
			</p>
			<p>
				<BloomButton onClick={() => setOn(!on)}>Secondary</BloomButton>{" "}
				<BloomButton variant="primary">Primary</BloomButton>{" "}
				<BloomButton variant="danger">Danger</BloomButton>{" "}
				<BloomButton disabled>Disabled</BloomButton>
			</p>
			<BloomNotice tone="warning">
				Privacy information uses explicit semantic foregrounds.
			</BloomNotice>
			<BloomNotice tone="danger" role="alert">
				Sample error. <BloomButton>Retry</BloomButton>
			</BloomNotice>
			<p role="status" aria-live="polite">
				Switch {on ? "on" : "off"}
			</p>
		</main>
	);
}
createRoot(document.getElementById("root")!).render(<Preview />);
