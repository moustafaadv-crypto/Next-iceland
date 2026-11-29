import test from 'node:test';
import assert from 'node:assert/strict';
import {createSession,search,apps,normalize} from './model.mjs';

for(const concept of ['a','b','c']){
  test(`${concept}: Arabic and English find the same Photoshop target`,()=>{
    const s=createSession(concept);s.show();s.query('فوتوشوب');assert.equal(s.selected().id,'photoshop');
    s.query('photoshop');assert.equal(s.selected().id,'photoshop');
    s.query('photo');assert.deepEqual(s.visible().map(x=>x.id),['photos','photoshop']);s.move(1);assert.equal(s.selected().id,'photoshop');
  });
  test(`${concept}: views retain independent query, selection and caret`,()=>{
    const s=createSession(concept);s.show();s.query('photo');s.move(1);s.views.apps.caret=[1,4,'forward'];
    s.switchView('clipboard');s.query('ملخص');assert.equal(s.selected().id,'brief');
    s.switchView('apps');assert.equal(s.views.apps.query,'photo');assert.equal(s.selected().id,'photoshop');assert.deepEqual(s.views.apps.caret,[1,4,'forward']);
  });
  test(`${concept}: empty result navigation and reopening are safe`,()=>{
    const s=createSession(concept);s.show();s.query('not-a-real-program-999');s.move(1);assert.equal(s.selected(),null);assert.equal(s.dismiss(),'context');assert.equal(s.open,false);
    s.show();assert.equal(s.views.apps.query,'not-a-real-program-999');assert.equal(s.selected(),null);
  });
  test(`${concept}: clipboard search and pinned filtering preserve the mock dataset`,()=>{
    const s=createSession(concept);s.show('clipboard');s.query('ملخص');assert.equal(s.selected().id,'brief');
    s.query('');s.filter='pinned';s.reconcile();assert.deepEqual(s.visible().map(x=>x.id),['brief','color']);
    s.selected().pinned=false;s.reconcile();assert.equal(s.selected().id,'color');assert.equal(createSession(concept).clips[0].pinned,true);
  });
}
test('A reveals additional results without entering a second workspace',()=>{
  const s=createSession('a');s.show();assert.equal(s.visible().length,3);s.expand();assert.equal(s.visible().length,apps.length);assert.equal(s.mode,'quick');assert.equal(s.dismiss(),'context');
});
test('B exposes full results with one Escape dismissal',()=>{
  const s=createSession('b');s.show();assert.equal(s.visible().length,apps.length);assert.equal(s.mode,'palette');assert.equal(s.dismiss(),'context');
});
test('C transition preserves query, selected item and text selection',()=>{
  const s=createSession('c');s.show();s.query('photo');s.move(1);s.views.apps.caret=[1,4,'backward'];s.expand();
  assert.equal(s.mode,'workspace');assert.equal(s.selected().id,'photoshop');assert.equal(s.views.apps.query,'photo');assert.deepEqual(s.views.apps.caret,[1,4,'backward']);
  assert.equal(s.dismiss(),'quick');assert.equal(s.open,true);assert.equal(s.selected().id,'photoshop');assert.deepEqual(s.views.apps.caret,[1,4,'backward']);assert.equal(s.dismiss(),'context');assert.equal(s.open,false);
});
test('C keeps a deep workspace result visible when returning to the quick island',()=>{
  const s=createSession('c');s.show();s.expand();for(let i=0;i<7;i++)s.move(1);const target=s.selected().id;s.collapse();assert.equal(s.visible().length,3);assert.equal(s.selected().id,target);
});
test('Normalization handles Arabic diacritics and mixed case without changing mock source',()=>{
  assert.equal(normalize('إِلِيستريتور'),'اليستريتور');assert.equal(search(apps,'إليستريتور')[0].id,'illustrator');assert.equal(search(apps,'PHOTOSHOP')[0].id,'photoshop');assert.equal(search(apps,'visual code')[0].id,'code');
});
