// Read-only preflight: no index refresh, network, writes, staging or publication.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
const root = fs.realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."));
const canonical = "E:\\Mine\\Work\\Projects\\Next Project\\bloom-next";
const option = (name) =>
	process.argv
		.slice(2)
		.find((s) => s.startsWith("--" + name + "="))
		?.slice(name.length + 3);
const git = (...args) =>
	execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
		encoding: "utf8",
		env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" }
	}).trim();
const required = [
	"AGENTS.md",
	"HANDOFF.md",
	"BLOOM_NEXT_DESIGN_SYSTEM.md",
	"src/design-system/foundation.css",
	"src/design-system/controls.tsx",
	"src/design-system/tokens.css",
	"scripts/design-system-v23.test.mjs",
	"scripts/settings-v2-inventory.json"
];
const files = required.map((name) => ({
	name,
	exists: fs.existsSync(path.join(root, name)),
	sha256: fs.existsSync(path.join(root, name))
		? createHash("sha256")
				.update(fs.readFileSync(path.join(root, name)))
				.digest("hex")
		: null
}));
const head = git("rev-parse", "HEAD"),
	branch = git("branch", "--show-current");
const checks = {
	canonicalPath: root.toLowerCase() === canonical.toLowerCase(),
	branch: branch === (option("expected-branch") || "ci/windows-foundation"),
	head: !option("expected-head") || head === option("expected-head"),
	requiredFiles: files.every((f) => f.exists)
};
console.log(
	JSON.stringify(
		{
			canonical: root,
			reference: "E:\\Mine\\Work\\Projects\\Custom Island\\bloom-next (READ-ONLY)",
			branch,
			head,
			expectedHead:
				option("expected-head") || "Inspect against the session-approved source identity",
			remotes: git("remote", "-v"),
			localChanges: git("status", "--short"),
			stagedChanges: git("diff", "--cached", "--name-only"),
			checks,
			files
		},
		null,
		2
	)
);
if (Object.values(checks).some((ok) => !ok)) process.exitCode = 1;
