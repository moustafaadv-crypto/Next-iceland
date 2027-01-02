import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { auditBundle, auditFiles, classifyImport, readPeImports, ucrtContracts } from "./windows-runtime-audit.mjs";

// Small PE/COFF data fixtures, never executed. Both directory kinds and pointer
// widths exercise the same binary parser/classifier that the hosted CI invokes.
function peFixture(normal = ["KERNEL32.dll"], delay = [], x64 = true) {
  const b = Buffer.alloc(0x6000), pe = 0x80, optional = pe + 24;
  const dirs = optional + (x64 ? 112 : 96), section = optional + (x64 ? 240 : 224);
  b.writeUInt16LE(0x5a4d); b.writeUInt32LE(pe, 0x3c); b.writeUInt32LE(0x4550, pe);
  b.writeUInt16LE(x64 ? 0x8664 : 0x14c, pe + 4); b.writeUInt16LE(1, pe + 6);
  b.writeUInt16LE(x64 ? 240 : 224, pe + 20); b.writeUInt16LE(0x22, pe + 22);
  b.writeUInt16LE(x64 ? 0x20b : 0x10b, optional); b.writeUInt32LE(0x1000, optional + 16);
  if (x64) b.writeBigUInt64LE(0x140000000n, optional + 24); else b.writeUInt32LE(0x400000, optional + 28);
  b.writeUInt32LE(0x200, optional + 60); b.writeUInt32LE(16, optional + (x64 ? 108 : 92));
  b.writeUInt32LE(0x1000, section + 12); b.writeUInt32LE(b.length - 0x200, section + 16);
  b.writeUInt32LE(0x200, section + 20); b.writeUInt32LE(0x60000020, section + 36);
  const rva = offset => offset + 0xe00;
  let allocation = 0x1000;
  const putString = value => { const at = allocation; allocation += Buffer.byteLength(value) + 1; b.write(value, at, "ascii"); return rva(at); };
  const thunk = () => {
    allocation = (allocation + 7) & ~7;
    const at = allocation; allocation += 16;
    const hint = allocation; allocation += 2;
    putString("fixture_function");
    if (x64) b.writeBigUInt64LE(BigInt(rva(hint)), at); else b.writeUInt32LE(rva(hint), at);
    return rva(at);
  };
  for (const [names, index, start, width] of [[normal, 1, 0x200, 20], [delay, 13, 0x800, 32]]) {
    if (!names.length) continue;
    b.writeUInt32LE(rva(start), dirs + index * 8); b.writeUInt32LE((names.length + 1) * width, dirs + index * 8 + 4);
    names.forEach((name, i) => {
      const at = start + i * width, nameRva = putString(name), thunkRva = thunk();
      if (index === 1) { b.writeUInt32LE(thunkRva, at); b.writeUInt32LE(nameRva, at + 12); b.writeUInt32LE(thunkRva, at + 16); }
      else { b.writeUInt32LE(1, at); b.writeUInt32LE(nameRva, at + 4); b.writeUInt32LE(thunkRva, at + 12); b.writeUInt32LE(thunkRva, at + 16); }
    });
  }
  b.write("__TAURI_BUNDLE_TYPE_VAR_UNK", 0x5000, "ascii");
  return b;
}
function bundled(bytes) { const copy = Buffer.from(bytes); copy.write("NSS", 0x5018, "ascii"); return copy; }
const scratch = () => mkdtempSync(join(tmpdir(), "bloom-runtime-"));
function file(root, name, bytes) { const path = join(root, name); writeFileSync(path, bytes); return path; }

test("the seven exact Windows UCRT contracts and ucrtbase are OS components on the declared baseline", () => {
  for (const name of [...ucrtContracts, "ucrtbase.dll"]) {
    const decision = classifyImport(name);
    assert.equal(decision.category, "windows-ucrt"); assert.equal(decision.accepted, true);
    assert.match(decision.reason, /Windows 10\/11/);
  }
  assert.throws(() => classifyImport(ucrtContracts[0], 7), /reviewed Windows/);
});

test("the two inbox DLLs the window blur needs are accepted by exact name only", () => {
  for (const name of ["d2d1.dll", "CoreMessaging.dll"]) assert.equal(classifyImport(name).category, "windows-system");
  for (const name of ["d2d1_1.dll", "d3d11.dll", "CoreMessagingXP.dll", "Microsoft.UI.dll"])
    assert.equal(classifyImport(name).accepted, false);
});

test("API Set classification is exact, not api-ms-win or UCRT prefix acceptance", () => {
  assert.equal(classifyImport("api-ms-win-core-synch-l1-2-0.dll").category, "windows-api-set");
  for (const name of ["api-ms-win-unknown-l1-1-0.dll", "api-ms-win-crt-math-l9-1-0.dll", "ext-ms-unknown.dll"])
    assert.equal(classifyImport(name).accepted, false);
});

test("VCRUNTIME140 and variants remain blocked in normal and delay import tables", () => {
  const root = scratch();
  const path = file(root, "vc.exe", peFixture(["VCRUNTIME140.dll"], ["VCRUNTIME140_1.dll"]));
  const audit = auditFiles([{ path }]);
  assert.equal(audit.accepted, false);
  assert.deepEqual(audit.binaries[0].imports.map(i => [i.kind, i.category, i.accepted]), [
    ["normal", "external-msvc-runtime", false], ["delay", "external-msvc-runtime", false],
  ]);
});

test("MSVCP140 and related compiler/debug runtimes remain blocked", () => {
  const root = scratch();
  const path = file(root, "cpp.dll", peFixture(["MSVCP140.dll", "MSVCP140_1.dll", "concrt140.dll", "ucrtbased.dll"]));
  const audit = auditFiles([{ path }]);
  assert.equal(audit.accepted, false);
  assert.ok(audit.binaries[0].imports.every(i => i.category === "external-msvc-runtime" && !i.accepted));
});

test("mixed system/UCRT/runtime dependencies are recorded separately and fail the whole audit", () => {
  const root = scratch();
  const path = file(root, "mixed.exe", peFixture(["USER32.dll", ...ucrtContracts], ["MSVCP140.dll"]));
  const result = auditFiles([{ path }]);
  assert.equal(result.accepted, false);
  assert.equal(result.binaries[0].imports.filter(i => i.accepted).length, 8);
  assert.equal(result.binaries[0].imports.at(-1).kind, "delay");
});

test("unknown runtimes, path names and unknown API Set versions fail closed", () => {
  for (const name of ["mystery-runtime.dll", "libstdc++-6.dll", "python314.dll", "../kernel32.dll", "C:\\kernel32.dll", "", "kernel32.dll.exe"])
    assert.equal(classifyImport(name).accepted, false);
  assert.throws(() => classifyImport(null), /string/);
  assert.equal(classifyImport("MSVCRT.dll").category, "windows-system");
  const root = scratch(), path = file(root, "unknown.exe", peFixture(["KERNEL32.dll", "mystery-runtime.dll"]));
  const result = auditFiles([{ path }]);
  assert.equal(result.accepted, false);
  assert.equal(result.binaries[0].imports[1].category, "unclassified");
});

test("module casing and surrounding whitespace normalize without discarding path components", () => {
  assert.equal(classifyImport("  API-MS-WIN-CRT-HEAP-L1-1-0.DLL  ").name, ucrtContracts[1]);
  assert.equal(classifyImport("vCrUnTiMe140.DlL").accepted, false);
  assert.equal(classifyImport("  KERNEL32.DLL  ").accepted, true);
});

test("parser rejects malformed, truncated, missing, unterminated and unmapped import data", () => {
  const valid = peFixture();
  for (const data of [Buffer.from("scanner failed"), valid.subarray(0, 160), peFixture([], [])])
    assert.throws(() => readPeImports(data), /Invalid\/incomplete PE/);
  const dirs = 0x80 + 24 + 112;
  const missingTerminator = Buffer.from(valid); missingTerminator.writeUInt32LE(20, dirs + 12);
  assert.throws(() => readPeImports(missingTerminator), /unterminated normal/);
  const unmapped = Buffer.from(valid); unmapped.writeUInt32LE(0xfffffff0, 0x200 + 12);
  assert.throws(() => readPeImports(unmapped), /unmapped/);
  const missingThunk = Buffer.from(valid); missingThunk.writeUInt32LE(0, 0x200); missingThunk.writeUInt32LE(0, 0x210);
  assert.throws(() => readPeImports(missingThunk), /missing thunk/);
  const badDelay = peFixture([], ["KERNEL32.dll"]); badDelay.writeUInt32LE(2, 0x800);
  assert.throws(() => readPeImports(badDelay), /delay descriptor attributes/);
  assert.throws(() => readPeImports(peFixture([" KERNEL32.dll"])), /whitespace in PE module/);
});

test("x86 and x64 imports are distinguished, including normal versus delay symbols", () => {
  for (const x64 of [false, true]) {
    const pe = readPeImports(peFixture(["KERNEL32.dll"], [ucrtContracts[0]], x64));
    assert.equal(pe.machine, x64 ? "x64" : "x86");
    assert.deepEqual(pe.imports.map(i => i.kind), ["normal", "delay"]);
    assert.deepEqual(pe.imports[1].symbols, ["fixture_function"]);
  }
});

test("resource-only DLLs are distinguished from an incomplete executable inventory", () => {
  const root = scratch(), bytes = peFixture([], []);
  bytes.writeUInt16LE(0x2022, 0x80 + 22);
  bytes.writeUInt32LE(0, 0x80 + 24 + 16);
  bytes.writeUInt32LE(0x40000040, 0x80 + 24 + 240 + 36);
  const path = file(root, "resources.dll", bytes);
  const result = auditFiles([{ path }]);
  assert.equal(result.accepted, true);
  assert.equal(result.binaries[0].resourceOnly, true);
  assert.deepEqual(result.binaries[0].imports, []);
  assert.equal(auditFiles([{ path, expectedMachine: "x86" }]).accepted, false);
});

test("all bundle PEs, including embedded DLLs/bootstrapper, participate in the result", () => {
  const root = scratch(), extracted = join(root, "extracted"); mkdirSync(extracted);
  const appBytes = peFixture(["USER32.dll", ...ucrtContracts]);
  const app = file(root, "application.exe", appBytes), installer = file(root, "setup.exe", peFixture(["KERNEL32.dll"], [], false));
  file(extracted, "bloom-next.exe", bundled(appBytes));
  file(extracted, "MicrosoftEdgeWebview2Setup.exe", peFixture(["WINHTTP.dll"], [], false));
  const approved = auditBundle(app, installer, extracted);
  assert.equal(approved.accepted, true);
  assert.equal(approved.binaries[0].path, join(extracted, "bloom-next.exe"));
  assert.equal(approved.binaries[0].sha256, approved.payloadIdentity.expectedNsisSHA256);
  assert.equal(approved.binaries[1].role, "unbundled-release");
  assert.equal(approved.binaries[1].sha256, approved.payloadIdentity.expectedRelease.sha256);
  file(extracted, "plugin.dll", peFixture(["MSVCP140.dll"], [], false));
  const audit = auditBundle(app, installer, extracted);
  assert.equal(audit.accepted, false);
  assert.equal(audit.binaries.length, 5);
  assert.ok(audit.binaries.some(b => b.path.endsWith("plugin.dll") && !b.accepted));
  writeFileSync(join(extracted, "bloom-next.exe"), peFixture(["KERNEL32.dll"]));
  const mismatch = auditBundle(app, installer, extracted);
  assert.equal(mismatch.accepted, false);
  assert.equal(mismatch.payloadIdentity.condition, "NSIS_PAYLOAD_BYTES_MISMATCH");
});

test("CLI uses the real scanner, saves evidence and returns CI failure for an external runtime", () => {
  const root = scratch(), report = join(root, "audit.json");
  const cli = fileURLToPath(new URL("windows-runtime-audit.mjs", import.meta.url));
  const good = file(root, "good.exe", peFixture(ucrtContracts));
  const bad = file(root, "bad.exe", peFixture(["VCRUNTIME140.dll"]));
  execFileSync(process.execPath, [cli, "--files", report, good]);
  const child = spawnSync(process.execPath, [cli, "--files", report, good, bad], { encoding: "utf8" });
  assert.equal(child.status, 1);
  const audit = JSON.parse(readFileSync(report, "utf8"));
  assert.equal(audit.accepted, false); assert.equal(audit.binaries.length, 2);
  assert.equal(audit.binaries[1].imports[0].category, "external-msvc-runtime");
  const invalid = spawnSync(process.execPath, [cli, "--files", report, join(root, "missing.exe")]);
  assert.equal(invalid.status, 1);
  assert.equal(JSON.parse(readFileSync(report, "utf8")).accepted, false);
});
