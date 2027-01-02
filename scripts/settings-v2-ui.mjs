// Drives the built isolated Settings page (settings-v2-build.mjs) in one headless browser.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
const base = path.resolve(process.env.BLOOM_SETTINGS_REVIEW_DIR || "logs/settings-v23"),
	page = path.join(base, "preview/source.html");
const inside = (child, parent) => child === parent || child.startsWith(parent + path.sep);
if (
	inside(base, path.resolve("E:/Mine/Work/Projects/Custom Island/bloom-next")) ||
	(inside(base, process.cwd()) && !inside(base, path.resolve("logs")))
)
	throw Error("Review output must not be a source directory or read-only reference.");
export const PAGES = ["general", "look", "notch", "dock", "levels", "search"];
const profile = fs.mkdtempSync(path.join(base, "browser-"));
const browser = spawn(
	process.env.BLOOM_BROWSER_PATH ||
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
	{ windowsHide: true, stdio: ["ignore", "ignore", "pipe"] }
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const checks = [];
const check = (name, pass) => checks.push({ name, pass: !!pass });
try {
	const endpoint = await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(Error("The isolated browser did not start")), 15000);
		browser.stderr.on("data", (data) => {
			const found = /ws:\/\/\S+/.exec(String(data));
			if (found) {
				clearTimeout(timer);
				resolve(found[0]);
			}
		});
	});
	const tabs = await (await fetch(`http://${new URL(endpoint).host}/json/list`)).json();
	const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
	await new Promise((resolve) => (ws.onopen = resolve));
	let serial = 0;
	const pending = new Map();
	ws.onmessage = ({ data }) => {
		const reply = JSON.parse(data);
		pending.get(reply.id)?.(reply);
		pending.delete(reply.id);
	};
	const call = (method, params = {}) =>
		new Promise((resolve) => {
			pending.set(++serial, resolve);
			ws.send(JSON.stringify({ id: serial, method, params }));
		});
	const js = async (expression) => {
		const { result } = await call("Runtime.evaluate", {
			expression,
			returnByValue: true,
			awaitPromise: true
		});
		if (result.exceptionDetails)
			throw Error(result.exceptionDetails.exception?.description + "\nin " + expression);
		return result.result.value;
	};
	const open = async (query = {}, size = [860, 590]) => {
		await call("Emulation.setDeviceMetricsOverride", {
			width: size[0],
			height: size[1],
			deviceScaleFactor: 1,
			mobile: false
		});
		await call("Page.navigate", {
			url: pathToFileURL(page).href + "?" + new URLSearchParams(query)
		});
		for (let n = 0; n < 100; n++) {
			await sleep(50);
			if (await js(`document.documentElement.dataset.settingsReady==="true"`)) break;
		}
		await js(
			`window.row=id=>document.querySelector('[data-row="'+id+'"]');
			window.press=(id,text)=>{const b=[...row(id).querySelectorAll('button')].find(b=>b.textContent.trim()===text);if(!b)throw Error(id+': no '+text);b.click()};
			window.go=n=>document.querySelectorAll('.set-page')[n].click();
			window.T=window.__settings;document.body.style.background='linear-gradient(135deg,#1c1530,#7a4430 60%,#1a2438)';1`
		);
		await sleep(60);
	};
	const more = async () => {
		await js(`document.querySelector('.set-more')?.click()`);
		await sleep(40);
	};
	const key = async (name, code, modifiers = 0, text) => {
		for (const type of [text ? "keyDown" : "rawKeyDown", "keyUp"])
			await call("Input.dispatchKeyEvent", {
				type,
				key: name,
				code,
				modifiers,
				windowsVirtualKeyCode:
					{ Escape: 27, Enter: 13, ArrowRight: 39, ArrowDown: 40 }[name] ??
					name.toUpperCase().charCodeAt(0),
				...(text && type === "keyDown" ? { text } : {})
			});
		await sleep(60);
	};
	const shot = async (name) => {
		const { result } = await call("Page.captureScreenshot", { format: "png" });
		fs.writeFileSync(path.join(base, name + ".png"), Buffer.from(result.data, "base64"));
	};
	const memory = (name) => js(`T.memory.get(${JSON.stringify(name)}) ?? null`);
	const toast = () => js(`document.querySelector('.set-toast').textContent`);
	await call("Page.enable");
	await call("Runtime.enable");

	// Every page, every colour, nothing wider than its column and nothing saved by looking.
	const themes = { dark: {}, light: {}, custom: { color: "#F2C230" } };
	for (const [theme, extra] of Object.entries(themes))
		for (const [n, name] of PAGES.entries()) {
			if (n === 0) await open({ theme, ...extra });
			await js(`go(${n})`);
			await sleep(40);
			await more();
			await sleep(60);
			check(
				`${name}, ${theme}: fits its column`,
				await js(
					`(()=>{const c=document.querySelector('.set-content');return c.scrollWidth<=c.clientWidth&&[...c.querySelectorAll('.set-line')].every(l=>l.scrollWidth<=l.clientWidth+1)})()`
				)
			);
			check(
				`${name}, ${theme}: every control has a name`,
				await js(
					`[...document.querySelectorAll('.set-content :is(button,input,select)')].every(c=>c.getAttribute('aria-label')||c.textContent.trim())`
				)
			);
			await shot(`${name}-${theme}`);
		}
	check("looking around saves nothing", (await js(`T.saves.length`)) === 0);
	check(
		"six pages in order",
		(await js(`[...document.querySelectorAll('.set-page')].map(b=>b.textContent).join('|')`)) ===
			"General|Look|Notch|Dock|Volume & brightness|Search & Clipboard"
	);

	// One change, its dot, Undo, and Ctrl+Z.
	await open();
	await js(`go(1)`);
	await sleep(40);
	await js(`press('theme','Light')`);
	await sleep(80);
	check("a change is saved", (await memory("bloom-theme-mode")) === "light");
	check("the Undo line names it", (await toast()) === "Theme changedUndo");
	check("the dot shows it is changed", await js(`!!row('theme').querySelector('.set-dot')`));
	await js(`document.querySelector('.set-toast button').click()`);
	await sleep(80);
	check("Undo brings the default back", (await memory("bloom-theme-mode")) === "dark");
	check("and the dot goes", await js(`!row('theme').querySelector('.set-dot')`));
	await js(`press('theme','Color')`);
	await sleep(80);
	check("Color opens its own row", await js(`!!row('color')`));
	await js(`row('color').querySelector('[aria-label="Color #F2C230"]').click()`);
	await sleep(80);
	check(
		"the picked colour is the colour itself",
		(
			await js(`getComputedStyle(document.documentElement).getPropertyValue('--bloom-bg')`)
		).startsWith("rgba(242, 194, 48")
	);
	await key("z", "KeyZ", 2);
	await key("z", "KeyZ", 2);
	check("Ctrl+Z goes back step by step", (await memory("bloom-theme-mode")) === "dark");
	await js(`row('theme').querySelector('[role=radio][tabindex="0"]').focus()`);
	await key("ArrowRight", "ArrowRight");
	check("arrows move inside a choice", (await memory("bloom-theme-mode")) === "light");

	// Slider: keyboard, typed number, double click, one step of Undo for one movement.
	await open();
	await js(`go(1)`);
	await sleep(40);
	await js(`row('opacity').querySelector('input[type=range]').focus()`);
	for (let n = 0; n < 3; n++) await key("ArrowRight", "ArrowRight");
	check("the slider follows its stops", Number(await memory("bloom-theme-opacity")) === 0.91);
	await sleep(650);
	await key("z", "KeyZ", 2);
	check("one movement is one step", (await memory("bloom-theme-opacity")) === null);
	await js(`row('opacity').querySelector('input[type=text]').focus()`);
	await call("Input.insertText", { text: "٣٧" });
	await key("Enter", "Enter", 0, "\r");
	check("a typed number, Arabic digits too", Number(await memory("bloom-theme-opacity")) === 0.37);
	await js(
		`row('opacity').querySelector('input[type=range]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`
	);
	await sleep(80);
	check("a double click goes back", (await memory("bloom-theme-opacity")) === null);
	const at = await js(
		`(()=>{const b=row('size').querySelector('input[type=range]').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()`
	);
	const wheel = () =>
		call("Input.dispatchMouseEvent", {
			type: "mouseWheel",
			x: at[0],
			y: at[1],
			deltaX: 0,
			deltaY: -120
		});
	await wheel();
	await sleep(80);
	check("the wheel alone changes nothing", (await memory("bloom-scale")) === null);
	await js(`row('size').querySelector('input[type=range]').focus()`);
	await wheel();
	await sleep(80);
	check("after pressing the slider it does", Number(await memory("bloom-scale")) === 1.05);

	// Search: Arabic, the wrong keyboard, and changing in place.
	for (const [text, first] of [
		["battery", "Low battery alert"],
		["الصوت يمين", "Sides"],
		["hgw,j", "Volume bar"],
		["لاشففثقغ", "Low battery alert"],
		["zzz", null]
	]) {
		await open();
		await js(`document.querySelector('.set-search input').focus()`);
		await call("Input.insertText", { text });
		await sleep(80);
		const heading = await js(`document.querySelector('.set-main h1').textContent`);
		if (first === null) check("nothing found says so", heading === "Nothing found");
		else if (first)
			check(
				`search "${text}"`,
				heading === "Results" &&
					(await js(`document.querySelector('.set-row .set-label').firstChild.textContent`)) ===
						first
			);
	}

	// Rows that need more than one value.
	await open();
	check(
		"nothing is marked as changed at first",
		(await js(`document.querySelectorAll('.set-dot').length`)) === 0
	);
	await js(`press('where','Both displays')`);
	await sleep(40);
	check(
		"Notch, Dock and volume start on both displays",
		(await js(`row('where').querySelectorAll('[aria-label*=", display"][aria-checked=true]').length`)) ===
			6
	);
	await js(`document.querySelector('[aria-label="Dock, display 2"]').click()`);
	await sleep(80);
	check("a display is taken off", (await memory("bloom-dock-displays")) === "1");
	await js(`document.querySelector('[aria-label="Dock, display 2"]').click()`);
	await sleep(80);
	check("and added again", (await memory("bloom-dock-displays")) === "1,2");
	await shot("where");
	await js(`press('units','Same as Windows')`);
	await sleep(40);
	await js(`row('units').querySelector('input').click()`);
	await sleep(80);
	check("units open once Windows is not followed", (await memory("bloom-units")) === "custom");
	check("all three are there", (await js(`row('units').querySelectorAll('input').length`)) === 4);
	await js(`go(2)`);
	await sleep(40);
	await js(`press('bar','4 items')`);
	await sleep(40);
	await js(`row('bar').querySelector('[aria-label="Weather"] button:nth-child(2)').click()`);
	await sleep(80);
	check(
		"one bar item waits for hover, the rest stay",
		await js(
			`(()=>{const b=JSON.parse(T.memory.get('bloom-notch-bar'));return b.weather==='hover'&&b.battery==='always'&&b.percent==='off'})()`
		)
	);
	await shot("bar");
	await js(`press('panels','Calendar')`);
	await sleep(60);
	await js(`press('panels','Controls')`);
	await sleep(60);
	check(
		"the last panel stays",
		(await memory("bloom-notch-command-center-enabled")) !== "false" &&
			(await toast()).includes("at least one panel")
	);
	await js(`go(3)`);
	await sleep(40);
	await js(`press('folders','None')`);
	await sleep(80);
	await js(`press('folders','Recycle Bin')`);
	await sleep(80);
	check(
		"turning on one place turns on nothing else",
		(await memory("bloom-dock-extras-position")) === "right" &&
			(await memory("bloom-dock-extras-folders")) === "none" &&
			(await memory("bloom-dock-extras-drives")) === "false" &&
			(await memory("bloom-dock-extras-recycle-bin")) === "true"
	);
	await js(`press('folders','Sample drive (D:)')`);
	await sleep(80);
	check(
		"one drive alone",
		(await memory("bloom-dock-extras-drives")) === "true" &&
			(await memory("bloom-dock-extras-hidden-drives")) === "C"
	);
	await shot("folders");
	await js(`press('folders','Recycle Bin')`);
	await sleep(60);
	await js(`press('folders','Sample drive (D:)')`);
	await sleep(80);
	check(
		"turning off the last one closes it",
		(await memory("bloom-dock-extras-position")) === "off"
	);

	// Shortcuts: recorded, refused, and the way out in place.
	await open();
	await js(`press('keys','Search is off')`);
	await sleep(40);
	await js(`row('keys').querySelector('[aria-label^="Search shortcut"]').click()`);
	await sleep(40);
	await key("k", "KeyK", 3);
	await sleep(80);
	check(
		"pressed keys become the shortcut",
		await js(`T.hotkey.config.enabled&&T.hotkey.config.shortcut==='Ctrl+Alt+K'`)
	);
	await js(`row('keys').querySelector('[aria-label^="Clipboard shortcut"]').click()`);
	await sleep(40);
	await key("x", "KeyX", 3);
	await sleep(80);
	check(
		"a taken shortcut is said at its setting",
		await js(
			`row('keys').querySelector('[role=alert]').textContent.includes('already uses Ctrl+Alt+X')`
		)
	);
	await shot("keys");
	await js(`row('keys').querySelector('[role=alert] button').click()`);
	await sleep(80);
	check(
		"and one press fixes it",
		await js(
			`T.clipboardKey.enabled&&T.clipboardKey.shortcut==='Ctrl+Alt+V'&&!row('keys').querySelector('[role=alert]')`
		)
	);

	// Services: consent is only ever what was pressed.
	await open();
	await js(`go(5)`);
	await sleep(40);
	check(
		"opening never starts recording",
		await js(
			`!T.commands.some(c=>['clipboard_configure','clipboard_images_configure','clipboard_paste_configure','launcher_usage_configure','hotkey_configure'].includes(c))`
		)
	);
	check(
		"the privacy note is beside the choice",
		await js(
			`/passwords/.test(row('clipboard').textContent)&&/never saved to disk/.test(row('clipboard').textContent)&&/turning it off clears/.test(row('clipboard').textContent)`
		)
	);
	await js(`press('clipboard','This session')`);
	await sleep(80);
	check(
		"this session is not remembered",
		await js(`T.clipboard.enabled&&!T.clipboard.rememberMonitoring`)
	);
	await js(`press('clipboard','Always')`);
	await sleep(80);
	check(
		"always is",
		await js(`T.clipboard.enabled&&T.clipboard.rememberMonitoring&&T.clipboard.imageCapture`)
	);
	await js(`row('suggest').querySelector('input').click()`);
	await sleep(120);
	check("suggesting records and suggests", await js(`T.usage.recording&&T.usage.suggestions`));
	await key("z", "KeyZ", 2);
	await sleep(80);
	check("and Undo stops both", await js(`!T.usage.recording`));
	await more();
	await js(`press('excluded','None')`);
	await sleep(80);
	await js(
		`(()=>{const s=row('excluded').querySelector('select');s.value=s.options[1].value;s.dispatchEvent(new Event('change',{bubbles:true}))})()`
	);
	await sleep(80);
	check(
		"an app is excluded",
		await js(`T.usage.excluded.length===1&&row('excluded').textContent.includes('Sample bank')`)
	);
	await js(`press('excluded','Sample bank')`);
	await sleep(80);
	check("and brought back", await js(`T.usage.excluded.length===0`));
	await js(`T.usage.recording=true`);
	await js(`press('clear-usage','Clear…')`);
	await sleep(40);
	check("clearing asks first", await js(`T.usage.history_count===3`));
	await sleep(40);
	await js(`press('clear-usage','Clear 3 apps')`);
	await sleep(80);
	check("then clears, and only that", await js(`T.usage.history_count===0&&T.usage.recording`));
	check(
		"services never pass through the settings file",
		await js(
			`!T.saves.length&&!T.commands.some(c=>/launcher_pins_mutate|clipboard_(snapshot|action|copy)/.test(c))`
		)
	);

	// Reset, opened at a setting, keys the page does not know, failures.
	await open({ values: JSON.stringify({ "bloom-notch-mode": "peek", "bloom-scale": "1.1" }) });
	await more();
	await js(`press('reset','Reset…')`);
	await sleep(40);
	check(
		"Reset counts first",
		await js(`row('reset').textContent.includes('2 changed settings go back')`)
	);
	await js(`press('reset','Reset')`);
	await sleep(120);
	check(
		"Reset leaves only defaults and what is not a setting",
		(await memory("bloom-notch-mode")) === null &&
			(await memory("bloom-scale")) === null &&
			(await memory("bloom-unknown-future-key")) === "preserve-me"
	);
	await key("z", "KeyZ", 2);
	await sleep(120);
	check(
		"and can be undone",
		(await memory("bloom-notch-mode")) === "peek" && (await memory("bloom-scale")) === "1.1"
	);
	await open({ target: "battery" });
	await sleep(100);
	check("opens at the asked setting", await js(`row('battery').classList.contains('marked')`));
	await js(`T.openAt('dock-show')`);
	await sleep(120);
	check(
		"and goes to another while open",
		await js(`row('dock-show')?.classList.contains('marked')`)
	);
	await open({ fault: "load" });
	check(
		"a failed load says so",
		await js(`document.querySelector('[role=alert]').textContent.includes('did not load')`)
	);
	await open({ fault: "save" });
	await js(`go(1)`);
	await sleep(40);
	await js(`press('theme','Light')`);
	await sleep(900);
	check(
		"a failed save says so and shows what is saved",
		await js(
			`document.documentElement.dataset.settingsReady==="true"&&document.querySelector('[role=alert]')!==null||performance.getEntriesByType('navigation')[0].type==='reload'`
		)
	);
	// Start with Windows turned off: Reset turns it back on.
	await open({ autostart: "0" });
	await sleep(60);
	check("a turned off default is marked", await js(`!!row('autostart').querySelector('.set-dot')`));
	await js(`row('autostart').querySelector('.set-dot').click()`);
	await sleep(120);
	check("and goes back on", await js(`row('autostart').querySelector('input').checked`));
	// Older waits that differ: nothing is chosen, and the default says so.
	await open({ values: JSON.stringify({ "bloom-overlay-edge-delay": "50" }) });
	await more();
	check(
		"the default wait is named",
		await js(
			`row('edge').textContent.includes('Short (default)')&&!row('edge').querySelector('[aria-checked=true]')`
		)
	);
	await shot("edge-mixed");
	await js(`press('edge','Short (default)')`);
	await sleep(80);
	check("one press sets all edges", (await memory("bloom-overlay-edge-delay")) === "150");
	await js(`go(2)`);
	await sleep(40);
	await more();
	await js(`press('sizes','Default')`);
	await sleep(60);
	await js(`row('sizes').scrollIntoView({block:'end'})`);
	await sleep(60);
	check("sizes come in two groups", (await js(`row('sizes').querySelectorAll('section').length`)) === 2);
	await js(`document.querySelector('.set-toast button')?.click()`);
	await sleep(60);
	check(
		"nothing scrolls into the bar with the close button",
		await js(
			`(()=>{const c=document.querySelector('.set-content'),x=document.querySelector('.set-close').getBoundingClientRect();return c.scrollTop>0&&c.getBoundingClientRect().top>=x.bottom&&!document.elementsFromPoint(innerWidth-120,x.top+x.height/2).some(e=>e.closest('.set-row'))&&document.querySelector('.set-main h1').getBoundingClientRect().top>0})()`
		)
	);
	await shot("sizes");
	await open({ displays: "4", theme: "light" }, [860, 590]);
	await js(`press('where','All displays')`);
	await sleep(60);
	check(
		"four displays still fit",
		await js(
			`(()=>{const c=document.querySelector('.set-content');return c.scrollWidth<=c.clientWidth})()`
		)
	);
	check("no page errors", (await js(`T.errors.length`)) === 0);
	ws.close();
} finally {
	browser.kill();
	await sleep(300);
	fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(base, "checks.json"), JSON.stringify(checks, null, 2));
console.log(`${checks.length - failed.length} of ${checks.length} Settings checks passed.`);
for (const c of failed) console.log("FAILED: " + c.name);
if (failed.length) process.exitCode = 1;
