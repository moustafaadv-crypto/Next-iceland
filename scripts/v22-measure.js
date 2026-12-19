// Browser-only synthetic fixture measurement. Composite actual CSS alpha through ancestors.
setTimeout(() => {
	const rgba = (s) => {
		const n = s.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0];
		return [...n.slice(0, 3).map((v) => (s.startsWith("color(") ? v * 255 : v)), n[3] ?? 1];
	};
	const over = (f, b) => [...f.slice(0, 3).map((v, i) => v * f[3] + b[i] * (1 - f[3])), 1];
	const bg = (el) => {
		const chain = [];
		for (let p = el; p; p = p.parentElement) chain.unshift(p);
		return chain.reduce(
			(b, p) => over(rgba(getComputedStyle(p).backgroundColor), b),
			[255, 255, 255, 1]
		);
	};
	const lum = (c) =>
		c
			.slice(0, 3)
			.map((v) => v / 255)
			.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
			.reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
	const samples = [
		...document.querySelectorAll(
			'.settings-page-heading p,.setting-desc,.sidebar-tab-icon svg,#clipboard-warning,[aria-label="Clipboard privacy"] p,.hotkey-editor p,.hotkey-editor [role="status"] bdi'
		)
	]
		.filter((el) => el.getClientRects().length)
		.map((el) => {
			const s = getComputedStyle(el),
				b = bg(el),
				f = over(rgba(s.color), b);
			const a = lum(f),
				c = lum(b);
			return {
				text: el.textContent.trim().slice(0, 90),
				selector: el.id || String(el.getAttribute("class")) || el.tagName,
				foreground: s.color,
				background: b.slice(0, 3),
				ratio: +((Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05)).toFixed(2),
				opacity: s.opacity
			};
		});
	const p = document.createElement("pre");
	p.id = "contrast-report";
	p.hidden = true;
	p.textContent = JSON.stringify({
		samples,
		body: getComputedStyle(document.body).color,
		container: getComputedStyle(document.querySelector(".settings-container")).color,
		theme: document.documentElement.className
	});
	document.body.append(p);
}, 3500);
