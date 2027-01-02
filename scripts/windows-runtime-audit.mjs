import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inspectPayloadIdentity } from "./nsis-payload-identity.mjs";

export const runtimeContract = Object.freeze({
  windows: "Windows 10 / Windows 11 desktop; WebView2 is a separate prerequisite",
  minimumWindowsMajor: 10,
  scope: "PE normal and delay imports; runtime LoadLibrary calls are not covered",
});
// Exact reviewed contracts, NOT a prefix exemption. New names/versions fail closed.
export const ucrtContracts = Object.freeze(["convert", "heap", "locale", "math", "runtime", "stdio", "string"]
  .map(part => `api-ms-win-crt-${part}-l1-1-0.dll`));
const apiSets = new Set([
  "api-ms-win-core-synch-l1-2-0.dll", "api-ms-win-core-winrt-l1-1-0.dll",
  "api-ms-win-shcore-scaling-l1-1-1.dll",
]);
// Windows inbox DLLs, not DLLs discovered on a developer machine or runner PATH.
// Sources and OS scope are documented in WINDOWS_RUNTIME_CLASSIFIER_AR.md.
const systemDlls = new Set(("advapi32 bcrypt bcryptprimitives cabinet combase comctl32 comdlg32 coremessaging crypt32 " +
  "cryptbase cryptnet cryptsp d2d1 dbghelp dnsapi dwmapi dxva2 gdi32 imm32 iphlpapi kernel32 kernelbase " +
  "mpr msi msimg32 msvcrt mswsock netapi32 normaliz ntdll ntmarta ole32 oleacc oleaut32 powrprof " +
  "profapi propsys psapi rpcrt4 secur32 setupapi shell32 shlwapi user32 userenv uxtheme version " +
  "wevtapi windowscodecs winhttp wininet winmm wintrust wlanapi ws2_32 wtsapi32").split(" ").map(n => n + ".dll"));

export function classifyImport(rawName, minimumWindowsMajor = 10) {
  if (minimumWindowsMajor !== 10) throw new Error("Only the reviewed Windows 10/11 runtime contract is supported.");
  if (typeof rawName !== "string") throw new Error("Import name must be a string.");
  const name = rawName.trim().toLowerCase();
  const result = (category, accepted, reason) => ({ name, category, accepted, reason });
  if (!/^[a-z0-9_.-]+\.dll$/.test(name)) return result("malformed", false, "Not a plain DLL/API Set module name.");
  if (/^(?:(?:vcruntime|msvcp|msvcr|concrt|vcomp|vccorlib|vcamp|atl)\d|mfc\d|mfcm\d)/.test(name) || name === "ucrtbased.dll") {
    return result("external-msvc-runtime", false, "Compiler-specific or debug runtime; no external VC++ prerequisite is approved.");
  }
  if (ucrtContracts.includes(name) || name === "ucrtbase.dll") {
    return result("windows-ucrt", true, "Reviewed UCRT contract/component provided by Windows 10/11; not proof of a VC++ Redistributable requirement.");
  }
  if (apiSets.has(name)) return result("windows-api-set", true, "Exact reviewed Windows API Set contract on the declared Windows 10/11 baseline.");
  if (systemDlls.has(name)) return result("windows-system", true, "Reviewed Windows inbox DLL on the declared Windows 10/11 baseline.");
  return result("unclassified", false, "Unreviewed module/contract/version; distribution blocked pending dependency review.");
}

// Read PE/COFF import directories directly. No binary is loaded or executed, and
// no localized dumpbin text or loose DLL regex is used to make the decision.
export function readPeImports(bytes) {
  const fail = message => { throw new Error(`Invalid/incomplete PE: ${message}`); };
  const range = (offset, size) => {
    if (!Number.isSafeInteger(offset) || offset < 0 || size < 0 || offset + size > bytes.length) fail("out-of-file range");
  };
  const u16 = o => { range(o, 2); return bytes.readUInt16LE(o); };
  const u32 = o => { range(o, 4); return bytes.readUInt32LE(o); };
  if (!Buffer.isBuffer(bytes) || bytes.length < 64 || u16(0) !== 0x5a4d) fail("DOS header");
  const pe = u32(0x3c);
  if (pe < 64 || u32(pe) !== 0x4550) fail("PE signature");
  const machineId = u16(pe + 4), sectionCount = u16(pe + 6), optionalSize = u16(pe + 20);
  const machine = ({ 0x14c: "x86", 0x8664: "x64" })[machineId];
  if (!machine || sectionCount < 1 || sectionCount > 96) fail("architecture/section count");
  const optional = pe + 24, magic = u16(optional);
  const is64 = magic === 0x20b;
  if ((!is64 && magic !== 0x10b) || is64 !== (machine === "x64")) fail("optional header architecture");
  range(optional, optionalSize);
  const directories = optional + (is64 ? 112 : 96);
  if (optionalSize < directories - optional) fail("short optional header");
  const directoryCount = u32(optional + (is64 ? 108 : 92));
  if (directoryCount > 16 || directories + directoryCount * 8 > optional + optionalSize) fail("data directories");
  const imageBase = is64 ? bytes.readBigUInt64LE(optional + 24) : BigInt(u32(optional + 28));
  const headersSize = u32(optional + 60), entryPoint = u32(optional + 16);
  if (headersSize > bytes.length) fail("header size");
  const sections = [];
  for (let i = 0; i < sectionCount; i++) {
    const offset = optional + optionalSize + i * 40;
    range(offset, 40);
    const section = { rva: u32(offset + 12), size: u32(offset + 16), file: u32(offset + 20), flags: u32(offset + 36) };
    range(section.file, section.size);
    sections.push(section);
  }
  const mapped = (rva, size = 1) => {
    if (!rva) fail("null RVA");
    if (rva < headersSize) { if (rva + size > headersSize) fail("header RVA"); range(rva, size); return rva; }
    const matches = sections.filter(s => rva >= s.rva && rva + size <= s.rva + s.size);
    if (matches.length !== 1) fail("unmapped/ambiguous RVA");
    const offset = matches[0].file + rva - matches[0].rva;
    range(offset, size);
    return offset;
  };
  const stringAt = rva => {
    const chars = [];
    for (let i = 0; i < 1024; i++) {
      const b = bytes[mapped(rva + i)];
      if (b === 0) { if (!chars.length) fail("empty import name"); return String.fromCharCode(...chars); }
      if (b < 0x20 || b > 0x7e) fail("non-ASCII import name");
      chars.push(b);
    }
    fail("unterminated import name");
  };
  const symbolsAt = rva => {
    if (!rva) fail("missing thunk table");
    const symbols = [], width = is64 ? 8 : 4;
    for (let i = 0; i < 65536; i++) {
      const offset = mapped(rva + i * width, width);
      const thunk = is64 ? bytes.readBigUInt64LE(offset) : BigInt(u32(offset));
      if (!thunk) { if (!symbols.length) fail("empty thunk table"); return symbols; }
      if (thunk & (is64 ? 0x8000000000000000n : 0x80000000n)) symbols.push(`#${thunk & 0xffffn}`);
      else {
        if (thunk > 0xffffffffn) fail("name RVA overflow/bound import without name table");
        mapped(Number(thunk), 2); // IMAGE_IMPORT_BY_NAME hint
        symbols.push(stringAt(Number(thunk) + 2));
      }
    }
    fail("unterminated thunk table");
  };
  const imports = [];
  for (const [index, kind, width] of [[1, "normal", 20], [13, "delay", 32]]) {
    if (index >= directoryCount) continue;
    const rva = u32(directories + index * 8), size = u32(directories + index * 8 + 4);
    if (!rva && !size) continue;
    if (!rva || size < width || size > 1024 * width) fail(`${kind} directory size`);
    let terminated = false;
    for (let at = 0; at + width <= size; at += width) {
      const offset = mapped(rva + at, width);
      if (bytes.subarray(offset, offset + width).every(b => b === 0)) { terminated = true; break; }
      let nameRva, thunkRva;
      if (kind === "normal") { nameRva = u32(offset + 12); thunkRva = u32(offset) || u32(offset + 16); }
      else {
        const attrs = u32(offset);
        if (attrs & ~1) fail("delay descriptor attributes");
        const address = value => {
          const relative = (attrs & 1) ? BigInt(value) : BigInt(value) - imageBase;
          if (relative <= 0n || relative > 0xffffffffn) fail("delay address");
          return Number(relative);
        };
        nameRva = address(u32(offset + 4)); thunkRva = address(u32(offset + 16));
      }
      const name = stringAt(nameRva);
      if (name !== name.trim()) fail("whitespace in PE module name");
      imports.push({ name, kind, symbols: symbolsAt(thunkRva) });
    }
    if (!terminated) fail(`unterminated ${kind} directory`);
  }
  const resourceOnly = !entryPoint && (u16(pe + 22) & 0x2000) !== 0 && !sections.some(s => s.flags & 0x20000000);
  if (!imports.length && !resourceOnly) fail("no import inventory in executable/code DLL");
  return { machine, machineId, imports, resourceOnly };
}

export function auditFiles(files) {
  if (!Array.isArray(files) || !files.length) throw new Error("No PE binaries to inspect.");
  const binaries = files.map(({ path, role = "representative", expectedMachine }) => {
    try {
      const bytes = readFileSync(path), pe = readPeImports(bytes);
      if (expectedMachine && pe.machine !== expectedMachine) throw new Error("Unexpected PE architecture.");
      const imports = pe.imports.map(item => ({ ...item, originalName: item.name, ...classifyImport(item.name) }));
      return { path: resolve(path), role, machine: pe.machine, sha256: createHash("sha256").update(bytes).digest("hex"),
        resourceOnly: pe.resourceOnly, imports, accepted: imports.every(item => item.accepted) };
    } catch (error) { return { path: resolve(path), role, accepted: false, error: error.message }; }
  });
  return { formatVersion: 1, runtimeContract, accepted: binaries.every(b => b.accepted), binaries };
}

export function auditBundle(application, installer, extracted, extraction = null) {
  const version = JSON.parse(readFileSync(new URL("../node_modules/@tauri-apps/cli/package.json", import.meta.url), "utf8")).version;
  const payloadIdentity = inspectPayloadIdentity(application, extracted, version, extraction);
  if (!payloadIdentity.accepted) return { formatVersion: 1, runtimeContract, accepted: false,
    error: `NSIS payload identity failed: ${payloadIdentity.condition}`, payloadIdentity };
  const shipped = payloadIdentity.files.filter(file => file.peEligible && file.path !== payloadIdentity.selectedPath);
  const audit = auditFiles([{ path: payloadIdentity.selectedPath, role: "application", expectedMachine: "x64" },
    { path: application, role: "unbundled-release", expectedMachine: "x64" },
    { path: installer, role: "nsis-installer", expectedMachine: "x86" },
    ...shipped.map(file => ({ path: file.path, role: "embedded-file" }))]);
  if ((audit.binaries[0].sha256 && audit.binaries[0].sha256 !== payloadIdentity.expectedNsisSHA256) ||
      (audit.binaries[1].sha256 && audit.binaries[1].sha256 !== payloadIdentity.expectedRelease.sha256)) {
    return { ...audit, accepted: false, error: "Application/reference bytes changed during the audit.", payloadIdentity };
  }
  return { ...audit, payloadIdentity };
}

export function runAuditCli(args) {
  const [mode, report, ...paths] = args;
  let result;
  try {
    if (mode === "--bundle" && (paths.length === 3 || paths.length === 4)) {
      const extraction = paths[3] ? JSON.parse(readFileSync(paths[3], "utf8")) : null;
      result = auditBundle(paths[0], paths[1], paths[2], extraction);
    }
    else if (mode === "--files" && paths.length) result = auditFiles(paths.map(path => ({ path })));
    else throw new Error("Usage: --bundle report.json release.exe setup.exe extracted-dir [extraction.json] | --files report.json PE...");
  } catch (error) { result = { formatVersion: 1, runtimeContract, accepted: false, error: error.message }; }
  if (!report) throw new Error("Audit report path is required.");
  writeFileSync(report, JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify({ accepted: result.accepted, report, blocked: result.binaries?.filter(b => !b.accepted).map(b => ({
    path: b.path, error: b.error, imports: b.imports?.filter(i => !i.accepted),
  })), error: result.error }));
  return result.accepted ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = runAuditCli(process.argv.slice(2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
