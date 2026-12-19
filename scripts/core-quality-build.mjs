// Source-backed isolated fixtures. Never writes production copies or starts Tauri.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { transform } from "@svgr/core";

const root = process.cwd(),
	outdir = process.argv[2];
if (!outdir) throw Error("Explicit test output directory required");
fs.mkdirSync(outdir, { recursive: true });
const result = await Bun.build({
	entrypoints: [path.join(root, "scripts/core-quality-fixture.tsx")],
	outdir,
	target: "browser",
	format: "iife",
	define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true" },
	plugins: [
		{
			name: "synthetic-core-quality",
			setup(build) {
				build.onResolve({ filter: /\.svg\?react$/ }, (a) => ({
					path: path.resolve(a.resolveDir, a.path.slice(0, -6)),
					namespace: "svg"
				}));
				build.onLoad({ filter: /.*/, namespace: "svg" }, async (a) => ({
					contents: await transform(fs.readFileSync(a.path, "utf8"), {
						plugins: ["@svgr/plugin-jsx"],
						jsxRuntime: "automatic"
					}),
					loader: "jsx",
					resolveDir: root
				}));
				build.onLoad({ filter: /[\\/]src[\\/].*\.(tsx?|css)$/ }, (a) => {
					let text = fs.readFileSync(a.path, "utf8");
					if (a.path.endsWith(".css"))
						return {
							contents: text.replace(/^@import url\(.*\);/gm, ""),
							loader: "css"
						};
					if (a.path === path.join(root, "src/Dock.tsx")) text += "\nexport { AddAppPopup };";
					if (a.path === path.join(root, "src/Overlay.tsx")) {
						const boot = text.lastIndexOf("\ncreateRoot(");
						if (boot < 0) throw Error("Overlay bootstrap boundary changed");
						text = text.slice(0, boot) + "\nexport { VolumeNotch, BrightnessNotch, MixerTile };";
					}
					if (a.path === path.join(root, "src/App.tsx")) {
						// Keep the actual battery effect and all input handlers. Other startup
						// effects are irrelevant here and disabled in this browser-only copy.
						const sf = ts.createSourceFile(a.path, text, 99, true, ts.ScriptKind.TSX),
							edits = [];
						function visit(n) {
							if (
								ts.isCallExpression(n) &&
								n.expression.getText(sf) === "useEffect" &&
								!n.getText(sf).includes("observeBattery(")
							)
								edits.push([n.expression.getStart(sf), n.expression.end, "fixtureNoEffect"]);
							if (ts.isJsxElement(n) && n.openingElement.tagName.getText(sf) === "AnimatePresence")
								edits.push(
									[n.openingElement.getStart(sf), n.openingElement.end, "<>"],
									[n.closingElement.getStart(sf), n.closingElement.end, "</>"]
								);
							ts.forEachChild(n, visit);
						}
						visit(sf);
						for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0]))
							text = text.slice(0, start) + value + text.slice(end);
						text = "const fixtureNoEffect = (..._args: any[]) => {};\n" + text;
						const anchor = "const screenRadius = radii.screen;";
						if (!text.includes(anchor)) throw Error("App fixture anchor changed");
						text = text.replace(
							anchor,
							`
				(window as any).__coreApp = (mode: string) => {
					setIsReady(true); setIsExpanded(true); setIsImpacted(true); setWindowLabel('main');
					setNotchMode('fixed'); setScale(1); setTime('10:24 AM');
					setIsOpen(mode === 'calendar'); setIsHovered(true); setBloomMode(mode as any);
				};
				(window as any).__coreBattery = {batteryLevel, batteryPresent, isCharging, batteryMeasured};
				(window as any).__coreRefresh = () => batteryRefreshRef.current?.();
				(window as any).__coreTimer = {isEditingTimer, isTimerRunning, timerSeconds};
				${anchor}`
						);
					}
					return { contents: text, loader: a.path.endsWith(".tsx") ? "tsx" : "ts" };
				});
			}
		}
	]
});
if (!result.success) throw Error(result.logs.join("\n"));
fs.writeFileSync(
	path.join(outdir, "fixture.html"),
	`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:; connect-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; object-src 'none'"><link rel="stylesheet" href="core-quality-fixture.css"><style>body{background:#aab7c4;margin:0}#root{min-height:600px}.settings-container{max-width:740px}.volume-notch-wrapper,.brightness-notch-wrapper{position:relative!important;left:80px!important;right:auto!important;top:150px!important;transform:none!important}</style></head><body><div id="root"></div><script src="core-quality-fixture.js"></script></body></html>`
);
console.log(outdir);
