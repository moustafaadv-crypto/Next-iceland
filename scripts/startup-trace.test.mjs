import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(`../src-tauri/src/${name}.rs`,import.meta.url),'utf8');
test('early trace is opt-in, numeric, bounded and does not create ownership objects',()=>{
 const source=read('startup_trace');
 assert.match(source,/BLOOM_P0_STARTUP_TRACE/);
 assert.match(source,/slot < 16/);
 assert.match(source,/OpenFileMappingW/);
 assert.doesNotMatch(source,/std::sync::Mutex|\.lock\(|spawn|sleep|WaitFor|eprintln!|println!|CreateMutex|OpenMutex|File::|WriteFile|std::fs/);
 assert.match(source,/Ordering::Release/);
});
test('diagnostic outcomes accompany original ownership decisions before normal diagnostics',()=>{
 const source=read('runtime_identity');
 for(const name of ['InstanceExists','DesktopExists','MutexCreateFailed','EventCreateFailed','EventOpenFailed','Acquired'])assert.ok(source.includes(`Outcome::${name}`));
 const main=read('main');
 assert.ok(main.indexOf('Outcome::ReturnDuplicate')<main.lastIndexOf('diagnostics::initialize()'));
 assert.ok(main.indexOf('Outcome::ReturnAcquireError')<main.lastIndexOf('diagnostics::initialize()'));
 assert.match(source,/CreateMutexW\(None, false/);
 assert.match(source,/return Ok\(None\)/);
});
