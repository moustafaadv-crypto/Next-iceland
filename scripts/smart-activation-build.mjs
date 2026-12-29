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
	entrypoints: [path.join(root, "scripts/smart-activation-fixture.tsx")],
	outdir,
	target: "browser",
	format: "iife",
	define: { "import.meta.env.DEV": "false", "import.meta.env.PROD": "true" },
	plugins: [
		{
			name: "synthetic-smart-activation",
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

					const source = a.path;
					if (["App.tsx", "Dock.tsx"].some((name) => source === path.join(root, "src", name))) {
						const sf = ts.createSourceFile(source, text, 99, true, ts.ScriptKind.TSX),
							edits = [];
						function visit(n) {
							if (
								ts.isCallExpression(n) &&
								n.expression.getText(sf) === "useEffect" &&
								!/update_(notch|dock)_rect|activation-geometry-invalidated/.test(n.getText(sf))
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
						text = "const fixtureNoEffect=(..._args:any[])=>{};\n" + text;
					}
					if (source === path.join(root, "src/App.tsx")) {
						const units = "const units = useUnits();";
						if (!text.includes(units)) throw Error("App fixture anchor changed");
						text = text.replace(
							units,
							"const [units, setUnits] = useState({clock24h:false,firstDay:0,fahrenheit:false}); (window as any).__setUnits = setUnits;"
						);
						text = text.replace(
							"const screenRadius = radii.screen;",
							`
       (window as any).__notchState=(v:any)=>{
        setWindowLabel(v.label||'main');setIsReady(v.ready!==false);setIsExpanded(v.expanded!==false);setIsImpacted(true);
        setNotchMode(v.hidden?'peek':'fixed');setInteractionState('none');setIsHovered(false);setIsNotchHovered(false);setIsEdgeHovered(false);
        setBloomMode(v.mode||'status');setIsOpen(!!v.open);setScale(v.scale||1);(window as any).__setUnits({clock24h:!!v.clock24,firstDay:0,fahrenheit:false});
        setNotchWidths({resting:v.width||1,music:1,device:1});setBarItems({weather:"off",keyboard:v.keyboard?"always":"off",battery:"always",percent:"off",bluetooth:"off"});
        setBatteryPresent(false);
        setMediaInfo({title:'Synthetic',artist:'QA',has_media:!!v.music,is_playing:!!v.music});
       };
       (window as any).__notchReport=()=>{reportNotchRect.current();return naturalActivation.current();};
       (window as any).__notchHidden=isHidden;
       const screenRadius = radii.screen;`
						);
					}
					if (source === path.join(root, "src/Dock.tsx")) {
						text = text.replace(
							"const isIdle = interactionState",
							`
       (window as any).__dockState=(v:any)=>{setIsReady(v.ready!==false);setIsExpanded(v.expanded!==false);setIsImpacted(true);
        setDockMode(v.hidden?'peek':'fixed');setInteractionState('none');setIsDockHovered(false);setIsEdgeHovered(false);
        setPinnedApps(v.apps||[]);setActiveApps([]);setScale(v.scale||1);setIsDragging(!!v.drag);
        setContextMenu(v.menu?{x:100,y:100,app:null}:null);setNativeMenuOpen(!!v.nativeMenu);
        setPreviewData(v.preview?{id:'qa',previews:[]}:null);
       };
       (window as any).__dockRetention=isAnyInteraction;
       const isIdle = interactionState`
						);
					}
					if (source === path.join(root, "src/Overlay.tsx")) {
						const boot = text.lastIndexOf("\ncreateRoot(");
						if (boot < 0) throw Error("Overlay bootstrap changed");
						text = text.slice(0, boot) + "\nexport {OverlayApp};";
						// Static presence avoids headless frame-clock ambiguity; policy timers remain real.
						const sf = ts.createSourceFile(source, text, 99, true, ts.ScriptKind.TSX),
							edits = [];
						function visit(n) {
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

						text = text.replace(
							"const isLeft = mode",
							`
       (window as any).__overlayCompleteExit=()=>{if(mixerExpandedRef.current)collapseMixer();};
       (window as any).__overlayState=()=>({mode:modeRef.current,pending:pendingEdgeRef.current,drag:dragActive.current});
       (window as any).__overlayConfigure=(v:any)=>{if(v.delay!==undefined)setOverlayEdgeDelay(v.delay);if(v.enabled!==undefined)setVolumeEdgeEnabled(v.enabled);if(v.right!==undefined)setVolumeOnRight(v.right);};
       const isLeft = mode`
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
	`<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'self' file: data:; connect-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; object-src 'none'"><link rel="stylesheet" href="smart-activation-fixture.css"><style>body{background:#aab7c4;margin:0}#root{min-height:850px}</style></head><body><div id="root"></div><script src="smart-activation-fixture.js"></script></body></html>`
);
console.log(outdir);
