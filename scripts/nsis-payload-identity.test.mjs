import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { inspectPayloadIdentity, payloadBaseName } from "./nsis-payload-identity.mjs";

const hash = b => createHash("sha256").update(b).digest("hex");
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "bloom-payload-")), extracted = join(root, "extracted");
  mkdirSync(extracted);
  const release = Buffer.alloc(512);
  release.writeUInt16LE(0x5a4d); release.writeUInt32LE(64, 0x3c); release.writeUInt32LE(0x4550, 64); release.writeUInt16LE(0x8664, 68);
  release.write("__TAURI_BUNDLE_TYPE_VAR_UNK", 128, "ascii");
  const packaged = Buffer.from(release); packaged.write("NSS", 152, "ascii");
  const application = join(root, "release.exe"); writeFileSync(application, release);
  return { root, extracted, application, release, packaged };
}
const inspect = f => inspectPayloadIdentity(f.application, f.extracted, "2.11.5");

test("zero candidates fails with expected release/canonical hashes and a precise condition", () => {
  const f = fixture(), report = inspect(f);
  assert.equal(report.accepted, false); assert.equal(report.condition, "NO_APPLICATION_CANDIDATE");
  assert.equal(report.candidateCount, 0); assert.equal(report.expectedRelease.sha256, hash(f.release));
  assert.equal(report.expectedNsisSHA256, hash(f.packaged));
});

test("one NSIS representation matches every byte and does not modify either input", () => {
  const f = fixture(), candidate = join(f.extracted, "bloom-next.exe"); writeFileSync(candidate, f.packaged);
  const report = inspect(f);
  assert.equal(report.accepted, true); assert.equal(report.condition, "MATCHED_VERIFIED_NSIS_REPRESENTATION");
  assert.equal(report.candidateCount, 1); assert.equal(report.rawReleaseBytesEqual, false);
  assert.equal(report.canonicalBytesEqual, true); assert.equal(report.releaseVsCandidate.changedBytes, 3);
  assert.equal(report.expectedNsisVsCandidate.changedBytes, 0); assert.equal(report.expectedNsisSHA256, hash(f.packaged));
  assert.deepEqual(readFileSync(f.application), f.release); assert.deepEqual(readFileSync(candidate), f.packaged);
});

test("multiple candidates fail even when one or both have the expected hash", () => {
  const f = fixture(); mkdirSync(join(f.extracted, "other"));
  writeFileSync(join(f.extracted, "bloom-next.exe"), f.packaged);
  writeFileSync(join(f.extracted, "other/BLOOM-NEXT.EXE"), f.packaged);
  const report = inspect(f);
  assert.equal(report.accepted, false); assert.equal(report.condition, "MULTIPLE_APPLICATION_CANDIDATES");
  assert.equal(report.candidateCount, 2); assert.equal(report.selectedPath, null);
  assert.ok(report.files.every(file => file.sha256 === hash(f.packaged)));
});

test("a single changed byte outside the documented marker remains blocked", () => {
  const f = fixture(), changed = Buffer.from(f.packaged); changed[400] ^= 1;
  writeFileSync(join(f.extracted, "bloom-next.exe"), changed);
  const report = inspect(f);
  assert.equal(report.accepted, false); assert.equal(report.condition, "NSIS_PAYLOAD_BYTES_MISMATCH");
  assert.equal(report.expectedNsisVsCandidate.changedBytes, 1);
  assert.deepEqual(report.expectedNsisVsCandidate.firstRanges, [{ offset: 400, bytes: 1 }]);
  assert.notEqual(report.files[0].sha256, report.expectedNsisSHA256);
});

test("truncation/appended bytes and an unchanged UNK release are not accepted", () => {
  for (const variation of [f => f.packaged.subarray(0, 500), f => Buffer.concat([f.packaged, Buffer.from([1])]), f => f.release]) {
    const f = fixture(); writeFileSync(join(f.extracted, "bloom-next.exe"), variation(f));
    const report = inspect(f);
    assert.equal(report.accepted, false); assert.equal(report.condition, "NSIS_PAYLOAD_BYTES_MISMATCH");
  }
});

test("unreviewed CLI versions and absent/ambiguous release markers fail closed", () => {
  const f = fixture(); writeFileSync(join(f.extracted, "bloom-next.exe"), f.packaged);
  assert.equal(inspectPayloadIdentity(f.application, f.extracted, "2.11.6").condition, "UNREVIEWED_TAURI_CLI_VERSION");
  for (const bytes of [Buffer.alloc(512), f.packaged, Buffer.concat([f.release, Buffer.from("__TAURI_BUNDLE_TYPE_VAR_UNK")])]) {
    writeFileSync(f.application, bytes);
    const report = inspect(f);
    assert.equal(report.accepted, false); assert.equal(report.condition, "RELEASE_BUNDLE_MARKER_INVALID");
  }
});

test("Unicode parent paths and Windows separators/case retain unambiguous candidate selection", () => {
  assert.equal(payloadBaseName("C:\\مشروع\\مرحلة\\BLOOM-NEXT.EXE"), "bloom-next.exe");
  assert.equal(payloadBaseName("//server/share/Unicode Ω/bloom-next.exe"), "bloom-next.exe");
  const f = fixture(), directory = join(f.extracted, "تجربة Ω"); mkdirSync(directory);
  writeFileSync(join(directory, "BLOOM-NEXT.EXE"), f.packaged);
  const report = inspect(f);
  assert.equal(report.accepted, true); assert.equal(report.candidateCount, 1);
  assert.equal(report.files[0].relativePath, "تجربة Ω/BLOOM-NEXT.EXE");
});

test("inventory records every extracted file, size/hash/type/architecture/role and selection decision", () => {
  const f = fixture(); mkdirSync(join(f.extracted, "$PLUGINSDIR")); mkdirSync(join(f.extracted, "$TEMP"));
  writeFileSync(join(f.extracted, "bloom-next.exe"), f.packaged);
  for (const name of ["uninstall.exe", "$PLUGINSDIR/System.dll", "$PLUGINSDIR/nsDialogs.dll", "$PLUGINSDIR/StartMenu.dll", "$PLUGINSDIR/nsis_tauri_utils.dll", "$TEMP/MicrosoftEdgeWebview2Setup.exe"]) {
    const bytes = Buffer.from(f.release); bytes.writeUInt16LE(0x14c, 68); writeFileSync(join(f.extracted, name), bytes);
  }
  writeFileSync(join(f.extracted, "$PLUGINSDIR/modern-wizard.bmp"), "BMfixture");
  const report = inspect(f);
  assert.equal(report.accepted, true); assert.equal(report.files.length, 8); assert.equal(report.candidateCount, 1);
  for (const file of report.files) { assert.match(file.sha256, /^[a-f0-9]{64}$/); assert.ok(file.bytes > 0); assert.ok(file.role && file.candidateDecision && file.name && file.relativePath); }
  assert.equal(report.files.find(f => f.name === "modern-wizard.bmp").fileType, "non-PE");
  assert.equal(report.files.find(f => f.name === "System.dll").architecture, "x86");
});

test("failed or incomplete extraction cannot pass even with a valid candidate", () => {
  const f = fixture(); writeFileSync(join(f.extracted, "bloom-next.exe"), f.packaged);
  const extraction = { tool: "7z", version: "26.06", exitCode: 2, outputDirectory: f.extracted };
  const report = inspectPayloadIdentity(f.application, f.extracted, "2.11.5", extraction);
  assert.equal(report.accepted, false); assert.equal(report.condition, "EXTRACTION_FAILED");
  assert.equal(report.extraction.exitCode, 2); assert.equal(report.candidateCount, 1);
  const missing = inspectPayloadIdentity(f.application, join(f.root, "missing"), "2.11.5");
  assert.equal(missing.condition, "EXTRACTION_INVENTORY_INCOMPLETE"); assert.ok(missing.inspectionErrors.length);
});

test("CLI failure retains expected and observed hashes, count and exact failed condition independently of an installer artifact", () => {
  const f = fixture(), changed = Buffer.from(f.packaged); changed[350] ^= 1;
  writeFileSync(join(f.extracted, "bloom-next.exe"), changed);
  const reportPath = join(f.root, "runtime-audit.json");
  const cli = fileURLToPath(new URL("windows-runtime-audit.mjs", import.meta.url));
  const child = spawnSync(process.execPath, [cli, "--bundle", reportPath, f.application, join(f.root, "not-executed-setup.exe"), f.extracted]);
  assert.equal(child.status, 1);
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  assert.equal(report.accepted, false); assert.equal(report.payloadIdentity.condition, "NSIS_PAYLOAD_BYTES_MISMATCH");
  assert.equal(report.payloadIdentity.candidateCount, 1); assert.equal(report.payloadIdentity.expectedRelease.sha256, hash(f.release));
  assert.equal(report.payloadIdentity.expectedNsisSHA256, hash(f.packaged)); assert.equal(report.payloadIdentity.files[0].sha256, hash(changed));
});
