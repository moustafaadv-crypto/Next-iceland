// Isolated browser verification only. Never starts Bloom or accesses host data.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const out = path.resolve(process.env.BLOOM_COMMAND_REVIEW_OUT || "../m78-review/preview");
const profile = fs.mkdtempSync(path.join(path.dirname(out), "browser-profile-"));
const browserPath =
	process.env.BLOOM_BROWSER_PATH ||
	path.join(process.env["ProgramFiles(x86)"], "Microsoft/Edge/Application/msedge.exe");
const browser = spawn(
	browserPath,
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [],
	errors = [],
	requests = [],
	pending = new Map();
let ws,
	serial = 0,
	call;
const check = (name, passed) => {
	checks.push({ name, pass: !!passed });
	if (!passed) throw Error(name);
};
try {
	let port;
	for (let n = 0; n < 100; n++) {
		const f = path.join(profile, "DevToolsActivePort");
		if (fs.existsSync(f)) {
			port = fs.readFileSync(f, "utf8").split(/\r?\n/)[0];
			break;
		}
		await sleep(100);
	}
	if (!port) throw Error("Isolated browser did not start");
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
	const wait = async (expression) => {
		for (let n = 0; n < 100; n++) {
			if (await evaluate(expression)) return;
			await sleep(50);
		}
		throw Error("Timed out: " + expression);
	};
	const tab = async (view) => {
		await evaluate(
			`document.querySelector('[aria-label="Command views"] button:nth-child(${view === "apps" ? 1 : 2})').click()`
		);
		await wait(`document.querySelector('[data-command-view="${view}"]')?.hidden===false`);
	};
	const type = async (value) => {
		await evaluate(
			`document.querySelector('.command-search input').focus();document.querySelector('.command-search input').select()`
		);
		await call("Input.insertText", { text: value });
		await sleep(100);
	};
	const key = async (key, modifiers = 0) => {
		const vk = { ArrowLeft: 37, ArrowRight: 39, ArrowDown: 40, Escape: 27, 1: 49, 2: 50 }[key] || 0;
		await call("Input.dispatchKeyEvent", {
			type: "rawKeyDown",
			key,
			modifiers,
			windowsVirtualKeyCode: vk
		});
		await call("Input.dispatchKeyEvent", {
			type: "keyUp",
			key,
			modifiers,
			windowsVirtualKeyCode: vk
		});
		await sleep(80);
	};
	await call("Page.enable");
	await call("Runtime.enable");
	await call("Network.enable");
	await call("Emulation.setDeviceMetricsOverride", {
		width: 680,
		height: 520,
		deviceScaleFactor: 1,
		mobile: false
	});
	const page = pathToFileURL(path.join(out, "index.html"));
	page.search = "theme=dark&mode=usage";
	await call("Page.navigate", { url: page.href });
	await wait("document.querySelectorAll('[data-home-open]').length>0 && !!window.__commandFixture");
	await evaluate(
		"window.__sharedInput=document.querySelector('.command-search input');window.__sharedHeader=document.querySelector('.command-header');window.__sharedFooter=document.querySelector('.command-footer');true"
	);
	check("one shared input", await evaluate("document.querySelectorAll('input').length===1"));
	check(
		"680 x 520 shared shell",
		await evaluate(
			"document.querySelector('.command-shell').getBoundingClientRect().width===680 && document.querySelector('.command-shell').getBoundingClientRect().height===520"
		)
	);

	check(
		"Photoshop stays on one line with full accessible name",
		await evaluate(`(()=>{
        const name=[...document.querySelectorAll('.home-app-name')].find(n=>n.textContent.trim()==='Photoshop');
        const tile=name?.closest('button');const style=name&&getComputedStyle(name);
        return !!name&&name.getBoundingClientRect().height<=2*parseFloat(style.lineHeight)+1&&style.whiteSpace==='nowrap'&&name.scrollWidth<=name.clientWidth&&tile.getAttribute('aria-label').includes('Photoshop')&&tile.title.includes('Photoshop');
    })()`)
	);
	check(
		"labels use natural boundaries and two-line clamping",
		await evaluate(`(()=>{
        const names=[...document.querySelectorAll('.home-app-name')];
        return names.every(n=>{const s=getComputedStyle(n);return s.overflowWrap==='normal'&&s.wordBreak==='normal'&&n.getBoundingClientRect().height<=2*parseFloat(s.lineHeight)+1;});
    })()`)
	);
	check(
		"unbroken long labels have ellipsis fallback",
		await evaluate(`(()=>{
        const original=[...document.querySelectorAll('.home-app-name.single-word')][0];const node=original.cloneNode();node.textContent='ExtremelyLongUnbrokenApplicationNameForOverflow';original.parentElement.append(node);
        const s=getComputedStyle(node);const pass=s.textOverflow==='ellipsis'&&s.whiteSpace==='nowrap'&&node.scrollWidth>node.clientWidth;node.remove();return pass;
    })()`)
	);
	check(
		"search keeps an accessible continuous focus boundary",
		await evaluate(
			`(()=>{const s=getComputedStyle(document.querySelector('.command-search'));return parseFloat(s.outlineWidth)>=2&&parseFloat(s.outlineOffset)<=0;})()`
		)
	);
	await type("Figma");
	await tab("clipboard");
	await wait("document.querySelectorAll('.clip-row').length>10");
	check(
		"independent initial Clipboard query",
		await evaluate("document.querySelector('.command-search input').value===''")
	);

	check(
		"preferred Clipboard has two card columns beside preview",
		await evaluate(`(()=>{
        const list=document.querySelector('#clipboard-results'), preview=document.querySelector('.clipboard-content .preview');
        return getComputedStyle(list).gridTemplateColumns.split(' ').length===2&&list.clientWidth>=344&&preview.getBoundingClientRect().width>=200;
    })()`)
	);
	check(
		"secondary actions reveal on selection and keyboard focus",
		await evaluate(`(()=>{
        const selected=document.querySelector('.clip-row.selected .row-actions');
        const row=document.querySelector('.clip-row:not(.selected)');const actions=row.querySelector('.row-actions');
        const hidden=getComputedStyle(actions).opacity==='0';actions.querySelector('button').focus();
        const focused=getComputedStyle(actions).opacity==='1';document.querySelector('.command-search input').focus();
        return hidden&&focused&&getComputedStyle(selected).opacity==='1';
    })()`)
	);
	await key("ArrowDown");
	check(
		"keyboard-selected card is fully visible",
		await evaluate(
			`(()=>{const list=document.querySelector('#clipboard-results').getBoundingClientRect(),row=document.querySelector('.clip-row.selected').getBoundingClientRect();return row.top>=list.top-1&&row.bottom<=list.bottom+1;})()`
		)
	);
	for (const [width, columns] of [
		[400, 2],
		[340, 1]
	]) {
		await call("Emulation.setDeviceMetricsOverride", {
			width,
			height: 520,
			deviceScaleFactor: 1,
			mobile: false
		});
		await sleep(140);
		check(
			"responsive Clipboard columns at " + width,
			await evaluate(
				`getComputedStyle(document.querySelector('#clipboard-results')).gridTemplateColumns.split(' ').length===${columns}&&getComputedStyle(document.querySelector('.preview')).display==='none'&&document.documentElement.scrollWidth===${width}`
			)
		);
	}
	await call("Emulation.setDeviceMetricsOverride", {
		width: 680,
		height: 520,
		deviceScaleFactor: 1,
		mobile: false
	});
	await sleep(140);
	check(
		"inner views do not paint a second Frost surface",
		await evaluate(
			`['.launcher-shell','.clipboard-shell'].every(selector=>{const s=getComputedStyle(document.querySelector(selector));return s.backgroundColor==='rgba(0, 0, 0, 0)'&&s.borderRadius==='0px'&&s.boxShadow==='none';})`
		)
	);
	await type("Synthetic");
	await evaluate(
		"[...document.querySelectorAll('.clipboard-shell nav button')].find(b=>b.textContent.trim()==='Text').click()"
	);
	await sleep(100);
	await evaluate(
		"const list=document.querySelector('#clipboard-results');list.scrollTop=80;window.__clipScroll=list.scrollTop;window.__clipSelection=document.querySelector('[aria-label=\"Search clipboard history\"]').getAttribute('aria-activedescendant');window.__listenerCount=window.__commandFixture.listeners;window.__subscriptions=window.__commandFixture.subscriptions;window.__snapshotCount=window.__commandFixture.calls.filter(c=>c.cmd==='clipboard_snapshot').length"
	);
	for (let n = 0; n < 60; n++) {
		await tab(n % 2 === 0 ? "apps" : "clipboard");
		check(
			"switch " + (n + 1) + " keeps shell/input/header/footer and bounds",
			await evaluate(
				"window.__sharedInput===document.querySelector('.command-search input') && window.__sharedHeader===document.querySelector('.command-header') && window.__sharedFooter===document.querySelector('.command-footer') && document.querySelector('.command-shell').offsetWidth===680 && document.querySelector('.command-shell').offsetHeight===520"
			)
		);
	}
	check(
		"Clipboard query/filter/selection/scroll retained",
		await evaluate(
			"document.querySelector('.command-search input').value==='Synthetic' && [...document.querySelectorAll('.clipboard-shell nav button')].some(b=>b.textContent.trim()==='Text'&&b.getAttribute('aria-pressed')==='true') && document.querySelector('.command-search input').getAttribute('aria-activedescendant')===window.__clipSelection && Math.abs(document.querySelector('#clipboard-results').scrollTop-window.__clipScroll)<=1"
		)
	);
	check(
		"no duplicate subscriptions or tab-triggered snapshots",
		await evaluate(
			"window.__commandFixture.listeners===window.__listenerCount && window.__commandFixture.subscriptions===window.__subscriptions && window.__commandFixture.calls.filter(c=>c.cmd==='clipboard_snapshot').length===window.__snapshotCount"
		)
	);
	check(
		"one material initialization and one catalog snapshot",
		await evaluate(
			"window.__launcherFixture.calls.filter(c=>c.cmd==='frost_material').length===1 && window.__launcherFixture.calls.filter(c=>c.cmd==='launcher_catalog_snapshot').length===1"
		)
	);
	check(
		"no dismissal, row resize, legacy destination or native window IPC during switching",
		await evaluate(
			"!window.__launcherFixture.calls.some(c=>['launcher_shell_dismiss','clipboard_close','launcher_shell_rows','launcher_open_clipboard','clipboard_open_launcher'].includes(c.cmd))"
		)
	);
	await tab("apps");
	check(
		"Apps query retained",
		await evaluate("document.querySelector('.command-search input').value==='Figma'")
	);
	await key("ArrowRight", 2);
	check(
		"nonempty search keeps Ctrl+Arrow editing",
		await evaluate("window.__commandFixture.view==='apps'")
	);
	await evaluate(
		"document.querySelector('.command-search input').dispatchEvent(new KeyboardEvent('keydown',{key:'2',ctrlKey:true,isComposing:true,bubbles:true}))"
	);
	await sleep(80);
	check("IME blocks view shortcut", await evaluate("window.__commandFixture.view==='apps'"));
	await key("2", 6);
	check("AltGr does not switch", await evaluate("window.__commandFixture.view==='apps'"));
	await key("2", 2);
	check("Ctrl+2 selects Clipboard", await evaluate("window.__commandFixture.view==='clipboard'"));
	await key("1", 2);
	check("Ctrl+1 selects Apps", await evaluate("window.__commandFixture.view==='apps'"));
	await type("");
	await key("ArrowRight", 2);
	check(
		"empty focused search switches",
		await evaluate("window.__commandFixture.view==='clipboard'")
	);
	await type("");
	await evaluate(
		"[...document.querySelectorAll('.clipboard-shell nav button')].find(b=>b.textContent.trim()==='Images').click()"
	);
	await sleep(100);
	await evaluate(
		"document.querySelector('#clip-23').closest('.clip-row').querySelector('[aria-label=\"Preview item\"]').click()"
	);
	await wait("window.__commandFixture.calls.some(c=>c.cmd==='clipboard_image')");
	await wait("document.querySelector('.clip-large-image')?.naturalWidth===1280");
	check(
		"realistic landscape preview preserves aspect ratio",
		await evaluate("document.querySelector('.clip-large-image').naturalHeight===720")
	);

	await tab("apps");
	const imageReads = await evaluate(
		"window.__commandFixture.calls.filter(c=>c.cmd==='clipboard_image').length"
	);
	await sleep(160);
	check(
		"inactive Clipboard retains image identity and releases full preview source",
		await evaluate(
			"document.querySelector('#clip-23')?.getAttribute('aria-selected')==='true' && document.querySelector('.clip-large-image')?.src===document.querySelector('#clip-23 img')?.src"
		)
	);
	check(
		"inactive view does not fetch image again",
		imageReads ===
			(await evaluate("window.__commandFixture.calls.filter(c=>c.cmd==='clipboard_image').length"))
	);
	await tab("clipboard");
	await wait("document.querySelector('.preview.expanded')!==null");
	check(
		"expanded preview selection retained",
		await evaluate("document.querySelector('#clip-23')?.getAttribute('aria-selected')==='true'")
	);
	await key("Escape");
	await evaluate(
		"[...document.querySelectorAll('.clipboard-shell nav button')].find(b=>b.textContent.trim()==='All').click()"
	);
	await tab("apps");
	await type("");
	await evaluate("document.querySelector('[data-home-open]').focus()");
	await tab("clipboard");
	await tab("apps");
	check(
		"Apps keyboard focus restored",
		await evaluate("document.activeElement.hasAttribute('data-home-open')")
	);
	await evaluate("window.__commandFixture.nativeView('clipboard',8)");
	await sleep(80);
	check(
		"stale native view events ignored",
		await evaluate("document.querySelector('[data-command-view=apps]').hidden===false")
	);
	await evaluate("window.__commandFixture.nativeView('clipboard')");
	await wait("document.querySelector('[data-command-view=clipboard]').hidden===false");
	check(
		"native entry switches existing shell without replacement",
		await evaluate("document.querySelector('.command-search input')===window.__sharedInput")
	);
	await evaluate("window.__commandFixture.nativeView('apps')");
	await wait("document.querySelector('[data-command-view=apps]').hidden===false");
	check(
		"native view metadata preserves retained keyboard focus",
		await evaluate("document.activeElement.hasAttribute('data-home-open')")
	);

	await tab("clipboard");
	await type("");
	await evaluate(
		`const input=document.querySelector('.command-search input');input.dispatchEvent(new KeyboardEvent('keydown',{key:'1',altKey:true,bubbles:true}));input.blur();input.dispatchEvent(new KeyboardEvent('keyup',{key:'Alt',bubbles:true}));true`
	);
	await sleep(100);
	check(
		"shared-search blur cancels armed quick paste",
		await evaluate(
			"!window.__commandFixture.calls.some(c=>c.cmd==='clipboard_action'&&c.args.action.kind==='paste')"
		)
	);
	for (const theme of ["dark", "light"]) {
		await evaluate(`window.__commandPreviewTheme=${JSON.stringify(theme)}`);
		// The same production theme resolver; synthetic values only.
		await evaluate(`window.__commandFixture.theme(${JSON.stringify(theme)})`);
		for (const view of ["apps", "clipboard"]) {
			await tab(view);
			await type("");
			await sleep(180);
			if (process.env.BLOOM_COMMAND_CAPTURE === "false") continue;
			const img = await call("Page.captureScreenshot", {
				format: "png",
				captureBeyondViewport: false
			});
			fs.writeFileSync(path.join(out, `${theme}-${view}.png`), Buffer.from(img.data, "base64"));
		}
	}
	check("no horizontal overflow", await evaluate("document.documentElement.scrollWidth===680"));
	check(
		"no runtime errors or network requests",
		errors.length === 0 &&
			requests.length === 0 &&
			(await evaluate("window.__commandFixture.errors.length===0"))
	);
	await evaluate("window.__commandFixture.unmount()");
	await sleep(100);
	check(
		"all subscriptions cleaned up on dismissal",
		await evaluate("window.__commandFixture.listeners===0")
	);
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify({ checks, errors, requests, nativeAcceptance: "Not performed" }, null, 2)
	);
	console.log(
		checks.length +
			" production-component checks passed; 60 switches; " +
			(process.env.BLOOM_COMMAND_CAPTURE === "false"
				? "screenshots disabled."
				: "four representative previews.")
	);
	await call("Browser.close");
} catch (error) {
	fs.writeFileSync(
		path.join(out, "checks.json"),
		JSON.stringify({ checks, errors, requests, error: String(error) }, null, 2)
	);
	console.error(error);
	process.exitCode = 1;
	try {
		await call?.("Browser.close");
	} catch {}
} finally {
	ws?.close();
	browser.kill();
}
