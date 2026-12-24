import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("installer waits for validation on the approved branch with read-only permissions", () => {
  const workflow = Bun.YAML.parse(read(".github/workflows/bloom-next-windows-ci.yml")) as any;
  expect(workflow.on.push.branches).toEqual(["ci/windows-foundation", "investigation/p0-recovery", "investigation/p0-startup-exit"]);
  expect(Object.keys(workflow.on).sort()).toEqual(["push", "workflow_dispatch"]);
  expect(workflow.permissions).toEqual({ contents: "read" });
  expect(workflow.jobs.build.needs).toBe("validate");
  expect(workflow.jobs.validate["runs-on"]).toBe("windows-2022");
  expect(workflow.jobs.build["runs-on"]).toBe("windows-2022");
  expect(workflow.jobs.validate.steps.some((step: any) => step.run?.includes("-Phase Validate -RequireCleanCheckout"))).toBe(true);
  expect(workflow.jobs.build.steps.some((step: any) => step.run === "./.github/ci/windows-installer.ps1")).toBe(true);
  for (const job of Object.values(workflow.jobs) as any[]) {
    if (job.needs === "build") {
      expect(job.permissions).toEqual({ contents: "read", actions: "read" });
      expect(job["timeout-minutes"]).toBe(15);
      expect(job.steps.some((step: any) => step.run === "./scripts/p0-guest-preflight.ps1")).toBe(true);
      continue;
    }
    const install = job.steps.find((step: any) => step.run?.includes("bun install"));
    expect(install.env.BUN_TMPDIR).toBe("${{ runner.temp }}/bloom-next-bun-tmp");
    expect(install.run).toContain("[IO.Path]::GetFullPath");
    expect(install.run).toContain("--frozen-lockfile --ignore-scripts");
    for (const step of job.steps) {
      if (step.uses) expect(step.uses).toMatch(/@[a-f0-9]{40}$/);
      if (step.uses?.startsWith("actions/upload-artifact@")) expect(step.with["retention-days"]).toBe(7);
    }
  }
  const upload = workflow.jobs.build.steps.find((step: any) => step.with?.path === "logs/windows-ci/installer/package/*");
  expect(upload.if).toBe("${{ success() }}");
  expect(upload.with.name).toContain("Bloom-Next-Windows-x64-NSIS-${{ github.sha }}");
  expect(upload.with["if-no-files-found"]).toBe("error");
});

test("all workflows parse and contain no active release or deployment path", () => {
  const directory = new URL("../.github/workflows/", import.meta.url);
  for (const file of readdirSync(directory).filter(file => /\.ya?ml$/.test(file))) {
    const source = read(`.github/workflows/${file}`);
    const workflow = Bun.YAML.parse(source) as any;
    expect(workflow.jobs).toBeDefined();
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(source).not.toMatch(/secrets\.|contents:\s*write|gh release|action-gh-release|tauri-action|workflow_run|pull_request_target|environment:/);
  }
  const legacy = Bun.YAML.parse(read(".github/workflows/build-custom-installer.yml")) as any;
  expect(legacy.jobs["windows-installer"].if).toBe("${{ false }}");
});
