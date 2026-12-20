// Reuses the M7.0 headless CDP approach and its isolated synthetic profile.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const out = path.resolve("../m76-review/previews"),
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

	await call("Page.enable");
	await call("Runtime.enable");
	await call("Network.enable");
	const waitFor = async (e) => {
		for (let n = 0; n < 200; n++) {
			let v = await evaluate(e);
			if (v) return v;
			await sleep(100);
		}
		throw Error("Timed out: " + e);
	};
	// Existing regression fixture, reused with real wall-clock CDP (dump-dom supplied no report).
	const fixtureRoot = process.argv[2];
	for (const [mode, width, height] of [
		["compact", 400, 350],
		["expanded", 600, 580],
		["launcher", 520, 580]
	]) {
		const parent = path.join(fixtureRoot, mode + ".html");
		if (!fs.existsSync(parent)) {
			const child = pathToFileURL(path.join(fixtureRoot, "fixture.html"));
			child.search = "mode=" + mode + "&generation=7";
			fs.writeFileSync(
				parent,
				`<html><body><script>addEventListener('message',e=>{if(e.source!==document.querySelector('iframe').contentWindow)return;window.__result=e.data;});</script><iframe style="width:${width}px;height:${height}px;border:0" src="${child.href}"></iframe></body></html>`
			);
		}
		await call("Page.navigate", { url: pathToFileURL(parent).href });
		const report = await waitFor(
			"window.__result||(()=>{const p=document.querySelector('#qa-result');return p?JSON.parse(p.textContent):null})()"
		);
		fs.writeFileSync(path.join(out, mode + "-regression.json"), JSON.stringify(report, null, 2));
		if (report.result !== "PASS") throw Error(mode + ": " + report.error);
		console.log(mode + ": " + report.checks.length + " assertions PASS");
	}
	for (const theme of ["light", "dark"])
		for (const surface of ["launcher", "clipboard"]) {
			await metrics(surface === "launcher" ? 560 : 660, surface === "launcher" ? 470 : 530);
			await call("Page.navigate", {
				url:
					pathToFileURL(path.join(out, "after", surface, "index.html")).href +
					"?" +
					new URLSearchParams({ theme, generation: "7", mode: "usage", surface })
			});
			await waitFor(
				surface === "launcher"
					? "!!document.querySelector('.launcher-home')"
					: "!!document.querySelector('#clip-6')"
			);
			await sleep(350);
			if (surface === "clipboard") {
				check(
					"latest selected " + theme,
					await evaluate("document.querySelector('#clip-6').getAttribute('aria-selected')==='true'")
				);
				check(
					"selected fully visible " + theme,
					await evaluate(
						"(()=>{const r=document.querySelector('#clip-6').closest('.clip-row').getBoundingClientRect(),v=document.querySelector('.results').getBoundingClientRect();return r.top>=v.top-1&&r.bottom<=v.bottom+1})()"
					)
				);
				check(
					"real thumbnails " + theme,
					await evaluate(
						"[...document.querySelectorAll('.clip-thumbnail')].every(i=>i.complete&&i.naturalWidth===320)"
					)
				);
			} else {
				check(
					"two-line application names " + theme,
					await evaluate(
						"[...document.querySelectorAll('.home-usage-launch .home-app-name')].every(n=>getComputedStyle(n).webkitLineClamp==='2'&&getComputedStyle(n).whiteSpace==='normal')"
					)
				);
				check(
					"full accessible labels/tooltips " + theme,
					await evaluate(
						"[...document.querySelectorAll('.home-usage-launch')].every(n=>n.title&&n.getAttribute('aria-label')?.startsWith('Open '))"
					)
				);
			}
			check(
				"no horizontal overflow " + surface + "/" + theme,
				await evaluate("document.documentElement.scrollWidth<=innerWidth")
			);
			const shot = await call("Page.captureScreenshot", {
				format: "png",
				captureBeyondViewport: false
			});
			fs.writeFileSync(
				path.join(out, surface + "-" + theme + ".png"),
				Buffer.from(shot.data, "base64")
			);
		}
	check("no runtime exceptions", errors.length === 0);
	check("no external requests", requests.length === 0);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify({ checks, errors, requests, nativeAcceptance: false }, null, 2)
	);
	console.log(checks.length + " preview checks PASS; four screenshots.");
	await call("Browser.close");
} catch (error) {
	console.error(error);
	process.exitCode = 1;
	try {
		await call?.("Browser.close");
	} catch {}
} finally {
	ws?.close();
	browser.kill();
}
