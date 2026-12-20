// Reuses the M7.0 headless CDP approach and its isolated synthetic profile.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const out = path.resolve("../m74-frost-review/gallery"),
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

	const open = async (version, surface, theme = "dark") => {
		await metrics(
			surface === "launcher" ? 520 : surface === "clipboard" ? 600 : 740,
			surface === "launcher" ? 546 : surface === "clipboard" ? 580 : 700
		);
		await call("Page.navigate", {
			url:
				pathToFileURL(path.join(out, version, surface, "index.html")).href +
				"?" +
				new URLSearchParams({ theme, surface, version, mode: "usage", generation: "7" })
		});
		await sleep(650);
		await call("Page.bringToFront");
		check(
			version + "/" + surface + "/" + theme + " mounted",
			await evaluate(
				surface === "launcher"
					? "!!document.querySelector('.launcher-home')"
					: "!!window.__frostFixture&&!!document.querySelector(" +
							JSON.stringify(surface === "clipboard" ? ".clipboard-shell" : ".settings-container") +
							")"
			)
		);
	};
	for (const version of ["before", "after"])
		for (const theme of ["light", "dark"])
			for (const surface of ["launcher", "clipboard", "settings"]) {
				await open(version, surface, theme);
				if (version === "after" && surface === "clipboard") {
					check(
						"real image thumbnails render " + theme,
						await evaluate(
							"document.querySelectorAll('.clip-thumbnail').length===2&&[...document.querySelectorAll('.clip-thumbnail')].every(i=>i.complete&&i.naturalWidth===320)"
						)
					);
					check(
						"card actions stay contained " + theme,
						await evaluate(
							"[...document.querySelectorAll('.clip-row')].every(e=>{const r=e.getBoundingClientRect(),a=e.querySelector('.row-actions').getBoundingClientRect();return a.bottom<=r.bottom+1&&a.right<=r.right+1})"
						)
					);

					check(
						"fresh open selects newest by recency " + theme,
						await evaluate(
							"document.querySelector('#clip-6').getAttribute('aria-selected')==='true'"
						)
					);
					check(
						"built in Clipboard remains English " + theme,
						await evaluate(
							"!/[\\u0600-\\u06ff]/.test(document.querySelector('.clipboard-shell header').textContent)&&document.documentElement.dir==='ltr'"
						)
					);
				}
				check(
					"no horizontal document overflow " + version + "/" + surface + "/" + theme,
					await evaluate("document.documentElement.scrollWidth<=innerWidth")
				);
				const shot = await call("Page.captureScreenshot", {
					format: "png",
					captureBeyondViewport: false
				});
				fs.writeFileSync(
					path.join(out, version + "-" + surface + "-" + theme + ".png"),
					Buffer.from(shot.data, "base64")
				);
			}
	for (const version of ["before", "after"])
		for (const theme of ["light", "dark"])
			for (const surface of ["notch", "dock", "overlay"]) {
				await metrics(
					surface === "notch" ? 520 : surface === "dock" ? 1000 : 460,
					surface === "notch" ? 330 : surface === "dock" ? 500 : 420
				);
				const file =
					surface === "notch"
						? path.join(out, version, "notch", "fixture.html")
						: path.join(out, version, "shells", surface + ".html");
				await call("Page.navigate", {
					url:
						pathToFileURL(file).href +
						"?" +
						new URLSearchParams({
							theme,
							surface,
							state: surface === "dock" ? "menu" : "volume",
							visual: "normal",
							mode: "command-center"
						})
				});
				await sleep(900);
				check(
					version + "/" + surface + "/" + theme + " production component mounted",
					await evaluate(
						surface === "notch"
							? "!!window.__qa?.ready&&!!document.querySelector('.bloom')"
							: "!!window.__labReady&&!!document.querySelector('#root').textContent"
					)
				);
				if (surface === "notch")
					check(
						"protected Command Center geometry " + version + "/" + theme,
						await evaluate(
							"(()=>{const r=document.querySelector('.bloom').getBoundingClientRect();return Math.abs(r.width-375)<1&&Math.abs(r.height-230)<1})()"
						)
					);
				const shot = await call("Page.captureScreenshot", {
					format: "png",
					captureBeyondViewport: false
				});
				fs.writeFileSync(
					path.join(out, version + "-" + surface + "-" + theme + ".png"),
					Buffer.from(shot.data, "base64")
				);
			}

	await open("after", "clipboard");
	await text("Images", ".clipboard-shell");
	check(
		"Images filter shows only images",
		await evaluate(
			"document.querySelectorAll('[role=option]').length===2&&document.querySelectorAll('.clip-thumbnail').length===2"
		)
	);
	await text("Links", ".clipboard-shell");
	check(
		"Links filter identifies URL data without opening it",
		await evaluate(
			"document.querySelectorAll('[role=option]').length===1&&document.querySelector('[role=option]').textContent.includes('example.invalid')"
		)
	);
	await text("All", ".clipboard-shell");
	await click("#clip-5");
	await key(" ", 0, "Space");
	check(
		"large preview is requested lazily by opaque id",
		await evaluate(
			"window.__frostFixture.calls.some(c=>c.cmd==='clipboard_image'&&c.args.id===5)&&document.querySelector('.clip-large-image')?.naturalWidth===320"
		)
	);
	await key("Escape");
	await click("#clip-5");
	await key("c", 2, "KeyC");
	check(
		"Ctrl+C copies without requesting paste",
		await evaluate(
			"window.__frostFixture.calls.some(c=>c.cmd==='clipboard_action'&&c.args.action.kind==='copy')&&!window.__frostFixture.calls.some(c=>c.cmd==='clipboard_action'&&c.args.action.kind==='paste')"
		)
	);
	await key("Enter");
	check(
		"Enter requests explicit paste after release",
		await evaluate(
			"window.__frostFixture.calls.some(c=>c.cmd==='clipboard_action'&&c.args.action.kind==='paste')"
		)
	);
	await click('[aria-label="Delete item"]');
	check("delete shows floating Undo", await evaluate("!!document.querySelector('.undo-toast')"));
	await text("Undo", ".undo-toast");
	check(
		"Undo restores the item",
		await evaluate("window.__frostFixture.snapshot().items.length===6")
	);
	await open("after", "settings", "light");
	check(
		"Clipboard shortcut defaults off",
		await evaluate(
			"!document.querySelector('[aria-label=\"Enable Clipboard shortcut\"]').checked&&!window.__frostFixture.calls.some(c=>c.cmd==='clipboard_hotkey_configure')"
		)
	);
	await click('[aria-label="Capture copied images"]');
	check(
		"image capture uses separate explicit consent",
		await evaluate(
			"window.__frostFixture.calls.some(c=>c.cmd==='clipboard_images_configure'&&c.args.enabled===true)"
		)
	);
	await click('[aria-label="Enable Clipboard shortcut"]');
	await text("Apply shortcut", ".settings-container");
	check(
		"hotkey enabled only by explicit Apply",
		await evaluate(
			"window.__frostFixture.calls.some(c=>c.cmd==='clipboard_hotkey_configure'&&c.args.config.enabled===true&&c.args.config.shortcut==='Ctrl+Shift+V')"
		)
	);
	check("no runtime errors", errors.length === 0);
	check("no external requests", requests.length === 0);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify(
			{ checks, errors, externalRequests: requests, nativeAcceptance: "Not performed" },
			null,
			2
		)
	);
	const rows = ["launcher", "clipboard", "settings", "notch", "dock", "overlay"]
		.map(
			(surface) =>
				"<h2>" +
				surface +
				"</h2>" +
				["light", "dark"]
					.map(
						(theme) =>
							"<h3>" +
							theme +
							'</h3><div class="pair">' +
							["before", "after"]
								.map(
									(v) =>
										"<figure><figcaption>" +
										v +
										'</figcaption><img src="' +
										v +
										"-" +
										surface +
										"-" +
										theme +
										'.png"></figure>'
								)
								.join("") +
							"</div>"
					)
					.join("")
		)
		.join("");
	fs.writeFileSync(
		path.join(out, "index.html"),
		'<!doctype html><html lang="en"><meta charset="utf-8"><title>Bloom M7.4 production review</title><style>body{font:14px Segoe UI;background:#e5e9ee;color:#182435;margin:24px}.pair{display:flex;gap:16px;align-items:flex-start}figure{margin:0;max-width:48%}img{max-width:100%;border:1px solid #9aa8b5}h2{margin-top:40px}figcaption{text-transform:capitalize;margin:6px 0}</style><h1>M7.4 Frost · Production component review</h1><p>Existing M7.3 baseline versus current production source. Synthetic data only; solid fallback is shown. Native acrylic, focus, hotkey registration and paste acceptance are NOT verified by these screenshots.</p>' +
			rows
	);
	console.log(checks.length + " focused UI checks PASS; 24 before/after screenshots.");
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
