import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { assertCleanSource, inspectSource } from "./installer-source-integrity.mjs";

const source = fileURLToPath(new URL("../", import.meta.url));
const attributes = join(source, ".gitattributes");
const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { stdio: ["ignore", "pipe", "pipe"] });
// Independent object store/index; no fixture commits, resets or cleanup commands.
// Retained in TEMP for inspection. Only this disposable clone is mutated.
function fixture() {
  const root = join(mkdtempSync(join(tmpdir(), "bloom-integrity-")), "checkout");
  execFileSync("git", ["-c", "core.autocrlf=true", "-c", `core.attributesFile=${attributes}`,
    "clone", "--no-hardlinks", "--single-branch", source, root], { stdio: ["ignore", "pipe", "pipe"] });
  return root;
}

test("clean Windows checkout uses the exact LF manifest bytes; guard leaves its index alone", () => {
  const root = fixture();
  const before = readFileSync(join(root, ".git/index"));
  const snapshot = inspectSource(root);
  assert.equal(snapshot.commit, git(root, "rev-parse", "HEAD").toString().trim());
  assert.equal(snapshot.statusPorcelainV1ZBase64, "");
  assert.deepEqual(snapshot.changes, []);
  assert.equal(snapshot.cargoManifest.byteIdentical, true);
  assert.equal(snapshot.cargoManifest.working.crlf, 0);
  assert.doesNotThrow(() => assertCleanSource(snapshot));
  assert.deepEqual(readFileSync(join(root, ".git/index")), before);
  // Tauri's LF serialization must stay clean even when it changes mtime.
  const manifest = join(root, "src-tauri/Cargo.toml");
  writeFileSync(manifest, readFileSync(manifest));
  assert.doesNotThrow(() => assertCleanSource(inspectSource(root)));
});

test("guard rejects tracked edits, staged additions/renames, deletions and Unicode untracked paths", () => {
  const root = fixture();
  appendFileSync(join(root, "src-tauri/Cargo.toml"), "\n# Deliberately dirty disposable fixture\n");
  renameSync(join(root, "package.json"), join(root, "package renamed.json"));
  writeFileSync(join(root, "staged.txt"), "fixture\n");
  git(root, "add", "--", "package.json", "package renamed.json", "staged.txt");
  unlinkSync(join(root, "LICENSE"));
  mkdirSync(join(root, "untracked directory"));
  const untracked = "untracked directory/تجربة file.txt";
  writeFileSync(join(root, untracked), "fixture\n");
  const indexBefore = readFileSync(join(root, ".git/index"));
  const snapshot = inspectSource(root);
  assert.equal(snapshot.cargoManifest.byteIdentical, false);
  assert.ok(snapshot.changes.some(c => c.path === "src-tauri/Cargo.toml" && c.worktree === "M"));
  assert.ok(snapshot.changes.some(c => c.path === "LICENSE" && c.worktree === "D"));
  assert.ok(snapshot.changes.some(c => c.path === "staged.txt" && c.index === "A"));
  assert.ok(snapshot.changes.some(c => c.path === "package renamed.json" && c.index === "R" && c.originalPath === "package.json"));
  assert.ok(snapshot.changes.some(c => c.path === untracked && c.index === "?"));
  assert.ok(snapshot.untracked.includes(untracked));
  assert.ok(snapshot.diffNameStatusZ.includes("src-tauri/Cargo.toml"));
  assert.ok(snapshot.cachedNameStatusZ.includes("package renamed.json"));
  assert.equal(Buffer.from(snapshot.statusPorcelainV1ZBase64, "base64").at(-1), 0);
  assert.throws(() => assertCleanSource(snapshot), /clean committed checkout/);
  assert.deepEqual(readFileSync(join(root, ".git/index")), indexBefore);
  assert.ok(readFileSync(join(root, untracked)).length);
});

test("guard records a deleted manifest and refuses a child directory or Git failure", () => {
  const root = fixture();
  assert.throws(() => inspectSource(join(root, "src-tauri")), /exact checkout root/);
  unlinkSync(join(root, "src-tauri/Cargo.toml"));
  const snapshot = inspectSource(root);
  assert.equal(snapshot.cargoManifest.working, null);
  assert.ok(snapshot.changes.some(c => c.path === "src-tauri/Cargo.toml" && c.worktree === "D"));
  assert.throws(() => assertCleanSource(snapshot), /clean committed checkout/);
  assert.throws(() => inspectSource(mkdtempSync(join(tmpdir(), "bloom-not-git-"))));
});
