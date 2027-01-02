// The real Dock component in Edge, in real time: under --virtual-time-budget
// its slide never runs. Synthetic apps, no native calls, no pointer of the host.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawn, spawnSync } from "node:child_process";

const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
	.filter(Boolean)
	.map((p) => path.join(p, "Microsoft/Edge/Application/msedge.exe"))
	.find(fs.existsSync);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (what, check, ms = 15000) => {
	for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) {
		const value = await check();
		if (value) return value;
	}
	throw Error(`Timed out: ${what}`);
};

async function open(out, query) {
	const profile = fs.mkdtempSync(path.join(out, "profile-"));
	const browser = spawn(
		edge,
		[
			"--headless=new",
			"--disable-gpu",
			"--disable-extensions",
			"--disable-background-networking",
			"--no-first-run",
			"--allow-file-access-from-files",
			"--remote-debugging-port=0",
			"--window-size=1280,700",
			`--user-data-dir=${profile}`,
			`${pathToFileURL(path.join(out, "index.html")).href}?${query}`
		],
		{ windowsHide: true, stdio: "ignore" }
	);
	const portFile = path.join(profile, "DevToolsActivePort");
	const port = await until("Edge", () => {
		try {
			return fs.readFileSync(portFile, "utf8").split("\n")[0];
		} catch {
			return null;
		}
	});
	const page = await until("the page", async () =>
		(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) =>
			t.url.includes("index.html")
		)
	);
	const socket = new WebSocket(page.webSocketDebuggerUrl);
	await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
	const waiting = new Map();
	let id = 0;
	socket.addEventListener("message", ({ data }) => {
		const message = JSON.parse(data);
		waiting.get(message.id)?.(message);
		waiting.delete(message.id);
	});
	const send = (method, params = {}) =>
		new Promise((resolve, reject) => {
			waiting.set(++id, (m) => (m.error ? reject(Error(m.error.message)) : resolve(m.result)));
			socket.send(JSON.stringify({ id, method, params }));
		});
	const run = async (expression) => {
		const { result, exceptionDetails } = await send("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true
		});
		if (exceptionDetails) throw Error(exceptionDetails.exception?.description);
		return result.value;
	};
	const mouse = async (type, x, y, extra = {}) => {
		await run(`dockQa.native.pointer = [${x}, ${y}]`);
		return send("Input.dispatchMouseEvent", { type, x, y, ...extra });
	};
	const close = async () => {
		await send("Browser.close").catch(() => {});
		await new Promise((resolve) =>
			browser.exitCode === null ? browser.once("exit", resolve) : resolve()
		);
	};
	return { run, mouse, close };
}

/** Visible pixels of the Dock, those its window may draw, and its reported box. */
const STATE = `(() => {
	const bar = document.querySelector(".dock-reorder-container")?.closest(".dock").getBoundingClientRect();
	if (!bar) return {};
	const { region, rect } = dockQa.native;
	const x = bar.left + bar.width / 2;
	let seen = 0, drawn = 0;
	for (let y = Math.ceil(bar.top); y < Math.min(innerHeight, Math.floor(bar.bottom)); y++) {
		seen++;
		if (region.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)) drawn++;
	}
	// The outline's last drawing starts at the left end, just under the top.
	const glass = Math.abs((parseFloat(dockQa.native.glass.at(-1)?.split(/[M ]/)[1]) || 0) - bar.left) <= 1;
	return { glass, hidden: bar.top >= innerHeight, seen, drawn, off: rect ? Math.round(rect.y - bar.top) : null };
})()`;
const edgeHover = (label, on) =>
	label === "dock"
		? `dockQa.emit("dock-edge-hover", ${on})`
		: `dockQa.emit("secondary-dock-edge-hover", ${on})`;

test("Dock reveal", { skip: !edge, timeout: 180000 }, async (t) => {
	const out = fs.mkdtempSync(
		path.join(process.env.BLOOM_ACTIVATION_EVIDENCE || tmpdir(), "dock-reveal-")
	);
	const local = path.resolve(".tools/bun.exe");
	const build = spawnSync(
		fs.existsSync(local) ? local : "bun",
		["scripts/dock-preview-build.mjs", out],
		{ encoding: "utf8", windowsHide: true, timeout: 60000 }
	);
	assert.equal(build.status, 0, build.stderr);

	for (const label of ["dock", "dock-secondary"]) {
		await t.test(`${label}: all of it may be drawn without the pointer moving`, async () => {
			const page = await open(out, `mode=peek&window=${label}`);
			try {
				await until("the Dock to hide", async () => (await page.run(STATE)).hidden);
				await sleep(900);
				for (let round = 0; round < 2; round++) {
					await page.run(edgeHover(label, true));
					// Time for the slide and for the blur's last outline, on a busy machine too.
					let state = {};
					await until(
						"the Dock to come out whole",
						async () => {
							state = await page.run(STATE);
							return (
								state.seen > 30 &&
								state.drawn === state.seen &&
								state.glass &&
								Math.abs(state.off) <= 1
							);
						},
						5000
					).catch(() => {});
					assert.ok(state.seen > 30, JSON.stringify(state));
					assert.equal(state.drawn, state.seen, JSON.stringify(state));
					assert.ok(Math.abs(state.off) <= 1, `reported ${state.off}px away`);
					assert.ok(state.glass, "the blur follows the Dock");
					await page.run(edgeHover(label, false));
					await until("the Dock to hide again", async () => (await page.run(STATE)).hidden, 4000);
					await until(
						"the blur to leave with it",
						() => page.run(`dockQa.native.glass.at(-1) === ""`),
						2000
					);
					await sleep(400);
					const sends = await page.run("dockQa.native.glass.length");
					await sleep(600);
					assert.equal(await page.run("dockQa.native.glass.length"), sends, "idle costs nothing");
					await sleep(900);
				}
			} finally {
				await page.close();
			}
		});

		await t.test(`${label}: hides under a resting pointer once its card is gone`, async () => {
			const page = await open(out, `mode=peek&window=${label}`);
			try {
				await until("the Dock to hide", async () => (await page.run(STATE)).hidden);
				await page.run(edgeHover(label, true));
				await sleep(700);
				const center = (selector) =>
					page.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
						return r && { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
				const icon = await center('[data-preview-anchor*="browser" i]');
				await page.mouse("mouseMoved", icon.x, icon.y);
				await until("the card", () =>
					page.run(`document.querySelector(".preview-tooltip")?.dataset.previewSpatial === "ready"`)
				);
				await sleep(400);
				const card = await center(".preview-tooltip [data-preview-hwnd]");
				await page.mouse("mouseMoved", card.x, card.y);
				await sleep(200);
				await page.run(edgeHover(label, false));
				await sleep(1200);
				assert.equal((await page.run(STATE)).hidden, false, "a card in use keeps the Dock out");
				// Start opens on another display, which closes every card.
				await page.run(`dockQa.emit("start-menu-display", 3)`);
				// The pointer rests where the card was; no mouse event follows.
				await until("the Dock to hide", async () => (await page.run(STATE)).hidden, 4000);
			} finally {
				await page.close();
			}
		});
	}
});
