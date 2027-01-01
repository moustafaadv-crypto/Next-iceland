import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const read = name => readFileSync(new URL(`../src-tauri/src/${name}.rs`, import.meta.url), "utf8");

test("display reconciliation never creates a WebView in a synchronous caller", () => {
 const source=read("multi_monitor");
 const entry=source.slice(source.indexOf("pub fn sync("),source.indexOf("fn sync_serialized("));
 assert.match(entry,/schedule_displays/);
 assert.doesNotMatch(entry,/\.build\(|\.lock\(|\.join\(/);
 assert.doesNotMatch(source,/SYNC_LOCK/);
 const dispatcher=read("ui_reconcile");
 assert.match(dispatcher,/spawn_blocking\(move \|\|/);
 assert.match(dispatcher,/drain\(&DISPLAY_QUEUE, running\)/);
 assert.match(dispatcher,/run_on_main_thread\(move \|\|/);
 assert.match(dispatcher,/if drain\(&QUEUE, running\)/);
 assert.match(dispatcher,/const BATCH: usize = 4/);
 assert.match(dispatcher,/defer\(move \|\|/);
});

test("AppBar entry points enqueue instead of waiting on a UI-dispatch lock", () => {
 const source=read("services");
 for(const name of ["reconcile_main_appbar","apply_main_appbar_mode","register_dock_appbar","release_dock_appbar"]){
  const start=source.indexOf(`pub fn ${name}(`);
  const body=source.slice(start,source.indexOf("\n}",start));
  assert.match(body,/ui_reconcile::schedule/,name);
  assert.doesNotMatch(body,/\.lock\(|\.join\(/,name);
 }
 assert.doesNotMatch(source,/MAIN_APPBAR_LOCK|DOCK_APPBAR_LOCK/);
});

test("watchdog recovery holds the shared desktop reservation after parent exit", () => {
 const source=read("utils");
 const watchdog=source.slice(source.indexOf("pub fn run_taskbar_watchdog"),source.indexOf("fn write_recovery_marker"));
 assert.match(watchdog,/if !crate::emergency_exit::wait\(parent, authority\)/);
 assert.ok(watchdog.indexOf("emergency_exit::wait") < watchdog.indexOf("desktop_recovery::recover"));
 assert.match(read("emergency_exit"),/result == WAIT_OBJECT_0/);
 const recovery=read("desktop_recovery").split("pub fn recover(")[1];
 assert.ok(recovery.indexOf("recovery_reservation()") < recovery.indexOf("restore_taskbar_after_crash()"));
 assert.match(recovery,/validate_recovery_journal\(&journal, pid\)/);
 assert.match(recovery,/verify_owner_exit\(pid, started\)/);
 assert.match(read("desktop_recovery"),/Previous owner is still running/);
 assert.match(read("emergency_exit"),/watchdog_parent_hung/);
 assert.doesNotMatch(watchdog,/restart\(|Command::new/);
 assert.match(read("runtime_identity"),/pub fn recovery_reservation[\s\S]*?claim_named_mutex\(DESKTOP_MUTEX\)/);
});

test("recovery journal is replaced durably and cleared only after state readback", () => {
 const source=read("utils");
 const writer=source.slice(source.indexOf("fn write_recovery_marker"),source.indexOf("/// True if a previous Bloom session"));
 assert.match(writer,/create_new\(true\)/);
 assert.ok(writer.indexOf("sync_all()") < writer.indexOf("std::fs::rename"));
 const visibility=source.slice(source.indexOf("pub fn set_taskbar_visibility"),source.indexOf("/// Extracts the icon"));
 assert.ok(visibility.indexOf("desktop_recovery::request") < visibility.indexOf("SHAppBarMessage(ABM_SETSTATE"));
 const recovery=read("desktop_recovery");
 assert.match(recovery,/commit_then_ready/);
 assert.match(recovery,/wait_ready/);
 assert.match(visibility,/state_matches = SHAppBarMessage\(ABM_GETSTATE/);
 assert.match(visibility,/if visible && primary_matches && secondary_matches && state_matches/);
});

test("partial setup rolls back AppBars before Tauri destroys the setup handle", () => {
 const source=read("main");
 const rollback=source.slice(source.indexOf("impl Drop for SetupRollback"),source.indexOf("fn main()"));
 assert.match(rollback,/SHUTTING_DOWN.store\(true/);
 assert.match(rollback,/commands::release_appbars/);
 assert.match(rollback,/restore_taskbar_after_crash/);
 assert.match(rollback,/taskbar_marker_owned_by_current_process/);
 const setup=source.slice(source.indexOf(".setup(|app|"),source.indexOf(".build(tauri::generate_context!())"));
 assert.ok(setup.indexOf("SetupRollback") < setup.indexOf("setup_mouse_hook"));
 assert.ok(setup.indexOf("rollback.armed = false") > setup.indexOf("clipboard_service::initialize"));
});


test("readiness waits stay on a worker and emergency recovery precedes Tauri",()=>{
 const recovery=read("desktop_recovery");
 assert.ok(recovery.indexOf("spawn_blocking") < recovery.indexOf("fn start_watchdog"));
 assert.match(recovery,/READY_MS: u32 = 10_000;/);
 // The longer deadline must not hold the desktop reservation after a loss or shutdown.
 assert.match(recovery,/READY_POLL_MS: u32 = 50;/);
 assert.match(recovery,/signalled \|\| !is_alive \|\| is_cancelled \|\| slice == 0/);
 assert.match(recovery,/duplicate_desktop_reservation/);
 assert.match(recovery,/create.*|CreateEventW/);
 assert.match(recovery,/Owner PID was reused/);
 const main=read("main");
 assert.ok(main.indexOf('Some("--recover-desktop")') < main.indexOf('runtime_identity::acquire()'));
 assert.ok(main.indexOf('desktop_recovery::emergency()') < main.indexOf('tauri::Builder::default()'));
 const utils=read("utils");
 assert.match(utils,/original Taskbar preference unavailable/);
 for(const name of ["register_appbar","register_dock_appbar_inner"]){
  const services=read("services"); const body=services.slice(services.indexOf(`fn ${name}(`));
  assert.ok(body.indexOf("prepare_taskbar_takeover") < body.indexOf("SHAppBarMessage"));
 }
});


test("interaction sampling cannot wait for UI dispatch under its dwell mutex",()=>{
 const displays=read("multi_monitor");
 const sampler=displays.slice(displays.indexOf("fn sample_dwell("),displays.indexOf("fn dock_edge_hover("));
 assert.ok(sampler.indexOf("sample()") < sampler.indexOf(".lock()"));
 const activation=read("activation");
 const contains=activation.slice(activation.indexOf("pub fn contains("),activation.indexOf("pub fn watch("));
 assert.match(contains,/current_frame\(label\)/);
 assert.doesNotMatch(contains,/get_webview_window|inner_position|inner_size|scale_factor/);
 const hud=activation.slice(activation.indexOf("pub fn hud_scale("),activation.indexOf("fn hud_frame_matches("));
 assert.match(hud,/current_frame\(label\)/);
 assert.doesNotMatch(hud,/get_webview_window|inner_position|inner_size|scale_factor/);
 const native=read("native_frame").split("#[cfg(test)]")[0];
 assert.doesNotMatch(native,/use tauri|run_on_main_thread|SendMessage|ShowWindow|SetWindowPos/);
 assert.match(native,/GetClientRect/);
 assert.match(native,/GetWindowThreadProcessId/);
});

test("recovery fails closed on missing journal and rolls back when a ready watchdog dies",()=>{
 const utils=read("utils");
 const restore=utils.slice(utils.indexOf("pub fn restore_taskbar_after_crash"),utils.indexOf("pub fn secondary_taskbar_windows"));
 assert.match(restore,/journal_original_state/);
 assert.ok(restore.indexOf("return false") < restore.indexOf("set_taskbar_visibility(true"));
 const recovery=read("desktop_recovery");
 const lost=recovery.slice(recovery.indexOf("if watchdog_lost("),recovery.indexOf("if may_take_over("));
 assert.match(lost,/drop\(state\)/);
 assert.match(lost,/queue_rollback\(\)/);
});


test("registered HWNDs reject lifetime reuse and shutdown cancels pending activation",()=>{
 const native=read("native_frame");
 assert.match(native,/SetPropW/);
 assert.match(native,/RemovePropW/);
 assert.match(native,/owner != std::process::id\(\)/);
 assert.match(native,/registration.matches\(\)/);
 const activation=read("activation");
 assert.match(activation,/SHUTTING_DOWN.load/);
 assert.match(activation,/run_on_main_thread\(move \|\| watch_on_ui/);
 assert.match(activation,/Some\(&registration\)/);
 const displays=read("multi_monitor");
 const sampler=displays.slice(displays.indexOf("fn sample_dwell("),displays.indexOf("fn dock_edge_hover("));
 assert.match(sampler,/state.generation == ticket/);
 assert.match(sampler,/cancelled.load/);
});

// These getters block on the UI thread, so a worker holding a lock that a UI
// command also takes stops both forever (Dock pointer hang, next.3-next.8).
const UI_GETTERS=/\.(scale_factor|is_visible|hwnd|primary_monitor|current_monitor|available_monitors|outer_position|outer_size|inner_position|inner_size)\(\)/;
function guardScopes(source){
 const scopes=[];
 for(const match of source.matchAll(/if let Ok\((?:mut )?\w+\) = ([\w:]+)\s*\.(?:try_)?lock\(\) \{/g)){
  let depth=1,end=match.index+match[0].length;
  while(depth>0 && end<source.length){if(source[end]==="{")depth++;else if(source[end]==="}")depth--;end++;}
  scopes.push({lock:match[1],body:source.slice(match.index+match[0].length,end)});
 }
 return scopes;
}
test("pointer workers never wait for the UI thread while holding a shared rectangle",()=>{
 const defect="if let Ok(region) = DOCK_RECT.try_lock() { if let Some(r) = *region { dock_win.scale_factor(); } }";
 assert.ok(guardScopes(defect).some(scope=>UI_GETTERS.test(scope.body)));
 for(const name of ["services","multi_monitor","commands","activation","window_region","tray","main"]){
  for(const {lock,body} of guardScopes(read(name))) assert.doesNotMatch(body,UI_GETTERS,`${name}: ${lock}`);
 }
 const source=read("services");
 const dock=source.slice(source.indexOf("fn update_dock_interaction("),source.indexOf("fn setup_dock_edge_watchdog("));
 for(const lock of ["DOCK_RECT","MENU_RECT"]){
  assert.match(dock,new RegExp(`let \\w+ = ${lock}\\.try_lock\\(\\)\\.ok\\(\\)\\.and_then\\(\\|(\\w+)\\| \\*\\1\\);`));
  assert.equal(dock.split(`${lock}.`).length,2,lock);
 }
});

test("the keyboard hook never depends on the UI thread or a settings lock",()=>{
 const source=read("services");
 const between=(from,to)=>{const a=source.indexOf(from),b=source.indexOf(to,a);assert.ok(a>=0&&b>a,from);return source.slice(a,b);};
 const setup=between("pub fn setup_keyboard_hook(","/// Maps the top-row digit keys");
 assert.doesNotMatch(setup,/run_on_main_thread/);
 assert.match(setup,/\.spawn\(run_keyboard_hook_thread\)/);
 const owner=between("fn run_keyboard_hook_thread(","fn set_keyboard_hook(");
 assert.match(owner,/GetMessageW/);
 assert.ok(owner.indexOf("PeekMessageW(&mut")<owner.indexOf("KEYBOARD_HOOK_THREAD.store"));
 assert.doesNotMatch(owner,/\.lock\(|get_setting|dock_win_number_enabled/);
 assert.equal(source.split("set_keyboard_hook(").length,3);
 assert.equal(source.split("WH_KEYBOARD_LL, Some(").length,2);
 const proc=between('fn keyboard_hook_proc(',"use crate::state::*;");
 assert.doesNotMatch(proc,/\.lock\(|get_setting|dock_win_number_enabled|run_on_main_thread|\.emit/);
});
