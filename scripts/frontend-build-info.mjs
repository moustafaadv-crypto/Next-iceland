// Read-only compiler/type-resolution evidence and compile-only API contracts.
// No React component, Tauri command, hook or application is executed here.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputFlag = process.argv.indexOf("--output");
const output = outputFlag < 0 ? null : resolve(root, process.argv[outputFlag + 1]);
if (output && !output.startsWith(resolve(root, "logs") + sep)) {
	throw new Error("Compiler evidence must stay under logs/.");
}
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");
const lock = ts.parseConfigFileTextToJson(
	"bun.lock",
	readFileSync(resolve(root, "bun.lock"), "utf8")
);
if (lock.error) throw new Error(ts.flattenDiagnosticMessageText(lock.error.messageText, "\n"));
const names = [
	"typescript",
	"react",
	"react-dom",
	"@types/react",
	"@types/react-dom",
	"lucide-react",
	"framer-motion",
	"@dnd-kit/core",
	"@dnd-kit/sortable",
	"vite"
];
const packages = names.map((name) => {
	const path = resolve(root, "node_modules", name, "package.json");
	const pkg = JSON.parse(readFileSync(path, "utf8"));
	return {
		name,
		version: pkg.version,
		locked: lock.config.packages[name][0] === `${name}@${pkg.version}`,
		packageSHA256: hash(path)
	};
});

const config = ts.readConfigFile(resolve(root, "tsconfig.json"), ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
const parsed = ts.parseJsonConfigFileContent(
	config.config,
	ts.sys,
	root,
	undefined,
	resolve(root, "tsconfig.json")
);
const virtualPath = resolve(root, "__frontend_type_contract__.tsx");
const fixture = `
import type { MouseEvent, PointerEvent } from "react";
import type { useWeather } from "./src/hooks/useWeather";
import { motion } from "framer-motion";
import type { useSortable } from "@dnd-kit/sortable";
type IsAny<T> = 0 extends (1 & T) ? true : false;
declare const WeatherIcon: ReturnType<typeof useWeather>["weatherIcon"];
const weather = <WeatherIcon size={12} strokeWidth={2.2} />;
const callbacks = <>
  <motion.button onClick={event => {
    const concrete: MouseEvent<HTMLButtonElement> = event;
    const anyCheck: IsAny<typeof event> = false;
    concrete.stopPropagation(); void anyCheck;
  }} />
  <motion.div onPointerDown={event => {
    const concrete: PointerEvent<HTMLDivElement> = event;
    const anyCheck: IsAny<typeof event> = false;
    concrete.stopPropagation(); void anyCheck;
  }} />
</>;
const sortable = { id: "type-contract-only" } satisfies Parameters<typeof useSortable>[0];
void weather; void callbacks; void sortable;
`;
const host = ts.createCompilerHost(parsed.options);
host.getCurrentDirectory = () => root;
const readSource = host.getSourceFile.bind(host);
host.getSourceFile = (path, languageVersion, onError, shouldCreateNewSourceFile) =>
	resolve(path) === virtualPath
		? ts.createSourceFile(path, fixture, languageVersion, true, ts.ScriptKind.TSX)
		: readSource(path, languageVersion, onError, shouldCreateNewSourceFile);
const program = ts.createProgram(
	[virtualPath, ...parsed.fileNames.filter((file) => file.endsWith(".d.ts"))],
	parsed.options,
	host
);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
const typeFiles = program.getSourceFiles().filter((file) => file.isDeclarationFile);
const outside = typeFiles.filter((file) => !realpathSync(file.fileName).startsWith(root + sep));
const resolution = [
	"react",
	"lucide-react",
	"framer-motion",
	"@dnd-kit/core",
	"@dnd-kit/sortable"
].map((name) => {
	const module = ts.resolveModuleName(name, virtualPath, parsed.options, ts.sys).resolvedModule;
	return {
		name,
		file: module ? relative(root, module.resolvedFileName) : null,
		packageId: module?.packageId
	};
});
const evidence = {
	formatVersion: 1,
	node: process.version,
	typescript: ts.version,
	compiler: "node ./node_modules/typescript/bin/tsc",
	compilerSHA256: hash(resolve(root, "node_modules/typescript/lib/_tsc.js")),
	typeAuditCompilerSHA256: hash(resolve(root, "node_modules/typescript/lib/typescript.js")),
	compilerOptions: {
		strict: parsed.options.strict,
		noImplicitAny: parsed.options.noImplicitAny ?? parsed.options.strict,
		noEmit: parsed.options.noEmit,
		moduleResolution: ts.ModuleResolutionKind[parsed.options.moduleResolution],
		jsx: ts.JsxEmit[parsed.options.jsx]
	},
	inputs: Object.fromEntries(
		["package.json", "bun.lock", "tsconfig.json", "tsconfig.node.json", "vite.config.ts"].map(
			(file) => [file, hash(resolve(root, file))]
		)
	),
	environment: Object.fromEntries(
		[
			"ImageOS",
			"ImageVersion",
			"BUN_INSTALL_CACHE_DIR",
			"BUN_TMPDIR",
			"NODE_OPTIONS",
			"NODE_PATH"
		].map((key) => [key, process.env[key] ?? null])
	),
	packages,
	resolution,
	typeFiles: typeFiles.map((file) => ({
		path: relative(root, file.fileName),
		sha256: hash(file.fileName)
	})),
	externalTypeFiles: outside.map((file) => file.fileName),
	contracts: {
		weatherStrokeWidth: "size=12/strokeWidth=2.2",
		motionCallbacks: "concrete mouse/pointer events; rejects any",
		sortable: "id only; default ResizeObserver behavior"
	},
	diagnostics: diagnostics.map((item) => ({
		code: item.code,
		file: item.file ? relative(root, item.file.fileName) : null,
		message: ts.flattenDiagnosticMessageText(item.messageText, "\n")
	}))
};
const ok =
	!diagnostics.length &&
	!outside.length &&
	packages.every((pkg) => pkg.locked) &&
	ts.version === packages.find((pkg) => pkg.name === "typescript").version &&
	parsed.options.strict === true &&
	parsed.options.noImplicitAny !== false;
evidence.result = ok ? "PASS" : "FAIL";
if (output) {
	mkdirSync(dirname(output), { recursive: true });
	writeFileSync(output, JSON.stringify(evidence, null, 2) + "\n");
}
console.log(
	`Frontend environment ${evidence.result}: Node ${process.version}; TypeScript ${ts.version}; ${diagnostics.length} contract diagnostics; ${outside.length} external type files.`
);
if (diagnostics.length)
	console.error(
		ts.formatDiagnosticsWithColorAndContext(diagnostics, {
			getCanonicalFileName: (file) => file,
			getCurrentDirectory: () => root,
			getNewLine: () => "\n"
		})
	);
if (!ok) process.exitCode = 1;
