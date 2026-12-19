// Browser-only test copy of the real Notch; production files are read, never rewritten.
import fs from "node:fs";
import path from "node:path";
import { transform } from "@svgr/core";
import ts from "typescript";

function staticPresence(text, filename) {
	const file = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
	const edits = [];
	const visit = (node) => {
		if (ts.isJsxElement(node) && node.openingElement.tagName.getText(file) === "AnimatePresence") {
			edits.push(
				[node.openingElement.getStart(file), node.openingElement.end, "<>"],
				[node.closingElement.getStart(file), node.closingElement.end, "</>"]
			);
		}
		ts.forEachChild(node, visit);
	};
	visit(file);
	for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0]))
		text = text.slice(0, start) + replacement + text.slice(end);
	return text;
}

const root = process.cwd();
const outdir = process.argv[2];
if (!outdir) throw Error("Explicit isolated test output directory required");
const result = await Bun.build({
	entrypoints: [path.join(root, "scripts/notch-clipboard-fixture.tsx")],
	outdir,
	target: "browser",
	format: "iife",
	define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true" },
	plugins: [
		{
			name: "isolated-notch-fixture",
			setup(build) {
				build.onResolve({ filter: /\.svg\?react$/ }, (args) => ({
					path: path.resolve(args.resolveDir, args.path.slice(0, -6)),
					namespace: "source-svg"
				}));
				build.onLoad({ filter: /.*/, namespace: "source-svg" }, async (args) => ({
					contents: await transform(fs.readFileSync(args.path, "utf8"), {
						plugins: ["@svgr/plugin-jsx"],
						jsxRuntime: "automatic"
					}),
					loader: "jsx",
					resolveDir: root
				}));
				build.onLoad({ filter: /[\\/]src[\\/].*\.(tsx?|css)$/ }, (args) => {
					let text = fs.readFileSync(args.path, "utf8");
					if (args.path.endsWith(".css"))
						return {
							contents: text
								.replace(
									/^@import url\(.*\);/gm,
									"/* External fonts disabled in isolated tests. */"
								)
								.replace(
									".cc-circular-btn:hover {",
									'.cc-circular-btn:hover, .cc-circular-btn[data-qa-hover="true"] {'
								)
								.replace(
									".cc-circular-btn:active {",
									'.cc-circular-btn:active, .cc-circular-btn[data-qa-pressed="true"] {'
								),
							loader: "css"
						};
					// Disable source subscriptions/native startup, retain actual event handlers,
					// layout effects, production styles and the new action's async IPC path.
					if (!args.path.includes(`${path.sep}clipboard-shell${path.sep}`))
						text =
							"const fixtureNoEffect = (..._args: any[]) => {};\n" +
							text.replace(/\buseEffect\(/g, "fixtureNoEffect(");
					if (args.path === path.join(root, "src/App.tsx")) {
						// Static geometry, not a test of production spring animation timing.
						text = text
							.replace(/type: "spring"/g, 'type: "tween", duration: 0')
							.replace(/duration: 0\.\d+/g, "duration: 0");
						text = staticPresence(text, args.path);
						text = text.replace(
							'windowLabel === "main" && <NotchClipboardAction />',
							'windowLabel === "main" && !(window as any).__qaBaseline && <NotchClipboardAction />'
						);
						text = text.replace(
							"if (!isOpen) openNotch(openingPanel());",
							"(window as any).__qaBubbled++; if (!isOpen) openNotch(openingPanel());"
						);
						text = text.replace(
							"const screenRadius = radii.screen;",
							`
					(window as any).__qaState = (mode: string, factor = 1, label = 'main', width = 1) => {
						setIsReady(true); setIsExpanded(true); setIsImpacted(true); setWindowLabel(label);
						setNotchMode('fixed'); setScale(factor); setTime('10:24 AM');
						setIsOpen(!['resting','peek','music-resting'].includes(mode));
						setIsHovered(mode !== 'resting' && mode !== 'music-resting');
						setBloomMode(mode === 'resting' || mode === 'peek' ? 'status' : mode === 'music-resting' ? 'music' : mode as any);
						setNotchWidths({resting:width,device:1,music:1});
						setBatteryPresent(true); setBatteryLevel(82); setIsCharging(false);
						setCalendarMonth(new Date(2026,11,1));
						setWifiStatus({enabled:true,connected:true,ssid:'Synthetic network'} as any);
						setBtConnectedNames(['Synthetic headphones']);
						setMediaInfo({title:'Synthetic soundtrack',artist:'QA sample',has_media:true,is_playing:true,duration_ms:180000,position_ms:42000});
						setIsPlaying(true);
						notchPinnedRef.current = true; // Keep fixture open while CDP moves the mouse.
					};
					document.documentElement.style.setProperty('--qa-width', pillTargetWidth+'px');
					document.documentElement.style.setProperty('--qa-height', pillTargetHeight+'px');
					const screenRadius = radii.screen;`
						);
					}
					return { contents: text, loader: args.path.endsWith(".tsx") ? "tsx" : "ts" };
				});
			}
		}
	]
});
if (!result.success) throw Error(result.logs.join("\n"));
fs.writeFileSync(
	path.join(outdir, "fixture.html"),
	`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:; connect-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; object-src 'none'"><link rel="stylesheet" href="notch-clipboard-fixture.css"><style>html,body,#root,.screen{width:100%;height:100%;margin:0}body{background:#9faebb}.cc-circular-btn{transition:none!important}#root .bloom{width:var(--qa-width)!important;height:var(--qa-height)!important;transform:none!important;opacity:1!important}</style></head><body><div id="root"></div><script src="notch-clipboard-fixture.js"></script></body></html>`
);
