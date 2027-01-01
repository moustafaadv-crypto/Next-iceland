import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const base = JSON.parse(read("src-tauri/tauri.conf.json"));
const overlay = JSON.parse(read("src-tauri/tauri.installer.conf.json"));
const hooks = read("src-tauri/windows/next-installer-hooks.nsh");

test("installer opt-in cannot change runtime identity, windows, updater or data paths", () => {
  assert.deepEqual(Object.keys(overlay).sort(), ["$schema", "bundle", "mainBinaryName"]);
  assert.equal(base.productName, "Bloom Next");
  assert.equal(base.identifier, "com.bloomcustom.next");
  assert.equal(base.bundle.active, false);
  assert.equal(overlay.mainBinaryName, "bloom-next");
  assert.equal(overlay.bundle.active, true);
  assert.deepEqual(overlay.bundle.targets, ["nsis"]);
  assert.equal(overlay.bundle.publisher, "Bloom Next");
  assert.equal(overlay.bundle.createUpdaterArtifacts, false);
  assert.equal(base.plugins.updater.active, false);
  assert.deepEqual(base.plugins.updater.endpoints, []);
  assert.deepEqual(Object.keys(overlay.bundle).sort(), ["active", "createUpdaterArtifacts", "publisher", "targets", "windows"]);
  assert.equal(base.bundle.resources, undefined, "no unaudited DLL/resource payload");
  assert.equal(base.bundle.externalBin, undefined);
  assert.equal(base.bundle.fileAssociations, undefined);
  assert.match(read("src-tauri/Cargo.toml"), /\[\[bin\]\]\s+name = "bloom-next"/);
  for (const window of base.app.windows) assert.equal(window.dataDirectory, undefined);
});

test("NSIS uses a separate per-user identity, no signing, and no downgrades", () => {
  const windows = overlay.bundle.windows;
  assert.deepEqual(Object.keys(windows).sort(), ["allowDowngrades", "nsis", "webviewInstallMode"]);
  assert.equal(windows.allowDowngrades, false);
  assert.deepEqual(windows.webviewInstallMode, { type: "embedBootstrapper", silent: false });
  assert.deepEqual(windows.nsis, {
    installMode: "currentUser", startMenuFolder: "Bloom Next", languages: ["English"],
    installerHooks: "windows/next-installer-hooks.nsh",
  });
  // NSIS uninstall detection is based on productName, not only the bundle ID.
  for (const legacy of [{ name: "Bloom Custom", id: "com.bloomcustom.desktop" }, { name: "bloom", id: "com.sehaz.bloom" }]) {
    assert.notEqual(base.productName.toLowerCase(), legacy.name.toLowerCase());
    assert.notEqual(base.identifier.toLowerCase(), legacy.id.toLowerCase());
  }
});

test("finish-page launch is ticked and silent launch and alternate directories are rejected", () => {
  // The owner asked for it ticked (2026-12-29); /R stays refused below.
  assert.doesNotMatch(hooks, /^\s*!define MUI_FINISHPAGE_RUN_NOTCHECKED/m);
  assert.match(hooks, /^!macro NSIS_HOOK_PREINSTALL\s*$/m);
  assert.match(hooks, /GetFullPathName \$1 "\$LOCALAPPDATA\\Bloom Next"/);
  assert.match(hooks, /\$0 != \$1[\s\S]*?Abort/);
  assert.match(hooks, /GetFileAttributesW[\s\S]*?0x400[\s\S]*?Abort/);
  assert.match(hooks, /\$\{FileExists\} "\$INSTDIR\\bloom\.exe"[\s\S]*?Abort/);
  assert.match(hooks, /!macro NSIS_HOOK_PREUNINSTALL\s+!insertmacro BLOOM_NEXT_CHECK_DIRECTORY/);
  assert.match(hooks, /\$\{GetOptions\} \$CMDLINE "\/R" \$0[\s\S]*?IfNot[\s\S]*?Abort/);
  assert.doesNotMatch(hooks, /^\s*(Exec|ExecWait|Delete|DeleteReg|WriteReg|RMDir|KillProc)/m);
});

test("Next keeps explicit autostart identity and shared desktop ownership", () => {
  const main = read("src-tauri/src/main.rs");
  assert.match(main, /tauri_plugin_autostart::Builder::new\(\)\s*\.app_name\(runtime_identity::APP_NAME\)/);
  assert.doesNotMatch(main, /\.autolaunch\(\)\.enable\(/);
  const identity = read("src-tauri/src/runtime_identity.rs");
  // Approved 2027-01-01: put back after an upgrade, only for a saved choice of on.
  assert.equal(identity.split(".enable()").length - 1, 1);
  assert.match(identity, /Some\("true"\) if !registered && !blocked => AutostartStep::Enable/);
  assert.equal(identity.split("=> AutostartStep::Enable").length - 1, 1);
  assert.match(identity, /APP_NAME: &str = "Bloom Next"/);
  assert.match(identity, /DESKTOP_MUTEX: &str = "BloomSingleInstance"/);
});

test("installer helper gates hosted clean exact-commit builds and fails on dynamic CRT imports", () => {
  const script = read(".github/ci/windows-installer.ps1");
  for (const guard of ["RUNNER_ENVIRONMENT", "GITHUB_REPOSITORY", "GITHUB_REF", "BLOOM_VALIDATION_RESULT", "GITHUB_SHA"])
    assert.ok(script.indexOf(guard) < script.indexOf("& bun run tauri build"));
  assert.match(script, /\$env:RUSTFLAGS = '-C target-feature=\+crt-static'/);
  assert.match(script, /--bundles nsis -- --locked/);
  assert.match(script, /Assert-PeMachine \$exe 0x8664/);
  assert.match(script, /windows-runtime-audit\.mjs'\) --bundle \$runtimeReportPath \$exe \$installers\[0\]\.FullName \$extracted \$extractionPath/);
  assert.match(script, /Runtime import or payload identity audit failed/);
  assert.ok(script.indexOf("Runtime import or payload identity audit failed") < script.indexOf("Copy-Item"));
  assert.match(script, /executableSHA256 = \$payloadSHA/);
  assert.match(script, /releaseExecutableSHA256 = \$releaseSHA/);
  assert.match(script, /\$payloadSHA -ne \$runtimeReport\.payloadIdentity\.expectedNsisSHA256/);
  assert.match(script, /Packaged Setup does not match the statically inspected archive/);
  assert.match(script, /& \$sevenZip x -y/);
  assert.match(script, /runtimeAudit = \$runtimeReport/);
  assert.doesNotMatch(script, /\^api-ms-win-crt-/);
  assert.match(script, /SHA256SUMS\.txt/);
  assert.match(script, /sourceCommit = \$commit/);
  assert.match(script, /finally[\s\S]*?\$env:RUSTFLAGS = \$previousRustflags/);
});
