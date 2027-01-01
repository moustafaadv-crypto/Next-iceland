// Source contracts only. Execution deferred to the approved isolated environment.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL(`../src-tauri/src/${name}.rs`, import.meta.url),'utf8');
test('collision fails before readiness acknowledgement',()=>{
 const source=read('utils');
 const registered=source.indexOf('Hotkey::register_when_free(parent)');
 assert.ok(registered > 0 && registered < source.indexOf('desktop_recovery::acknowledge('));
 assert.match(source,/PROCESS_TERMINATE/);
 assert.match(read('emergency_exit'),/MOD_NOREPEAT/);
 assert.match(read('emergency_exit'),/Emergency hotkey collision; takeover refused/);
});
test('a restart waits for the previous guardian, within one bounded deadline',()=>{
 const source=read('emergency_exit');
 const wait=source.slice(source.indexOf('pub fn register_when_free('),source.indexOf('impl Drop for Hotkey'));
 assert.match(wait,/begin\.elapsed\(\) >= Duration::from_millis\(CHORD_WAIT_MS\.into\(\)\)/);
 assert.match(wait,/WaitForSingleObject\(parent, CHORD_RETRY_MS\) == WAIT_TIMEOUT/);
 assert.match(source,/error\.code\(\) == taken => Attempt::Taken/);
 const ms=(text,name)=>Number(new RegExp(`${name}: u32 = ([\\d_]+);`).exec(text)[1].replaceAll('_',''));
 assert.ok(ms(source,'CHORD_WAIT_MS') >= 8000);
 assert.ok(ms(read('desktop_recovery'),'READY_MS') > ms(source,'CHORD_WAIT_MS'));
});
test('Dock and Notch wait for a late guardian before their only reveal',()=>{
 const source=read('commands');
 const body=(from,to)=>source.slice(source.indexOf(from),source.indexOf(to));
 for(const [name,text] of [
  ['init_dock',body('pub async fn init_dock(','fn disable_dock(')],
  ['change_notch_mode',body('pub async fn change_notch_mode(','pub(crate) fn get_uwp_launch_cmd(')]
 ]) {
  const waits=text.indexOf('wait_until_ready(');
  assert.ok(waits > 0 && waits < text.indexOf('startup_gate::show('),name);
 }
 // One failed hide used to leave the Windows taskbar beside the Dock for the session.
 const hide=body('async fn hide_native_taskbar(','fn disable_dock(');
 assert.ok(hide.indexOf('dock_enabled()') < hide.indexOf('set_taskbar_visibility(false, false)'));
 assert.match(hide,/for _ in 0\.\.20 \{[\s\S]*sleep\(/);
 assert.equal(source.split('hide_native_taskbar(dock_clone.clone()).await').length-1,2);
 // The other order misses a guardian that gets ready between the two reads.
 const gate=read('startup_gate');
 const pending=gate.indexOf('let preparing = crate::desktop_recovery::preparing();');
 assert.ok(pending > 0 && pending < gate.indexOf('desktop_recovery::emergency_ready()'));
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
