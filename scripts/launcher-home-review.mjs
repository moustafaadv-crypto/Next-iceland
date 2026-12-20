// Reuses the M7.0 headless CDP approach and its isolated synthetic profile.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const out = path.resolve("../m71-launcher-review/preview"),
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
	const nav = async (mode = "home", theme = "dark", width = 520) => {
		await metrics(width, 500);
		await call("Page.navigate", {
			url:
				pathToFileURL(path.join(out, "index.html")).href +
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
		"empty query shows only actual pins and one Add action",
		await evaluate(
			"document.querySelectorAll('[data-pin-key]').length===6&&!document.querySelector('.catalog-results')&&[...document.querySelectorAll('button')].filter(b=>b.textContent.trim()==='Add applications').length===1"
		)
	);
	check(
		"actual saved shortcut is displayed without overwriting it",
		await evaluate(
			"document.querySelector('.configured-shortcut').textContent==='Ctrl+Shift+K'&&window.__launcherFixture.savedShortcut==='Ctrl+Shift+K'&&!window.__launcherFixture.calls.some(c=>/save_setting|hotkey_configure/.test(c.cmd))"
		)
	);
	await text("Add applications");
	await click('[aria-label="Pin Calculator"]');
	await text("Global Pins");
	check(
		"Add pins a real catalog entry without duplicates",
		await evaluate(
			"document.querySelectorAll('[data-pin-key]').length===7&&new Set(window.__launcherFixture.entries.map(p=>p.catalog_id)).size===7"
		)
	);
	await click('[aria-label="Actions for Figma"]');
	check(
		"context menu is anchored and undimmed",
		await evaluate(
			"(()=>{const r=document.querySelector('[role=menu]').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&!document.querySelector('[aria-modal=true],.backdrop')})()"
		)
	);
	await key("ArrowDown");
	await key("ArrowDown");
	check(
		"menu skips disabled reorder direction",
		await evaluate("document.activeElement.textContent==='Move later'")
	);
	await key("Enter");
	check(
		"keyboard reordering persists through Rust-boundary reply",
		await evaluate(
			"window.__launcherFixture.entries[0].name==='Visual Studio Code'&&document.querySelector('[data-pin-key]').dataset.pinKey===window.__launcherFixture.entries[0].id"
		)
	);
	await evaluate(
		"(()=>{const nodes=[...document.querySelectorAll('[data-pin-key]')],d=new DataTransfer();nodes[0].dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:d}));nodes[1].dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:d}));nodes[1].dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:d}));})()"
	);
	await sleep(100);
	check(
		"drag reorder uses the same validated ordered mutation",
		await evaluate(
			"window.__launcherFixture.entries[0].name==='Figma'&&window.__launcherFixture.calls.some(c=>c.cmd==='launcher_pins_mutate'&&c.args.request.action.op==='reorder')"
		)
	);
	await click('[aria-label="Actions for Calculator"]');
	await text("Unpin from Launcher", "[role=menu]");
	check(
		"unpin retains every other ordered pin",
		await evaluate(
			"window.__launcherFixture.entries.length===6&&!window.__launcherFixture.entries.some(p=>p.name==='Calculator')"
		)
	);
	await type("فيجما");
	check(
		"Arabic search immediately replaces home",
		await evaluate(
			"!document.querySelector('.launcher-home')&&document.querySelectorAll('[data-result-open]').length===1&&document.querySelector('.catalog-name').textContent==='Figma'"
		)
	);
	check(
		"IME commit does not launch or dismiss",
		await evaluate(
			"(()=>{const e=document.querySelector('input'),count=window.__launcherFixture.calls.length;const k=new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true});e.dispatchEvent(k);return !k.defaultPrevented&&!window.__launcherFixture.calls.slice(count).some(c=>c.cmd==='launcher_launch_selected'||c.cmd==='launcher_shell_dismiss')})()"
		)
	);
	await type("figma");
	await key("Enter");
	check(
		"search launch retains M4 generation/request protocol",
		await evaluate(
			"window.__launcherFixture.calls.some(c=>c.cmd==='launcher_launch_selected'&&c.args.request.generation===7&&c.args.request.id==='app-0000000000000001')"
		)
	);
	await nav();
	await click('[aria-label="Open Figma"]');
	check(
		"home launch uses durable pin key, never cached runtime selection",
		await evaluate(
			"window.__launcherFixture.calls.some(c=>c.cmd==='launcher_launch_selected'&&/^pin-[0-9a-f]{32}$/.test(c.args.request.id))"
		)
	);
	await nav("missing", "light");
	const launches = await evaluate(
		"window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_launch_selected').length"
	);
	await click('[aria-label="Unavailable: Previously installed app"]');
	check(
		"unavailable pin cannot fall back to another application",
		await evaluate(
			`window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_launch_selected').length===${launches}`
		)
	);
	await click('[aria-label="Actions for Previously installed app"]');
	check(
		"missing application can still be unpinned",
		await evaluate("document.activeElement.textContent==='Unpin from Launcher'")
	);
	await key("Enter");
	check(
		"missing pin is removed explicitly",
		await evaluate("!window.__launcherFixture.entries.some(p=>p.catalog_id===null)")
	);
	await nav();
	await evaluate("window.__launcherFixture.failWrite=true");
	await click('[aria-label="Actions for Figma"]');
	await text("Unpin from Launcher", "[role=menu]");
	check(
		"save failure preserves confirmed pins and exposes recovery",
		await evaluate(
			"window.__launcherFixture.entries.length===6&&document.querySelector('[role=alert]').textContent.includes('Existing pins were preserved')"
		)
	);
	await evaluate("window.__launcherFixture.failWrite=false");
	await text("Reload pins");
	check(
		"explicit reload recovers without a hidden write retry",
		await evaluate(
			"!document.querySelector('.pins-error')&&window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_pins_mutate').length===1"
		)
	);
	await nav("many");
	check(
		"additional rows collapse behind Show all",
		await evaluate(
			"document.querySelectorAll('[data-pin-key]').length===10&&document.querySelector('.home-show-all').textContent.includes('Show all (15)')"
		)
	);
	await click(".home-show-all");
	check(
		"Show all retains safe native sizing budget",
		await evaluate(
			"document.querySelectorAll('[data-pin-key]').length===15&&window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_shell_rows').every(c=>c.args.rows>=0&&c.args.rows<=7)"
		)
	);
	await nav("first-use", "light");
	check(
		"first use has a useful real Add action and no fake content",
		await evaluate(
			"document.querySelector('.home-first-use')&&!document.querySelector('[data-pin-key]')&&!document.body.textContent.match(/Workspaces|Suggestions|Recent/)"
		)
	);
	await key("2", 2, "Digit2");
	check(
		"Ctrl+2 uses the existing Clipboard destination",
		await evaluate(
			"window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_open_clipboard').length===1&&!window.__launcherFixture.calls.some(c=>c.cmd==='clipboard_snapshot'||c.cmd==='clipboard_action')"
		)
	);
	await nav("home", "dark", 360);
	check(
		"responsive production panel does not overflow monitor width",
		await evaluate(
			"document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.home-pin-grid').getBoundingClientRect().right<=innerWidth"
		)
	);
	await click('[aria-label="Actions for Figma"]');
	await key("Escape");
	check(
		"Escape closes menu before native dismissal",
		await evaluate("!document.querySelector('[role=menu]')&&!window.__launcherFixture.closed")
	);
	await key("Escape");
	check(
		"ordinary Escape retains original native dismissal",
		await evaluate("window.__launcherFixture.closed")
	);
	await nav();
	await type("figma");
	await key("Escape");
	check(
		"search Escape preserves the original one-press native dismissal",
		await evaluate("window.__launcherFixture.closed")
	);
	for (const p of [
		{ name: "home-dark", mode: "home", theme: "dark" },
		{ name: "home-light", mode: "home", theme: "light" },
		{ name: "first-use-light", mode: "first-use", theme: "light" },
		{ name: "search-dark", mode: "home", theme: "dark", query: "فيجما" }
	]) {
		await nav(p.mode, p.theme);
		if (p.query) {
			await type(p.query);
			const rows = await evaluate("window.__launcherFixture.rows");
			await metrics(520, rows ? Math.min(546, 224 + 46 * rows) : 252);
			await sleep(120);
		}
		check(
			p.name + ": bounded icon requests",
			await evaluate(
				"window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_catalog_icons').every(c=>c.args.ids.length<=7)"
			)
		);
		const image = await call("Page.captureScreenshot", {
			format: "png",
			captureBeyondViewport: false
		});
		fs.writeFileSync(path.join(out, p.name + ".png"), Buffer.from(image.data, "base64"));
		console.log(p.name, "PASS");
	}
	check("no browser runtime errors", errors.length === 0);
	check("no external network traffic", requests.length === 0);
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
	console.log(checks.length + " production component checks PASS");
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
