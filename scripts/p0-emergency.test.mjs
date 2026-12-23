// Source contracts only. Execution deferred to the approved isolated environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL(`../src-tauri/src/${name}.rs`, import.meta.url),'utf8');
test('collision fails before readiness acknowledgement',()=>{
 const source=read('utils');
 assert.ok(source.indexOf('Hotkey::register()') < source.indexOf('desktop_recovery::acknowledge('));
 assert.match(source,/PROCESS_TERMINATE/);
 assert.match(read('emergency_exit'),/MOD_NOREPEAT/);
 assert.match(read('emergency_exit'),/Emergency hotkey collision; takeover refused/);
});
test('all initial windows remain hidden and direct renderer show is denied',()=>{
 const config=JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json',import.meta.url),'utf8'));
 for(const window of config.app.windows) assert.equal(window.visible,false,window.label);
 const capability=JSON.parse(readFileSync(new URL('../src-tauri/capabilities/default.json',import.meta.url),'utf8'));
 assert.ok(capability.permissions.includes('core:window:deny-show'));
 assert.ok(!capability.permissions.includes('core:window:allow-show'));
 for(const name of ['main','services','commands','multi_monitor','launcher_native','clipboard_paste'])
  assert.doesNotMatch(read(name),/\b\w+\.show\(\)/,name);
 assert.match(read('startup_gate'),/emergency_ready\(\)/);
});
test('emergency worker never owns recovery or closes arbitrary HWNDs',()=>{
 const source=read('emergency_exit');
 assert.doesNotMatch(source,/PostMessageW|WM_CLOSE|\.join\(|\.recover\(/);
 assert.match(source,/DuplicateHandle/);
 assert.match(source,/WaitForSingleObject\(parent, 500\)/);
 assert.match(source,/if authority.valid\(parent\)/);
 assert.match(source,/TerminateProcess\(parent,/);
 assert.match(source,/confirm.press/);
 assert.match(source,/GetAsyncKeyState/);
});
test('session capability is bound before acknowledgement and outlives mutable journal',()=>{
 const utils=read('utils');
 assert.ok(utils.indexOf('Authority::open(') < utils.indexOf('desktop_recovery::acknowledge('));
 const source=read('emergency_exit');
 const exit=source.slice(source.indexOf('fn exit_owner('),source.indexOf('pub fn wait('));
 assert.doesNotMatch(exit,/read_recovery_journal|OpenProcess|OpenEventW/);
 assert.match(exit,/authority.quit.as_raw_handle/);
 assert.match(read('desktop_recovery'),/Readiness event already exists; takeover refused/);
 assert.match(read('desktop_recovery'),/ERROR_ALREADY_EXISTS/);
});
test('normal recovery retains exclusive reservation and journal checks',()=>{
 const source=read('desktop_recovery');
 assert.match(source,/recovery_reservation\(\)/);
 assert.match(source,/verify_owner_exit\(pid, started\)\?/);
 assert.match(source,/Recovery journal changed/);
 assert.match(source,/Restoration verification incomplete; journal retained/);
 assert.match(read('main'),/WaitForMultipleObjects/);
});
