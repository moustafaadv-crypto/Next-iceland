// Reuses the M7.0 headless CDP approach and its isolated synthetic profile.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const out = path.resolve("../m75-design-system-review/gallery"),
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
	const open = async (file, theme = "dark", width = 600, height = 580, extra = {}) => {
		await metrics(width, height);
		await call("Page.navigate", {
			url:
				pathToFileURL(path.join(out, file)).href +
				"?" +
				new URLSearchParams({
					theme,
					generation: "7",
					mode: "usage",
					surface: file.includes("settings") ? "settings" : "clipboard",
					...extra
				})
		});
		await sleep(650);
		await call("Page.bringToFront");
	};
	const waitFor = async (expression) => {
		for (let n = 0; n < 120; n++) {
			if (await evaluate(expression)) return true;
			await sleep(100);
		}
		return false;
	};
	const shot = async (name) => {
		const r = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
		fs.writeFileSync(path.join(out, name + ".png"), Buffer.from(r.data, "base64"));
	};
	for (const theme of ["light", "dark"]) {
		for (const surface of ["launcher", "clipboard", "settings"]) {
			await open(
				surface === "settings" ? "after/shells/settings.html" : "after/" + surface + "/index.html",
				theme,
				surface === "settings" ? 740 : surface === "launcher" ? 560 : 660,
				surface === "settings" ? 700 : 580
			);
			check(
				surface + "/" + theme + " mounted",
				await evaluate(
					`!!document.querySelector(${JSON.stringify(surface === "settings" ? ".settings-container" : "." + surface + "-shell")})`
				)
			);
			check(
				surface + "/" + theme + " no document overflow",
				await evaluate("document.documentElement.scrollWidth<=innerWidth")
			);
			if (surface === "settings")
				check(
					"eight Settings categories " + theme,
					await evaluate("document.querySelectorAll('.sidebar-tab').length===8")
				);
			if (surface === "clipboard") {
				check(
					"newest selected " + theme,
					await evaluate(
						"document.querySelector('#clip-6')?.getAttribute('aria-selected')==='true'"
					)
				);
				check(
					"card image loaded " + theme,
					await evaluate("document.querySelector('.clip-thumbnail')?.naturalWidth===320")
				);
				check(
					"management hidden " + theme,
					await evaluate("!document.querySelector('[role=menu]')")
				);
				await click('[aria-label="Clipboard management"]');
				check(
					"anchored management menu " + theme,
					await evaluate(
						"document.querySelector('[role=menu]')?.textContent.includes('Clear history')"
					)
				);
				await key("Escape");
				check(
					"menu dismissal restores focus " + theme,
					await evaluate(
						"!document.querySelector('[role=menu]')&&document.activeElement?.getAttribute('aria-label')==='Clipboard management'"
					)
				);
				await click("#clip-6");
				await evaluate("document.querySelector('.results').scrollTop=0");
			}
			if (surface === "launcher")
				check(
					"search has no underline " + theme,
					await evaluate(
						"getComputedStyle(document.querySelector('.shell-search')).boxShadow==='none'"
					)
				);
			if (surface === "launcher") {
				const fit = await evaluate("Math.min(546,224+46*(window.__launcherFixture?.rows??7))");
				await metrics(560, fit);
				await sleep(100);
			}
			await shot(surface + "-" + theme);
		}
		for (const surface of ["notch", "dock", "overlay"]) {
			const file =
				surface === "notch" ? "after/notch/fixture.html" : "after/shells/" + surface + ".html";
			await open(file, theme, surface === "dock" ? 1000 : 520, surface === "dock" ? 500 : 420, {
				surface,
				state: surface === "dock" ? "menu" : "volume",
				visual: "normal",
				mode: "command-center"
			});
			await waitFor(
				surface === "notch"
					? "!!window.__qa?.ready&&!!document.querySelector('.bloom')"
					: "!!window.__labReady&&!!document.querySelector('#root').textContent"
			);
			check(
				surface + "/" + theme + " production mounted",
				await evaluate(
					surface === "notch"
						? "!!window.__qa?.ready&&!!document.querySelector('.bloom')"
						: "!!window.__labReady&&!!document.querySelector('#root').textContent"
				)
			);
			if (surface === "notch")
				check(
					"Notch geometry " + theme,
					await evaluate(
						"(()=>{let r=document.querySelector('.bloom').getBoundingClientRect();return Math.abs(r.width-375)<1&&Math.abs(r.height-230)<1})()"
					)
				);
			await shot(surface + "-" + theme);
		}
		await open("components/index.html", theme, 1000, 900);
		check(
			"gallery appearance " + theme,
			await evaluate(
				"document.documentElement.classList.contains(" +
					JSON.stringify(theme === "light" ? "light-mode" : "dark-mode") +
					")"
			)
		);
		await evaluate(
			"[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Switch to')).click()"
		);
		await sleep(100);
		check(
			"interactive appearance switch " + theme,
			await evaluate(
				"document.documentElement.classList.contains(" +
					JSON.stringify(theme === "light" ? "dark-mode" : "light-mode") +
					")"
			)
		);
		await evaluate(
			"[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Switch to')).click()"
		);
		await sleep(100);
		check(
			"semantic text contrast " + theme,
			await evaluate(
				`(()=>{const c=document.createElement('canvas'),x=c.getContext('2d');c.width=c.height=1;const e=document.createElement('span');document.body.append(e);const rgb=(role)=>{e.style.color='var(--ui-'+role+')';x.clearRect(0,0,1,1);x.fillStyle=getComputedStyle(e).color;x.fillRect(0,0,1,1);return [...x.getImageData(0,0,1,1).data].slice(0,3);};const lum=a=>a.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);const bg=lum(rgb('surface'));const ok=['text','helper','danger','warning','success'].every(r=>{const f=lum(rgb(r));return (Math.max(f,bg)+.05)/(Math.min(f,bg)+.05)>=4.5});e.remove();return ok})()`
			)
		);
		check(
			"actual component gallery " + theme,
			await evaluate(
				"!!document.querySelector('.bloom-search-field')&&!!document.querySelector('.bloom-clipboard-card')&&!!document.querySelector('.setting-item')"
			)
		);
		await click('[aria-label="Show actions"]');
		check(
			"menu focuses first enabled item " + theme,
			await evaluate("document.activeElement.textContent==='Show notification'")
		);
		await key("ArrowDown");
		check(
			"menu skips disabled action " + theme,
			await evaluate("document.activeElement.textContent==='Destructive action'")
		);
		await key("Escape");
		check(
			"Escape returns to anchor " + theme,
			await evaluate("document.activeElement.getAttribute('aria-label')==='Show actions'")
		);
		await evaluate("document.querySelector('[aria-label=\"Gallery search\"]').focus()");
		await call("Input.insertText", { text: "مراجعة" });
		check(
			"Arabic input preserved " + theme,
			await evaluate("document.querySelector('output').textContent.includes('مراجعة')")
		);
		check(
			"focus ring " + theme,
			await evaluate(
				"getComputedStyle(document.querySelector('.bloom-search-field')).outlineWidth==='2px'"
			)
		);
		await evaluate("scrollTo(0,0)");
		await shot("components-" + theme);
		await metrics(360, 700);
		await sleep(80);
		check(
			"gallery responsive " + theme,
			await evaluate("document.documentElement.scrollWidth<=innerWidth")
		);
	}
	// Responsive Clipboard plus forced colors/reduced motion are fixture-only emulation.
	await open("after/clipboard/index.html", "light", 360, 420);
	check(
		"compact Clipboard no overflow",
		await evaluate(
			"document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.clipboard-shell').scrollHeight<=innerHeight+1"
		)
	);
	await call("Emulation.setEmulatedMedia", {
		features: [
			{ name: "forced-colors", value: "active" },
			{ name: "prefers-reduced-motion", value: "reduce" }
		]
	});
	await sleep(80);
	check(
		"forced-color card boundary",
		await evaluate(
			"getComputedStyle(document.querySelector('.bloom-card')).borderTopStyle!=='none'"
		)
	);
	check(
		"reduced-motion control",
		await evaluate(
			"getComputedStyle(document.querySelector('.bloom-icon-button')).transitionDuration==='0s'"
		)
	);
	check("no runtime exceptions", errors.length === 0);
	check("no external requests", requests.length === 0);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify({ checks, errors, requests, nativeAcceptance: false }, null, 2)
	);
	console.log(checks.length + " M7.5 browser checks PASS; 14 representative screenshots.");
	await call("Browser.close");
} catch (error) {
	console.error(error);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify({ checks, errors, requests, error: String(error) }, null, 2)
	);
	process.exitCode = 1;
	try {
		await call?.("Browser.close");
	} catch {}
} finally {
	ws?.close();
	browser.kill();
}
