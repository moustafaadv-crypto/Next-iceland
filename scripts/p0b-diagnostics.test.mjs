import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const code=read('src-tauri/src/p0b_diagnostics.rs');
test('diagnostic producers are bounded and contain no payload or IO path',()=>{
 const producer=code.slice(code.indexOf('pub fn begin('),code.indexOf('// Called once during setup'));
 assert.doesNotMatch(producer,/format!|Vec|String|\.lock\(|\.try_lock\(|spawn|metadata\(|record\("|std::env|std::fs|\.wait\(|while |loop\s*\{/);
 assert.match(code,/const CAP: usize = 256/);assert.match(code,/const MAP_BYTES: usize = 32768/);
 assert.match(code,/const OBSERVE_MS: u64 = 30_000/);
 assert.match(code,/OpenFileMappingW\(4, 0,/);assert.match(code,/MapViewOfFile\(h, 4, 0, 0, MAP_BYTES\)/);
 assert.match(code,/compare_exchange\(old, seq \* 2 \+ 1/);
 assert.match(code,/self\.stamp\.load\(SeqCst\) == before/);
 assert.match(code,/capacity_evicted_upper_bound/);assert.match(code,/contention_loss/);
});
test('no suspension, ETW, memory inspection or collector join in new diagnostics and guest',()=>{
 for(const file of ['src-tauri/src/p0b_diagnostics.rs','scripts/p0b-guest-native.cs','scripts/p0b-guest-worker.ps1','scripts/p0b-guest-runtime.ps1'])
  assert.doesNotMatch(read(file),/SuspendThread|ResumeThread|ReadProcessMemory|MiniDump|StackWalk|StartTrace|EnableTraceEx2/);
 const production=code.slice(0,code.indexOf('#[cfg(test)]'));
 assert.doesNotMatch(production,/\.join\(/);
 assert.match(read('src-tauri/src/hang_capture.rs'),/const MAX_THREADS: usize = 2/);
 assert.match(read('src-tauri/src/hang_capture.rs'),/const MAX_NODES: usize = 16/);
 assert.match(read('src-tauri/src/hang_capture.rs'),/from_millis\(250\)/);
});
test('checkpoint stays separately opted in with independent release and identity gate',()=>{
 assert.match(code,/static CHECKPOINT_ENABLED: AtomicBool = AtomicBool::new\(false\)/);
 assert.match(code,/wait\(15_000\)/);
 const main=read('src-tauri/src/main.rs');const tray=main.slice(main.indexOf('pub(crate) fn tray_quit'),main.indexOf('fn main()'));
 assert.ok(tray.indexOf('set_taskbar_visibility(true, true)')<tray.indexOf('cleanup_checkpoint()'));
 assert.ok(tray.indexOf('cleanup_checkpoint()')<tray.indexOf('ah.exit(0)'));
 const worker=read('scripts/p0b-guest-worker.ps1');assert.match(worker,/Start-Sleep -Milliseconds 11000/);assert.match(worker,/Identity\(\$Owner\) -eq \$Created/);
 const runtime=read('scripts/p0b-guest-runtime.ps1');assert.match(runtime,/Cleanup owner\/guardian\/restored-shell\/journal prerequisites missing; no input/);
});
test('only one push workflow and guest waits for fixture validation and exact package',()=>{
 const workflow=read('.github/workflows/bloom-next-windows-ci.yml');assert.match(workflow,/needs: validate/);assert.match(workflow,/One bounded diagnostic guest attempt/);
 const guest=read('scripts/p0b-guest-runtime.ps1');assert.match(guest,/manifest\.sourceCommit -cne \$env:GITHUB_SHA/);assert.match(guest,/manifest\.executableSHA256/);
 assert.match(guest,/natural-observation' 'INCONCLUSIVE'/);
 assert.match(guest,/Confirm-PriorSessionEnded/);
});
