import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const splitNul = buffer => buffer.toString("utf8").split("\0").filter(Boolean);
const sha256 = buffer => createHash("sha256").update(buffer).digest("hex");
const pathKey = path => process.platform === "win32" ? path.toLowerCase() : path;

export function inspectSource(root) {
  root = realpathSync(root);
  const git = (...args) => execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
    stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024,
  });
  const top = realpathSync(git("rev-parse", "--show-toplevel").toString().trim());
  if (pathKey(top) !== pathKey(root)) throw new Error("Integrity guard must inspect the exact checkout root.");
  const status = git("status", "--porcelain=v1", "-z", "--untracked-files=all");
  const records = splitNul(status);
  const changes = [];
  for (let i = 0; i < records.length; i++) {
    const record = records[i];
    const change = { index: record[0], worktree: record[1], path: record.slice(3) };
    if (/[RC]/.test(record.slice(0, 2))) change.originalPath = records[++i];
    changes.push(change);
  }
  const manifestPath = "src-tauri/Cargo.toml";
  const committed = git("show", `HEAD:${manifestPath}`);
  let working;
  try { working = readFileSync(join(root, manifestPath)); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const endings = bytes => ({ bytes: bytes.length,
    crlf: (bytes.toString().match(/\r\n/g) ?? []).length,
    bareLf: (bytes.toString().match(/(?<!\r)\n/g) ?? []).length });
  return {
    formatVersion: 1, capturedUtc: new Date().toISOString(), root, top,
    gitDirectory: git("rev-parse", "--absolute-git-dir").toString().trim(),
    commit: git("rev-parse", "HEAD").toString().trim(),
    // Preserve the exact machine-readable command output, including NULs.
    statusPorcelainV1ZBase64: status.toString("base64"), changes,
    diffNameStatusZ: splitNul(git("diff", "--no-ext-diff", "--name-status", "-z")),
    cachedNameStatusZ: splitNul(git("diff", "--cached", "--no-ext-diff", "--name-status", "-z")),
    untracked: splitNul(git("ls-files", "--others", "--exclude-standard", "-z")),
    cargoManifest: {
      committed: { ...endings(committed), sha256: sha256(committed) },
      working: working ? { ...endings(working), sha256: sha256(working) } : null,
      byteIdentical: working ? committed.equals(working) : false,
      eol: git("ls-files", "--eol", "--", manifestPath).toString().trim(),
      attributes: splitNul(git("check-attr", "-z", "text", "eol", "--", manifestPath)),
    },
  };
}

export function assertCleanSource(snapshot) {
  if (snapshot.statusPorcelainV1ZBase64 !== "") {
    throw new Error(`Installer requires a clean committed checkout: ${JSON.stringify(snapshot.changes)}`);
  }
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === thisFile) {
  try {
    const [checkpoint, mode] = process.argv.slice(2);
    if (!/^[a-z0-9-]+$/.test(checkpoint ?? "") || (mode && mode !== "--check")) {
      throw new Error("Usage: node scripts/installer-source-integrity.mjs <checkpoint> [--check]");
    }
    const root = resolve(dirname(thisFile), "..");
    const snapshot = { checkpoint, ...inspectSource(root) };
    const directory = join(root, "logs/windows-ci/source-integrity");
    mkdirSync(directory, { recursive: true });
    const destination = join(directory, `${checkpoint}.json`);
    writeFileSync(destination, JSON.stringify(snapshot, null, 2) + "\n");
    console.log(`Source integrity (${checkpoint}): ${JSON.stringify(snapshot.changes)}; report: ${destination}`);
    if (mode === "--check") assertCleanSource(snapshot);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
