import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createIndependentSession,createBindingSettings,matchesBinding,validateBindings,DEFAULT_BINDINGS} from './v03-model.mjs';

test('shortcut matcher requires exact modifiers and keyboard code',()=>{
  const event={code:'Space',ctrlKey:true,shiftKey:true,altKey:false,metaKey:false};
  assert.equal(matchesBinding(event,DEFAULT_BINDINGS.launcher),true);
  assert.equal(matchesBinding({...event,altKey:true},DEFAULT_BINDINGS.launcher),false);
  assert.equal(matchesBinding({...event,code:'KeyV'},DEFAULT_BINDINGS.launcher),false);
  assert.equal(matchesBinding(event,'none'),false);
});
test('duplicate bindings are rejected without replacing the active binding',()=>{
  const s=createBindingSettings();assert.equal(s.apply({launcher:'Ctrl+Shift+Space',clipboard:'Ctrl+Shift+Space'}),false);
  assert.equal(s.error,'duplicate');assert.deepEqual(s.value,DEFAULT_BINDINGS);
});
test('simulated registration conflict leaves the previous binding usable',()=>{
  const s=createBindingSettings();s.apply({launcher:'Ctrl+Alt+Space',clipboard:'none'});
  assert.equal(s.apply({launcher:'Ctrl+Shift+Space',clipboard:'none'},true),false);
  assert.equal(s.value.launcher,'Ctrl+Alt+Space');assert.equal(s.error,'conflict');
});
test('supported binding updates and optional clipboard binding remain separate',()=>{
  const s=createBindingSettings();assert.equal(s.apply({launcher:'Ctrl+Alt+Space',clipboard:'Ctrl+Alt+V'}),true);
  assert.equal(validateBindings({launcher:'none',clipboard:'none'}),'unsupported');
  assert.equal(matchesBinding({code:'KeyV',ctrlKey:true,shiftKey:false,altKey:true},s.value.clipboard),true);
});
test('launcher activation always chooses apps, retaining source queries independently',()=>{
  const s=createIndependentSession();s.activate('launcher');s.query('photo');s.move(1);
  s.activate('clipboard');s.query('ملخص');s.activate('launcher');
  assert.equal(s.entry,'command');assert.equal(s.view,'apps');assert.equal(s.current().query,'photo');assert.equal(s.selected().id,'photoshop');
  s.activate('clipboard');assert.equal(s.current().query,'ملخص');assert.equal(s.selected().id,'brief');
});
test('new launcher activation clears its own error and does not leave a forced preview',()=>{
  const s=createIndependentSession();s.activate('clipboard');s.togglePreview();s.error='simulated failure';s.activate('launcher');
  assert.equal(s.preview,false);assert.equal(s.error,null);assert.equal(s.open,true);assert.equal(s.entry,'command');
});
