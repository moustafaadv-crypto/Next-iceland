import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createContextualSession} from './contextual-model.mjs';
import {apps,initialClips,search} from './model.mjs';

test('both entries reuse original app data and matching',()=>{
  const s=createContextualSession();
  for(const entry of ['island','command']){
    s.show(entry,'apps');s.query('photo');assert.deepEqual(s.results(),search(apps,'photo'));
    s.move(1);assert.equal(s.selected().id,'photoshop');
    s.query('فُوتُوشُوب');assert.equal(s.selected().id,'photoshop');
  }
});
test('entry transfer preserves one query, selected item, caret, filter and optional preview',()=>{
  const s=createContextualSession();s.show('island','clipboard');s.query('تسليم');s.move(1);
  s.current().caret=[1,4,'backward'];s.togglePreview();
  const before=JSON.stringify({views:s.views,filter:s.filter,preview:s.preview,clips:s.clips});
  s.transfer('command');assert.equal(JSON.stringify({views:s.views,filter:s.filter,preview:s.preview,clips:s.clips}),before);
  s.transfer('island');assert.equal(s.selected().id,'delivery-final');
});
test('source views remember independent queries and selection',()=>{
  const s=createContextualSession();s.query('photo');s.move(1);s.current().caret=[0,5,'forward'];
  s.switchView('clipboard');s.query('ملخص');s.switchView('apps');
  assert.equal(s.current().query,'photo');assert.equal(s.selected().id,'photoshop');assert.deepEqual(s.current().caret,[0,5,'forward']);
});
test('app launching never enables preview; clipboard preview adds one Escape level only',()=>{
  const s=createContextualSession();s.show('command','apps');s.togglePreview();assert.equal(s.preview,false);
  assert.equal(s.dismiss(),'context');assert.equal(s.open,false);
  s.show('island','clipboard');s.togglePreview();assert.equal(s.preview,true);
  assert.equal(s.dismiss(),'preview');assert.equal(s.open,true);assert.equal(s.preview,false);
  assert.equal(s.dismiss(),'context');assert.equal(s.open,false);
});
test('delete and undo preserve content, original order and pin state across entries',()=>{
  const s=createContextualSession();s.show('island','clipboard');s.query('Design handoff');s.pin();
  const before=s.clips.map(x=>({...x}));const item=s.remove();assert.equal(item.id,'handoff');assert.equal(s.selected(),null);
  s.transfer('command');s.restore();assert.deepEqual(s.clips,before);assert.equal(s.selected().id,'handoff');assert.equal(s.selected().pinned,true);
});
test('deleting last matching pinned result safely empties preview and restores with undo',()=>{
  const s=createContextualSession();s.switchView('clipboard');s.filter='pinned';s.query('ملخص');s.togglePreview();
  s.remove();assert.equal(s.results().length,0);assert.equal(s.preview,false);s.move(1);assert.equal(s.selected(),null);
  s.restore();assert.equal(s.selected().id,'brief');assert.equal(s.selected().pinned,true);
});
test('unpinning in pinned view reconciles selection without changing another session',()=>{
  const s=createContextualSession(),other=createContextualSession();s.switchView('clipboard');s.filter='pinned';s.query('ملخص');s.pin();
  assert.equal(s.selected(),null);assert.equal(other.clips.find(x=>x.id==='brief').pinned,true);
  assert.equal(initialClips.find(x=>x.id==='brief').pinned,true);
});
test('full empty history, single-level undo and reset are explicit',()=>{
  const s=createContextualSession();s.switchView('clipboard');const count=s.clips.length;
  for(let i=0;i<count;i++)s.remove();assert.equal(s.results().length,0);assert.equal(s.selected(),null);
  s.restore();assert.equal(s.results().length,1);assert.equal(s.undo,null);assert.equal(s.restore(),null);
  assert.equal(createContextualSession().clips.length,count);
});
test('deleting twice replaces undo with the last removed item',()=>{
  const s=createContextualSession();s.switchView('clipboard');const first=s.remove(),second=s.remove();s.restore();
  assert.ok(!s.clips.some(x=>x.id===first.id));assert.ok(s.clips.some(x=>x.id===second.id));
});
test('empty search is safe and never falls back to an unrelated action target',()=>{
  const s=createContextualSession();s.query('missing-zzzz');s.move(1);assert.equal(s.selected(),null);
  s.transfer('command');assert.equal(s.results().length,0);assert.equal(s.selected(),null);
});
