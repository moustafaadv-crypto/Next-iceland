import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, relative, resolve, win32 } from "node:path";

// Verified against pinned tauri-cli-v2.11.5/crates/tauri-bundler/src/bundle.rs
// and a real local NSIS compilation/extraction. Never edit the release/candidate.
export const payloadRule = Object.freeze({
  tauriCliVersion: "2.11.5",
  from: "__TAURI_BUNDLE_TYPE_VAR_UNK",
  to: "__TAURI_BUNDLE_TYPE_VAR_NSS",
  source: "https://github.com/tauri-apps/tauri/blob/tauri-cli-v2.11.5/crates/tauri-bundler/src/bundle.rs",
});
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export const payloadBaseName = path => win32.basename(path.replaceAll("/", "\\")).toLowerCase();
const occurrences = (bytes, value) => {
  const result = [];
  for (let at = bytes.indexOf(value); at !== -1; at = bytes.indexOf(value, at + 1)) result.push(at);
  return result;
};

function describe(path, root) {
  const bytes = readFileSync(path);
  let architecture = null, fileType = "non-PE";
  const mz = bytes.length >= 2 && bytes.readUInt16LE(0) === 0x5a4d;
  if (mz) {
    fileType = "invalid-PE";
    if (bytes.length >= 64) {
      const pe = bytes.readUInt32LE(0x3c);
      if (pe >= 64 && pe + 6 <= bytes.length && bytes.readUInt32LE(pe) === 0x4550) {
        fileType = "PE";
        architecture = ({ 0x14c: "x86", 0x8664: "x64", 0xaa64: "arm64" })[bytes.readUInt16LE(pe + 4)] ?? "unknown";
      }
    }
  }
  const name = basename(path), candidate = payloadBaseName(name) === "bloom-next.exe";
  const role = candidate ? "application-candidate" : payloadBaseName(name) === "microsoftedgewebview2setup.exe" ? "Microsoft-WebView2-bootstrapper" :
    payloadBaseName(name) === "uninstall.exe" ? "NSIS-uninstaller" : /\$pluginsdir/i.test(path) ? "NSIS-component" : "data-or-additional-file";
  return { path: resolve(path), relativePath: relative(root, path).replaceAll("\\", "/"), name,
    bytes: bytes.length, sha256: sha256(bytes), architecture, fileType, role,
    peEligible: mz || /\.(exe|dll|drv)$/i.test(name), candidate,
    candidateDecision: candidate ? "exact case-insensitive application basename" : "different basename" };
}

function inventory(root) {
  const files = [], errors = [];
  const walk = directory => {
    let names;
    try { names = readdirSync(directory).sort(); }
    catch (error) { errors.push({ path: directory, error: error.message }); return; }
    for (const name of names) {
      const path = join(directory, name);
      try {
        const stat = lstatSync(path);
        if (stat.isSymbolicLink()) throw new Error("Linked extraction entries are not supported.");
        if (stat.isDirectory()) walk(path);
        else if (stat.isFile()) files.push(describe(path, root));
        else throw new Error("Unsupported extraction entry type.");
      } catch (error) { errors.push({ path, relativePath: relative(root, path).replaceAll("\\", "/"), error: error.message }); }
    }
  };
  walk(root);
  return { files, errors };
}

function differenceSummary(expected, observed) {
  const ranges = [];
  let changedBytes = 0, start = -1;
  for (let i = 0; i < Math.max(expected.length, observed.length); i++) {
    if (expected[i] !== observed[i]) { changedBytes++; if (start === -1) start = i; }
    else if (start !== -1) { if (ranges.length < 64) ranges.push({ offset: start, bytes: i - start }); start = -1; }
  }
  if (start !== -1 && ranges.length < 64) ranges.push({ offset: start, bytes: Math.max(expected.length, observed.length) - start });
  return { changedBytes, expectedBytes: expected.length, observedBytes: observed.length, firstRanges: ranges };
}

export function inspectPayloadIdentity(application, extracted, tauriCliVersion, extraction = null) {
  const { files, errors } = inventory(extracted);
  const candidates = files.filter(file => file.candidate);
  const result = { formatVersion: 1, accepted: false, condition: null, observedTauriCliVersion: tauriCliVersion,
    workingDirectory: process.cwd(), extractionRoot: resolve(extracted),
    rule: payloadRule, extraction, files, inspectionErrors: errors, candidateCount: candidates.length,
    candidatePaths: candidates.map(file => file.relativePath), selectedPath: null, expectedRelease: null,
    expectedNsisSHA256: null, marker: null, rawReleaseBytesEqual: null, canonicalBytesEqual: false };
  const reject = condition => ({ ...result, condition });
  let release;
  try {
    result.expectedRelease = { ...describe(application, process.cwd()), role: "unbundled-release-reference", candidate: false,
      candidateDecision: "reference input, outside extracted inventory" };
    release = readFileSync(application);
  }
  catch (error) { result.inspectionErrors.push({ path: application, error: error.message }); return reject("EXPECTED_RELEASE_UNREADABLE"); }
  if (tauriCliVersion !== payloadRule.tauriCliVersion) return reject("UNREVIEWED_TAURI_CLI_VERSION");
  const from = Buffer.from(payloadRule.from), to = Buffer.from(payloadRule.to);
  const positions = occurrences(release, from), nsisPositions = occurrences(release, to);
  if (positions.length !== 1 || nsisPositions.length || from.length !== to.length) {
    result.marker = { originalMarkerCount: positions.length, existingNsisMarkerCount: nsisPositions.length };
    return reject("RELEASE_BUNDLE_MARKER_INVALID");
  }
  result.marker = { offset: positions[0], length: from.length, originalMarkerCount: 1, existingNsisMarkerCount: 0 };
  const expectedNsis = Buffer.from(release);
  to.copy(expectedNsis, positions[0]); // In-memory EXPECTED image only; no candidate normalization.
  result.expectedNsisSHA256 = sha256(expectedNsis);
  if (extraction && extraction.exitCode !== 0) return reject("EXTRACTION_FAILED");
  if (errors.length) return reject("EXTRACTION_INVENTORY_INCOMPLETE");
  if (!candidates.length) return reject("NO_APPLICATION_CANDIDATE");
  if (candidates.length !== 1) return reject("MULTIPLE_APPLICATION_CANDIDATES");
  result.selectedPath = candidates[0].path;
  let observed;
  try { observed = readFileSync(result.selectedPath); }
  catch (error) { result.inspectionErrors.push({ path: result.selectedPath, error: error.message }); return reject("CANDIDATE_UNREADABLE"); }
  result.rawReleaseBytesEqual = release.equals(observed);
  result.canonicalBytesEqual = expectedNsis.equals(observed);
  result.releaseVsCandidate = differenceSummary(release, observed);
  result.expectedNsisVsCandidate = differenceSummary(expectedNsis, observed);
  if (!result.canonicalBytesEqual || candidates[0].sha256 !== result.expectedNsisSHA256) return reject("NSIS_PAYLOAD_BYTES_MISMATCH");
  result.accepted = true;
  result.condition = "MATCHED_VERIFIED_NSIS_REPRESENTATION";
  return result;
}
