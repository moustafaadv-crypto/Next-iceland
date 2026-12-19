import { useEffect, useState, type RefObject } from "react";
import type { SettingsTab } from "./types";
export function SectionJump({
	tab,
	contentRef
}: {
	tab: SettingsTab;
	contentRef: RefObject<HTMLDivElement | null>;
}) {
	const [sections, setSections] = useState<string[]>([]);
	useEffect(() => {
		const headings = [
			...(contentRef.current?.querySelectorAll<HTMLElement>(".setting-group-label") ?? [])
		];
		headings.forEach((h, i) => {
			h.id = `settings-section-${i}`;
			h.tabIndex = -1;
		});
		setSections(headings.map((h) => h.textContent || ""));
	}, [tab, contentRef]);
	if (!["notch", "dock", "overlays"].includes(tab)) return null;
	return (
		<label className="settings-section-jump">
			Jump to section{" "}
			<select
				value=""
				onChange={(e) => {
					const content = contentRef.current,
						target = content?.querySelector<HTMLElement>(`#settings-section-${e.target.value}`);
					if (target && content) {
						// Reveal the existing sizing controls before measuring and focusing this section.
						const disclosure = target.nextElementSibling;
						if (
							disclosure instanceof HTMLDetailsElement &&
							disclosure.classList.contains("settings-size-disclosure")
						)
							disclosure.open = true;
						content.scrollTop +=
							target.getBoundingClientRect().top - content.getBoundingClientRect().top - 12;
						target.focus({ preventScroll: true });
					}
				}}
			>
				<option value="">Choose section…</option>
				{sections.map((name, i) => (
					<option value={i} key={i}>
						{name}
					</option>
				))}
			</select>
		</label>
	);
}
