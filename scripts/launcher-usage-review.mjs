// Reuses the M7.0 headless CDP approach and its isolated synthetic profile.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const out = path.resolve("../m72-m73-review/preview"),
	profile = path.resolve("logs/m70-browser-profile"),
	sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(profile, { recursive: true });
const started = Date.now();
const browser = spawn(
	path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe"),
	[
		"--headless",
		"--disable-gpu",
		"--disable-extensions",
		"--disable-background-networking",
		"--disable-sync",
		"--no-first-run",
		"--allow-file-access-from-files",
		"--remote-debugging-port=0",
		"--user-data-dir=" + profile,
		"about:blank"
	],
	{ windowsHide: true, stdio: "ignore" }
);
let ws,
	serial = 0,
	call;
const pending = new Map(),
	checks = [],
	errors = [],
	requests = [];
const check = (name, pass) => {
	checks.push({ name, pass: !!pass });
	if (!pass) throw Error(name);
};
try {
	let port;
	for (let n = 0; n < 100; n++) {
		const f = path.join(profile, "DevToolsActivePort");
		if (fs.existsSync(f) && fs.statSync(f).mtimeMs >= started - 1000) {
			port = fs.readFileSync(f, "utf8").split(/\r?\n/)[0];
			break;
		}
		await sleep(100);
	}
	if (!port) throw Error("Isolated browser startup failed");
	const pages = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
	ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
	await new Promise((r, j) => {
		ws.addEventListener("open", r, { once: true });
		ws.addEventListener("error", j, { once: true });
	});
	ws.addEventListener("message", (e) => {
		const d = JSON.parse(e.data);
		if (d.id) {
			const p = pending.get(d.id);
			pending.delete(d.id);
			d.error ? p?.reject(Error(JSON.stringify(d.error))) : p?.resolve(d.result);
		} else if (d.method === "Runtime.exceptionThrown")
			errors.push(
				d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text
			);
		else if (d.method === "Network.requestWillBeSent" && /^https?:/.test(d.params.request.url))
			requests.push(d.params.request.url);
	});
	call = (method, params = {}) =>
		new Promise((resolve, reject) => {
			const id = ++serial;
			pending.set(id, { resolve, reject });
			ws.send(JSON.stringify({ id, method, params }));
		});
	const evaluate = async (expression) => {
		const r = await call("Runtime.evaluate", {
			expression,
			returnByValue: true,
			awaitPromise: true
		});
		if (r.exceptionDetails)
			throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
		return r.result?.value;
	};
	const click = async (selector) => {
		const r = await evaluate(
			"(()=>{const b=document.querySelector(" +
				JSON.stringify(selector) +
				");if(!b)throw Error('Missing control');b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()"
		);
		await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...r });
		await call("Input.dispatchMouseEvent", {
			type: "mousePressed",
			button: "left",
			clickCount: 1,
			...r
		});
		await call("Input.dispatchMouseEvent", {
			type: "mouseReleased",
			button: "left",
			clickCount: 1,
			...r
		});
		await sleep(90);
	};
	const text = async (label, scope = ".launcher-shell") => {
		await evaluate(
			`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(scope + " button")})].find(b=>b.textContent.trim()===${JSON.stringify(label)});if(!b)throw Error('Missing button '+${JSON.stringify(label)});b.click();})()`
		);
		await sleep(90);
	};
	const type = async (value) => {
		await evaluate(
			`(()=>{const e=document.querySelector('[aria-label="Search applications"]');e.focus();e.select();})()`
		);
		await call("Input.insertText", { text: value });
		await sleep(90);
	};
	const key = async (key, modifiers = 0, code = key) => {
		const vk =
			{
				Enter: 13,
				Escape: 27,
				ArrowDown: 40,
				ArrowUp: 38,
				ArrowLeft: 37,
				ArrowRight: 39,
				F10: 121,
				Tab: 9
			}[key] || key.toUpperCase().charCodeAt(0);
		await call("Input.dispatchKeyEvent", {
			type: key === "Enter" ? "keyDown" : "rawKeyDown",
			key,
			code,
			modifiers,
			windowsVirtualKeyCode: vk,
			...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {})
		});
		await call("Input.dispatchKeyEvent", {
			type: "keyUp",
			key,
			code,
			modifiers,
			windowsVirtualKeyCode: vk
		});
		await sleep(90);
	};
	const metrics = (width, height) =>
		call("Emulation.setDeviceMetricsOverride", {
			width,
			height,
			deviceScaleFactor: 1,
			mobile: false
		});
	const nav = async (mode = "usage", theme = "dark", width = 520) => {
		await metrics(width, 500);
		await call("Page.navigate", {
			url:
				pathToFileURL(path.join(out, "launcher/index.html")).href +
				"?" +
				new URLSearchParams({ mode, theme })
		});
		await sleep(550);
		await call("Page.bringToFront");
		await sleep(80);
		check(
			mode + "/" + theme + ": actual production shell mounted",
			await evaluate("!!document.querySelector('.launcher-shell')&&!!window.__launcherFixture")
		);
		for (let n = 0; n < 2; n++) {
			const rows = await evaluate("window.__launcherFixture.rows");
			await metrics(width, rows ? Math.min(546, 224 + 46 * rows) : 252);
			await sleep(110);
		}
	};
	await call("Page.enable");
	await call("Runtime.enable");
	await call("Network.enable");

	await nav();
	check(
		"all three populated sections are real production grids",
		await evaluate(
			"document.querySelectorAll('[aria-label=Suggestions] [data-home-open]').length===5&&document.querySelectorAll('[aria-label=Recent] [data-home-open]').length===5&&document.querySelectorAll('[data-pin-key]').length===3"
		)
	);
	check(
		"no duplicate visible application identities",
		await evaluate(
			"(()=>{const ids=[...document.querySelectorAll('[data-home-open]')].map(e=>e.dataset.catalogId).filter(Boolean);return ids.length===new Set(ids).size})()"
		)
	);
	check(
		"suggestions explain frequency and recency",
		await evaluate(
			"document.querySelector('[aria-label=Suggestions] [data-home-open]').title.includes('successful Bloom launches')"
		)
	);
	await key("ArrowDown");
	check(
		"search enters Home navigation",
		await evaluate("document.activeElement.getAttribute('aria-label')==='Open Figma'")
	);
	await key("ArrowRight");
	check(
		"Right moves to adjacent application",
		await evaluate("document.activeElement.getAttribute('aria-label')==='Open Visual Studio Code'")
	);
	await key("ArrowDown");
	check(
		"Down crosses to suggestions in the same column",
		await evaluate("document.activeElement.getAttribute('aria-label')==='Open Notepad'")
	);
	await key("ArrowUp");
	check(
		"Up returns to pins",
		await evaluate("document.activeElement.getAttribute('aria-label')==='Open Visual Studio Code'")
	);
	await key("ArrowLeft");
	check(
		"Left returns to previous application",
		await evaluate("document.activeElement.getAttribute('aria-label')==='Open Figma'")
	);
	await click('[aria-label="Actions for Microsoft Edge"]');
	await text("Pin to Launcher", "[role=menu]");
	check(
		"pinning a suggestion uses a live catalog id",
		await evaluate(
			"window.__launcherFixture.calls.some(c=>c.cmd==='launcher_pins_mutate'&&c.args.request.action.op==='pin'&&c.args.request.action.id==='app-0000000000000004')"
		)
	);
	check(
		"pin changes immediately deduplicate usage sections",
		await evaluate(
			"(()=>{const ids=[...document.querySelectorAll('[data-home-open]')].map(e=>e.dataset.catalogId).filter(Boolean);return ids.length===new Set(ids).size})()"
		)
	);
	await nav();
	await click('[aria-label="Open Microsoft Edge"]');
	check(
		"usage entry launches through the existing durable identity gate",
		await evaluate(
			"window.__launcherFixture.calls.some(c=>c.cmd==='launcher_launch_selected'&&/^use-[0-9a-f]{32}$/.test(c.args.request.id)&&c.args.request.generation===7)"
		)
	);
	check(
		"frontend cannot submit usage records",
		await evaluate("!window.__launcherFixture.calls.some(c=>/launcher_usage_record/.test(c.cmd))")
	);
	await nav();
	await type("فيجما");
	check(
		"Arabic search replaces all Home sections",
		await evaluate(
			"!document.querySelector('.launcher-home')&&document.querySelectorAll('[data-result-open]').length===1"
		)
	);
	await key("2", 2, "Digit2");
	check(
		"Ctrl+2 remains the protected Clipboard destination",
		await evaluate(
			"window.__launcherFixture.calls.some(c=>c.cmd==='launcher_open_clipboard')&&!window.__launcherFixture.calls.some(c=>c.cmd==='clipboard_snapshot')"
		)
	);
	await nav("home");
	check(
		"recording defaults off and no empty usage sections are displayed",
		await evaluate(
			"!document.querySelector('[aria-label=Suggestions]')&&!document.querySelector('[aria-label=Recent]')"
		)
	);
	const settings = async (theme = "light", mode = "usage") => {
		await metrics(760, 760);
		await call("Page.navigate", {
			url:
				pathToFileURL(path.join(out, "settings/index.html")).href +
				"?" +
				new URLSearchParams({ theme, mode })
		});
		await sleep(550);
		await call("Page.bringToFront");
		check(
			"Settings " + theme + "/" + mode + " mounted",
			await evaluate("!!document.querySelector('.usage-settings')&&!!window.__usageSettingsFixture")
		);
	};
	await settings("light", "first-use");
	check(
		"local recording is explicitly opt in",
		await evaluate(
			"!document.querySelector('[aria-label=\"Record local usage\"]').checked&&document.querySelector('[aria-label=\"Show suggestions\"]').disabled&&!window.__usageSettingsFixture.calls.some(c=>c.cmd==='launcher_usage_configure')"
		)
	);
	await click('[aria-label="Record local usage"]');
	check(
		"opt in is a confirmed Settings mutation",
		await evaluate(
			"window.__usageSettingsFixture.usage.recording&&document.querySelector('[aria-label=\"Record local usage\"]').checked"
		)
	);
	await click('[aria-label="Show suggestions"]');
	check(
		"suggestions can be disabled independently",
		await evaluate(
			"window.__usageSettingsFixture.usage.recording&&!window.__usageSettingsFixture.usage.suggestions"
		)
	);
	await settings();
	await click(".usage-exclusions summary");
	await evaluate(
		"(()=>{const e=document.querySelector('[aria-label=\"Application to exclude\"]');Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(e,'app-0000000000000004');e.dispatchEvent(new Event('change',{bubbles:true}));})()"
	);
	await sleep(100);
	await text("Exclude", ".usage-settings");
	check(
		"excluding removes saved usage and displays a manageable entry",
		await evaluate(
			"window.__usageSettingsFixture.usage.records.length===9&&document.querySelector('.usage-exclusions ul').textContent.includes('Microsoft Edge')"
		)
	);
	await click('[aria-label="Remove exclusion for Microsoft Edge"]');
	check(
		"removing exclusion does not resurrect deleted usage",
		await evaluate(
			"window.__usageSettingsFixture.usage.records.length===9&&window.__usageSettingsFixture.usage.excluded.length===0"
		)
	);
	await text("Clear history", ".usage-settings");
	check(
		"clear requires confirmation",
		await evaluate(
			"window.__usageSettingsFixture.usage.records.length===9&&!!document.querySelector('[aria-label=\"Clear usage confirmation\"]')"
		)
	);
	await text("Clear local history", ".usage-settings");
	check(
		"clear preserves consent and never mutates pins or shortcut preferences",
		await evaluate(
			"window.__usageSettingsFixture.usage.records.length===0&&window.__usageSettingsFixture.usage.recording&&!window.__usageSettingsFixture.calls.some(c=>/launcher_pins_mutate|save_setting|hotkey_configure/.test(c.cmd))"
		)
	);
	for (const theme of ["light", "dark"]) {
		await nav("usage", theme);
		check(
			theme + " native height budget is preserved",
			await evaluate(
				"window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_shell_rows').every(c=>c.args.rows>=0&&c.args.rows<=7)"
			)
		);
		const shot = await call("Page.captureScreenshot", {
			format: "png",
			captureBeyondViewport: false
		});
		fs.writeFileSync(path.join(out, "home-" + theme + ".png"), Buffer.from(shot.data, "base64"));
		await settings(theme);
		check(
			theme + " Settings rows use the actual base layout",
			await evaluate(
				"[...document.querySelectorAll('.usage-settings .setting-item')].every(e=>getComputedStyle(e).display==='flex')&&getComputedStyle(document.querySelector('.setting-info')).flexDirection==='column'"
			)
		);
		check(
			theme + " Settings fit without horizontal overflow",
			await evaluate(
				"document.querySelector('.settings-container').scrollWidth<=innerWidth&&document.documentElement.scrollWidth<=innerWidth"
			)
		);
		check(
			theme + " Settings labels use the readable semantic foreground",
			await evaluate(
				"[...document.querySelectorAll('.usage-settings .setting-label')].every(e=>getComputedStyle(e).color===getComputedStyle(document.querySelector('.usage-settings')).color)"
			)
		);
		const image = await call("Page.captureScreenshot", {
			format: "png",
			captureBeyondViewport: false
		});
		fs.writeFileSync(
			path.join(out, "settings-" + theme + ".png"),
			Buffer.from(image.data, "base64")
		);
		console.log(theme + " previews PASS");
	}
	check("no runtime errors", errors.length === 0);
	check("no external requests", requests.length === 0);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify(
			{
				checks,
				errors,
				externalRequests: requests,
				previewCount: 4,
				nativeAcceptance: "Not performed"
			},
			null,
			2
		)
	);
	console.log(checks.length + " focused production UI checks PASS");
	await call("Browser.close");
} catch (error) {
	console.error(error);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify({ checks, errors, error: String(error) }, null, 2)
	);
	process.exitCode = 1;
	try {
		await call?.("Browser.close");
	} catch {}
} finally {
	ws?.close();
	browser.kill();
}
