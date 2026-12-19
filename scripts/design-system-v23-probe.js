// Fixture-only observer: no app IPC, host clipboard, settings, storage or network.
const fixture = document.querySelector("iframe"),
	q = new URLSearchParams(location.search),
	trace = [];
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => [fixture.contentWindow, fixture.contentDocument];
function brief() {
	const [w, d] = frame(),
		s = d.querySelector(".settings-container"),
		help =
			d.querySelector("#launcher-hotkey-help") ||
			d.querySelector("#clipboard-warning .bloom-notice") ||
			d.querySelector("#clipboard-warning");
	const actual = help ? w.getComputedStyle(help).color : null;
	const expected = s ? w.getComputedStyle(s).getPropertyValue("--ui-text").trim() : null;
	const normalizer = d.createElement("span");
	if (expected) normalizer.style.color = expected;
	return {
		time: performance.now(),
		ready: d.documentElement.dataset.settingsReady,
		theme: d.documentElement.className,
		material: s?.getAttribute("data-review-material"),
		color: actual,
		expectedText: normalizer.style.color || null,
		semanticForegroundMatches: actual && expected ? actual === normalizer.style.color : null
	};
}
if (q.get("stage") !== "v21")
	for (const t of [0, 50, 150, 350, 700, 1100]) setTimeout(() => trace.push(brief()), t);
async function inspect() {
	const [w, d] = frame();
	for (let i = 0; i < 100 && !d.querySelector(".bloom-design-system,.settings-container"); i++)
		await tick(50);
	if (q.get("cycle") === "true")
		for (const [mode, brightness] of [
			["dark", 0.15],
			["light", 0.15],
			["custom", 0.55],
			["custom", 0.56],
			["adaptive", 0.15],
			["adaptive", 0.95],
			["dark", 0.15],
			["light", 0.15]
		]) {
			if (typeof w.__reviewApplyTheme !== "function")
				throw Error("Real theme resolver unavailable");
			await w.__reviewApplyTheme(mode, "#ffff00", 0.8, 0.5, brightness);
			await tick(180);
			trace.push(brief());
		}
	const color = (s) => {
		const c = d.createElement("canvas");
		c.width = c.height = 1;
		const ctx = c.getContext("2d");
		ctx.fillStyle = s;
		ctx.fillRect(0, 0, 1, 1);
		const p = [...ctx.getImageData(0, 0, 1, 1).data];
		return [...p.slice(0, 3), p[3] / 255];
	};
	const over = (a, b) => [...a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3])), 1];
	const bg = (el) => {
		const a = [];
		for (let p = el; p; p = p.parentElement) a.unshift(p);
		return a.reduce(
			(b, p) => over(color(w.getComputedStyle(p).backgroundColor), b),
			color(getComputedStyle(document.body).backgroundColor)
		);
	};
	const lum = (c) =>
		c
			.slice(0, 3)
			.map((v) => v / 255)
			.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
			.reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
	const contrast = (a, b) =>
		+((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)).toFixed(2);
	const selectors =
		'.settings-page-heading h1,.settings-page-heading p,.setting-label,.setting-desc,.bloom-notice,#clipboard-warning,.hotkey-editor>label,#launcher-hotkey-help,.hotkey-editor [role="status"],.hotkey-editor [role="status"] p,.hotkey-editor [role="status"] bdi,[aria-label="Clipboard privacy"] p,.sidebar-tab-icon svg,.setting-icon-bg svg,.bloom-button';
	const visible = (el) =>
		el.getClientRects().length &&
		!el.closest(":disabled") &&
		w.getComputedStyle(el).visibility !== "hidden";
	const sample = () =>
		[...d.querySelectorAll(selectors)].filter(visible).map((el) => {
			const s = w.getComputedStyle(el),
				b = bg(el),
				icon = el.tagName.toLowerCase() === "svg",
				large =
					parseFloat(s.fontSize) >= 24 ||
					(parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
			return {
				selector: el.id || el.className?.baseVal || String(el.className) || el.tagName,
				text: el.textContent.trim().slice(0, 100),
				foreground: s.color,
				background: b.slice(0, 3),
				opacity: s.opacity,
				ratio: contrast(over(color(s.color), b), b),
				target: icon || large ? 3 : 4.5
			};
		});
	const firstSamples = sample();
	let previous = "",
		stable = 0,
		samples = [];
	for (let i = 0; i < 20 && stable < 3; i++) {
		samples = sample();
		const signature = JSON.stringify(samples);
		stable = signature === previous ? stable + 1 : 0;
		previous = signature;
		await tick(100);
	}
	const boundaries = [
		...d.querySelectorAll(
			".bloom-button,.settings-select,.settings-section-jump select,.hotkey-editor input,.bloom-switch .slider,.toggle-switch .slider"
		)
	]
		.filter(visible)
		.filter((el) => !el.closest("label")?.querySelector("input:disabled"))
		.map((el) => {
			const s = w.getComputedStyle(el),
				outside = bg(el.parentElement),
				border = over(color(s.borderTopColor), outside),
				borderRatio = contrast(border, outside),
				fillRatio = contrast(bg(el), outside);
			return {
				selector: el.className,
				border: s.borderTopColor,
				outside: outside.slice(0, 3),
				borderRatio,
				fillRatio,
				ratio: Math.max(borderRatio, fillRatio),
				target: 3
			};
		});
	const sourceNode = d.querySelector("#source-report"),
		source = sourceNode ? JSON.parse(sourceNode.textContent) : null;
	const focus = d.querySelector("input:focus-visible"),
		focusTrack = focus?.nextElementSibling;
	const independent = !!d.querySelector(".bloom-switch") && !d.querySelector(".settings-container");
	let primitiveToggleWorks = null;
	if (independent) {
		const input = d.querySelector("input:not(:disabled)"),
			before = input.checked;
		input.click();
		await tick(60);
		primitiveToggleWorks = input.checked !== before;
	}
	const report = {
		samples,
		firstSamples,
		boundaries,
		stable: stable >= 3,
		trace,
		source,
		theme: d.documentElement.className,
		material:
			d.querySelector(".settings-container")?.getAttribute("data-review-material") || "solid",
		forcedColors: w.matchMedia("(forced-colors: active)").matches,
		reducedMotion: w.matchMedia("(prefers-reduced-motion: reduce)").matches,
		focusedSwitch: !!focusTrack,
		focusOutline: focusTrack ? w.getComputedStyle(focusTrack).outlineWidth : null,
		switchGeometry: [...d.querySelectorAll(".bloom-switch")].map((el) => ({
			width: el.getBoundingClientRect().width,
			height: el.getBoundingClientRect().height
		})),
		primitiveIndependent: independent,
		primitiveToggleWorks,
		buttonTransition: d.querySelector(".bloom-button")
			? w.getComputedStyle(d.querySelector(".bloom-button")).transitionDuration
			: null
	};
	const pre = document.createElement("pre");
	pre.id = "v23-report";
	pre.hidden = true;
	pre.textContent = JSON.stringify(report);
	document.body.append(pre);
}
setTimeout(
	() =>
		inspect().catch((e) => {
			const p = document.createElement("pre");
			p.id = "v23-report";
			p.textContent = JSON.stringify({ error: String(e), trace });
			document.body.append(p);
		}),
	1800
);
