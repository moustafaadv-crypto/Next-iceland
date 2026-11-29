import {createIndependentSession,createBindingSettings,matchesBinding} from '../../v03-model.mjs';

const state=createIndependentSession();
const bindingSettings=createBindingSettings();
const $=s=>document.querySelector(s);
const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  clipboard:'<rect x="5" y="5" width="14" height="16" rx="3"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6m-6 4h4"/>',
  keyboard:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 13h.1m4 0h.1m4 0h.1m4 0h.1M8 16h8"/>',
  island:'<path d="M3 5h18v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM9 9h6"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
  arrow:'<path d="M4 12h16m-7-7 7 7-7 7"/>',
  pin:'<path d="M8 3h8l-1 6 4 4v2H5v-2l4-4zM12 15v7"/>',
  preview:'<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  monitor:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>'
};
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
const shortcut=(...keys)=>`<span class="d-shortcut">${keys.map(k=>`<kbd>${k}</kbd>`).join('<i aria-hidden="true">+</i>')}</span>`;
const excerpt=text=>text.includes('\n')?(text.split('\n').find(line=>/[\u0600-\u06ff]/.test(line))||text.split('\n')[0]):text;
const countLabel=(n,clip)=>n===0?(clip?'لا توجد عناصر':'لا توجد نتائج'):n===1?(clip?'عنصر واحد':'نتيجة واحدة'):n===2?(clip?'عنصران':'نتيجتان'):`${n} ${clip?'عناصر':'نتائج'}`;
const appIcon=item=>`<span class="app-icon ${item.tone}" aria-hidden="true">${escapeHtml(item.glyph)}</span>`;

$('#app').innerHTML=`
<header class="lab-bar"><a class="lab-logo" href="index.html" target="_top" aria-label="العودة إلى المقارنة"><span class="bloom-mark">✳</span>bloom <span class="lab-version">next / UX LAB V03</span></a><span class="concept-label"><span class="letter">D</span><bdi>Original Notch + Independent Launcher</bdi></span><span class="simulation"><span class="dot"></span>مرجع أصلي + بيانات تجريبية</span></header>
<main id="desktop" class="desktop" aria-label="سطح مكتب Concept D V03 التجريبي">
  <div class="wall-art" aria-hidden="true"></div>
  <svg class="v03-clip-defs" aria-hidden="true"><defs><clipPath id="original-notch-clip" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="5000" height="420"/></clipPath></defs></svg>
  <iframe id="original-notch" class="v03-reference" src="notch-reference-v03.html" title="Original Bloom Notch — original components with mock data" sandbox="allow-scripts allow-same-origin" referrerpolicy="no-referrer"></iframe>
  <div class="monitor-tag">${icon('monitor')}<span class="screen-id">01</span><span>MOCK DESKTOP / NATIVE NOTCH REFERENCE</span></div>
  <p class="v03-fidelity-label">الـNotch من مكونات التطبيق الأصلية. الميديا والأجهزة بيانات تجريبية. خطوط المتصفح وWindows ليست مطابقة مضمونة.</p>
  <aside class="background-note"><span class="overline">SAME NOTCH. MORE CAPABILITY.</span><p>الـNotch زي ما هو.<br>والوصول بخطوة مستقلة.</p><small>اضغط الـNotch لتجربة لوحاته الأصلية. افتح اللانشر بالاختصار، والحافظة من داخل لوحة الأوامر.</small></aside>
  <section class="workspace-context" aria-label="سياق العمل السابق"><header class="editor-titlebar"><span>Studio Notes · draft.txt</span><span class="window-buttons" aria-hidden="true">− □ ×</span></header><div class="editor-body"><p class="editor-kicker">BLOOM / PRODUCT EXPLORATION</p><h1>نفس الشغل. طريق أقرب.</h1><div class="editor-meta"><span class="editor-avatar">م</span><span>مسودة تجريبية</span><span>29 نوفمبر 2026</span></div><label class="draft-label" for="draft">ملاحظاتي</label><textarea id="draft" class="draft-input" dir="auto" spellcheck="false">اللانشر إضافة مستقلة. التقويم والمؤقت والميديا يفضلوا في مكانهم، ونرجع لنفس موضع الكتابة.</textarea></div><footer class="editor-footer"><span id="draft-status">المسودة داخل الصفحة فقط</span><span>بدون حفظ</span></footer></section>
  <aside class="v03-proof"><span>PROTECTED EXPERIENCE</span><strong>لا بحث ولا أزرار جديدة داخل الـNotch.</strong><p>جرّب التقويم، ابدأ مؤقتًا، ثم افتح اللانشر. <a href="NOTCH_FIDELITY_V03.md" target="_blank">تفاصيل الأصل وحدود المحاكاة ↗</a></p></aside>
  <section class="v03-tools" aria-label="أدوات اختبار خارج الـNotch"><h2>أدوات التجربة · خارج الـNotch</h2><div class="v03-tool-buttons"><button id="open-command">${icon('keyboard')}تجربة الاختصار</button><button id="scenario-media" aria-pressed="false">${icon('preview')}ميديا تجريبية</button></div><details id="shortcut-settings"><summary>اختصارات واختبارات إضافية</summary><label>اللانشر <select id="launcher-binding" aria-label="اختصار اللانشر التجريبي"><option>Ctrl+Shift+Space</option><option>Ctrl+Alt+Space</option></select></label><label>الحافظة <select id="clipboard-binding" aria-label="اختصار الحافظة التجريبي"><option value="none">بدون اختصار منفصل</option><option>Ctrl+Alt+V</option><option>Ctrl+Shift+Space</option></select></label><label><input id="simulate-conflict" type="checkbox">محاكاة تعارض الاختصار</label><button id="apply-bindings">تطبيق داخل التجربة</button><p id="binding-status" class="v03-config-status" role="status">Ctrl + Shift + Space · داخل الصفحة فقط.</p><label><input id="simulate-open-failure" type="checkbox">محاكاة فشل فتح برنامج</label></details></section>
  <aside class="v03-audit" aria-label="حالة مرجع الـNotch"><div>مرجع الـNotch: <strong id="notch-ready">جارٍ التحميل…</strong></div><div>ميديا: <strong id="media-state">متوقفة</strong> · مؤقت: <strong id="timer-state" dir="ltr">—</strong></div><div>آخر لوحة: <strong id="last-panel" dir="ltr">calendar</strong></div></aside>
  <div id="feedback" class="d-feedback" role="status" aria-live="polite" hidden></div>
  <footer class="lab-status"><span id="dismissal-status" role="status" aria-live="polite">اختصارات داخل الصفحة فقط · لا تشغيل برامج ولا وصول لحافظة الجهاز.</span><span>ORIGINAL NOTCH / INDEPENDENT STATE / V03</span></footer>
</main>
<dialog id="d-panel" class="d-panel" aria-label="Bloom V03 — اللانشر والحافظة المستقلان"></dialog>`;

const panel=$('#d-panel');
let contextElement=$('#draft'),contextRange=[0,0,'none'],contextKind='desktop',closeTimer,feedbackTimer;
const reference=$('#original-notch');
const referenceMessage=(kind,data={})=>reference.contentWindow?.postMessage({channel:'bloom-v03-host',kind,...data},location.origin);
const status=text=>$('#dismissal-status').textContent=text;

function rememberContext(){
  const active=document.activeElement;
  if(active===reference){contextKind='reference';return;}
  if(active===$('#draft')){contextKind='desktop';contextElement=active;contextRange=[active.selectionStart,active.selectionEnd,active.selectionDirection];}
}
function restoreContext(){
  if(contextKind==='reference'){reference.focus({preventScroll:true});referenceMessage('restore-focus');return;}
  contextElement.focus({preventScroll:true});contextElement.setSelectionRange(...contextRange);
}

function captureCaret(){const q=$('#d-query');if(q)state.current().caret=[q.selectionStart,q.selectionEnd,q.selectionDirection];}
function focusQuery(){
  const q=$('#d-query');if(!q)return;
  q.focus({preventScroll:true});q.setSelectionRange(...state.current().caret);
}
function feedback(text){
  clearTimeout(feedbackTimer);$('#feedback').textContent=text;$('#feedback').hidden=false;
  feedbackTimer=setTimeout(()=>$('#feedback').hidden=true,5000);
}
function syncDialog(){
  const modal=false; // Keep the original Notch interactive; do not make its frame inert.
  if(panel.open&&panel.dataset.modal!==String(modal))panel.close();
  panel.dataset.entry=state.entry;panel.dataset.view=state.view;panel.dataset.preview=String(state.preview);panel.dataset.modal=String(modal);
  if(!panel.open){if(modal)panel.showModal();else panel.show();}
  $('#desktop').classList.add('surface-open');
}
function positionPalette(){
  const notch=reference.contentDocument?.querySelector('.bloom');
  const box=notch?.getBoundingClientRect();
  const top=box&&box.height>80?56+box.bottom+14:116;
  document.body.style.setProperty('--palette-top',Math.min(top,Math.max(116,innerHeight-310))+'px');
}
function open(view='apps',fromReference=false){
  if(state.open)captureCaret();else if(!fromReference)rememberContext();
  if(fromReference)contextKind='reference';
  clearTimeout(closeTimer);panel.classList.remove('d-closing');$('#feedback').hidden=true;
  state.activate(view==='clipboard'?'clipboard':'launcher');positionPalette();renderPanel();
  status('لوحة مستقلة · حالة الـNotch لا تتغير بفتح اللانشر.');
}

function close(restore=true){
  captureCaret();state.open=false;state.preview=false;state.error=null;clearTimeout(closeTimer);
  panel.classList.add('d-closing');
  const finish=()=>{panel.close();panel.classList.remove('d-closing');$('#desktop').classList.remove('surface-open');if(restore)restoreContext();};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)finish();else closeTimer=setTimeout(finish,110);
  status(restore?'تم الإغلاق · رجعنا لنفس موضع الكتابة.':'تم الإغلاق · البحث محفوظ عند الرجوع.');
}
function dismiss(){captureCaret();if(state.preview){state.dismiss();renderPanel();status('أغلقنا المعاينة فقط · البحث والاختيار محفوظان.');}else close();}
function switchView(view){captureCaret();state.error=null;state.switchView(view);renderPanel();}

function renderPanel(){
  const clip=state.view==='clipboard';
  panel.innerHTML=`
  <header class="d-heading"><span class="d-brand"><span class="bloom-mark">✳</span>bloom<span class="d-origin">لوحة الأوامر</span><span class="v03-independent-badge">مستقلة عن الـNotch</span></span><button class="d-close" data-action="close" aria-label="إغلاق البحث بالكامل">${icon('close')}</button></header>
  <nav class="d-tabs" aria-label="مصادر البحث"><button class="d-tab" data-view="apps" aria-pressed="${!clip}">${icon('search')}البرامج ${shortcut('Alt','1')}</button><button class="d-tab" data-view="clipboard" aria-pressed="${clip}">${icon('clipboard')}الحافظة ${shortcut('Alt','2')}</button></nav>
  <div class="d-searchbox">${icon(clip?'clipboard':'search')}<input id="d-query" class="d-query" role="combobox" dir="auto" aria-label="${clip?'البحث في الحافظة التجريبية':'البحث في البرامج التجريبية'}" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="true" aria-controls="d-results" aria-describedby="d-count" autocomplete="off" spellcheck="false" maxlength="160" placeholder="${clip?'عنوان أو كلمة من النص…':'برنامج بالعربي أو بالإنجليزي…'}" value="${escapeHtml(state.current().query)}"><button class="d-clear" data-action="clear" aria-label="مسح البحث">${icon('close')}</button></div>
  <div class="d-middle"><div class="d-count"><span id="d-count" role="status" aria-live="polite"></span>${clip?`<button class="filter-toggle" data-action="filter" aria-pressed="${state.filter==='pinned'}">المثبت فقط</button>`:'<span>قائمة برامج تجريبية</span>'}</div><div class="d-results" id="d-results" role="listbox" aria-label="${clip?'عناصر الحافظة':'اقتراحات البرامج'}"></div>
  ${clip?`<div class="d-clip-tools"><button data-action="preview" id="d-preview-toggle" aria-expanded="${state.preview}" aria-controls="d-preview" title="Shift + Enter">${icon('preview')}معاينة ${shortcut('Shift','↵')}</button><button data-action="pin" id="d-pin">${icon('pin')}تثبيت</button><button data-action="delete" id="d-delete" class="d-delete">${icon('trash')}حذف</button></div><section id="d-preview" class="d-preview" aria-label="معاينة العنصر المختار" hidden></section>`:''}
  <div id="d-undo-slot"></div><div id="palette-error" class="v03-error" role="alert" hidden></div></div>
  <footer class="d-footer"><div class="d-hints"><span><span class="d-shortcut"><kbd>↑</kbd><kbd>↓</kbd></span>اختيار</span><span>${shortcut('↵')}${clip?'نسخ':'فتح'}</span><span>${shortcut('Esc')}<span id="d-escape-hint">${state.preview?'إغلاق المعاينة':'رجوع'}</span></span></div><button id="d-execute" class="d-execute" data-action="execute">${icon(clip?'copy':'arrow')}${clip?'نسخ تجريبي':'فتح تجريبي'}</button></footer>`;
  $('#d-query').addEventListener('input',event=>{state.query(event.target.value);state.error=null;renderResults();$('#d-results').scrollTop=0;});
  $('#d-query').addEventListener('select',captureCaret);
  renderResults();syncDialog();focusQuery();
  $('#d-results [aria-selected=true]')?.scrollIntoView({block:'nearest'});
}
function renderResults(){
  const list=state.results(),selected=state.selected(),clip=state.view==='clipboard';
  $('#d-count').textContent=`${countLabel(list.length,clip)}${clip?' · حافظة تجريبية':''}`;
  $('#d-query').setAttribute('aria-expanded',String(!!list.length));
  if(selected)$('#d-query').setAttribute('aria-activedescendant','d-result-'+selected.id);else $('#d-query').removeAttribute('aria-activedescendant');
  $('#d-results').innerHTML=list.length?list.map(item=>`<div class="d-row" id="d-result-${item.id}" data-result="${item.id}" role="option" aria-selected="${item.id===selected?.id}">${appIcon(item)}<span class="d-row-text"><span class="d-row-title"><bdi>${escapeHtml(item.name)}</bdi>${clip&&item.pinned?'<span class="d-pin-badge">مثبّت</span>':''}</span><span class="d-row-description" dir="auto">${escapeHtml(clip?excerpt(item.text):item.ar+' · برنامج تجريبي')}</span></span><span class="d-row-enter" aria-hidden="true">${item.id===selected?.id?'↵':''}</span></div>`).join(''):`<div class="d-empty">${icon(clip?'clipboard':'search')}<strong>${clip&&!state.clips.length?'الحافظة التجريبية فاضية.':'مفيش نتيجة مطابقة.'}</strong><p>${clip&&!state.clips.length?'تقدر تتراجع عن آخر حذف من الزر تحت.':'جرّب كلمة أقصر'+(state.filter==='pinned'?' أو ألغِ فلتر المثبت.':'.')}</p>${clip&&!state.clips.length?'':'<button data-action="clear">مسح البحث والفلتر</button>'}</div>`;
  $('#d-execute').disabled=!selected;
  if(clip){
    $('#d-preview-toggle').disabled=!selected;$('#d-preview-toggle').setAttribute('aria-expanded',String(state.preview));
    $('#d-pin').disabled=!selected;$('#d-delete').disabled=!selected;
    $('#d-pin').setAttribute('aria-pressed',String(!!selected?.pinned));
    $('#d-pin').innerHTML=icon('pin')+(selected?.pinned?'إلغاء التثبيت':'تثبيت');
    const preview=$('#d-preview');preview.hidden=!state.preview||!selected;
    if(state.preview&&selected)preview.innerHTML=`<div class="d-preview-heading"><span>النص الكامل · ${escapeHtml(selected.kind)} · محاكاة</span><button class="d-close" data-action="preview" aria-label="إغلاق المعاينة">${icon('close')}</button></div><pre id="d-preview-content" tabindex="0" aria-label="النص الكامل للعنصر المختار" dir="auto">${escapeHtml(selected.text)}</pre><p class="d-preview-note">راجع الحالة والموعد قبل النسخ · Escape للقائمة.</p>`;
  }
  $('#d-undo-slot').innerHTML=state.undo?`<div class="d-undo" role="status"><span>اتحذف «${escapeHtml(state.undo.item.name)}» من التجربة فقط.</span><button data-action="undo">تراجع عن الحذف</button></div>`:'';
  $('#palette-error').hidden=!state.error;
  if(state.error)$('#palette-error').innerHTML=escapeHtml(state.error)+'<button data-action="retry">إعادة المحاولة كمحاكاة ناجحة</button>';
  panel.dataset.preview=String(state.preview);
  $('#d-escape-hint').textContent=state.preview?'إغلاق المعاينة':'رجوع';
  // A single result never leaves a stale scroll position from a longer list.
  if(list.length<3)$('#d-results').scrollTop=0;
}
function execute(){
  const item=state.selected();if(!item)return;
  const clip=state.view==='clipboard';
  if(!clip&&$('#simulate-open-failure').checked){captureCaret();state.error='تعذر الفتح التجريبي. لم يتم تشغيل برنامج؛ البحث والاختيار محفوظان.';renderPanel();return;}
  close();feedback(clip?`محاكاة نسخ «${item.name}». حافظة جهازك لم تتغير.`:`محاكاة فتح ${item.name}. لم يتم تشغيل برنامج.`);
}
function togglePreview(){captureCaret();state.togglePreview();renderPanel();}

panel.addEventListener('click',event=>{
  const row=event.target.closest('[data-result]');
  if(row){captureCaret();state.select(row.dataset.result);renderResults();focusQuery();return;}
  const view=event.target.closest('button[data-view]')?.dataset.view;
  if(view){switchView(view);return;}
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action==='retry'){$('#simulate-open-failure').checked=false;state.error=null;execute();}
  if(action==='close')close();
  if(action==='execute')execute();
  if(action==='preview')togglePreview();
  if(action==='clear'){captureCaret();state.query('');state.filter='all';state.reconcile();renderPanel();}
  if(action==='pin'){captureCaret();state.pin();renderPanel();status('تغيّر تثبيت العنصر التجريبي.');}
  if(action==='delete'){captureCaret();state.remove();renderPanel();status('حُذف عنصر تجريبي. تراجع متاح حتى الحذف التالي أو إعادة التحميل.');}
  if(action==='undo'){captureCaret();state.restore();renderPanel();status('رجع العنصر بنفس محتواه وحالة تثبيته.');}
  if(action==='filter'){captureCaret();state.filter=state.filter==='all'?'pinned':'all';state.reconcile();renderPanel();}
});
panel.addEventListener('dblclick',event=>{if(event.target.closest('[data-result]'))execute();});
panel.addEventListener('keydown',event=>{
  if(event.isComposing)return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss();}
  else if(event.target===$('#d-query')&&(event.key==='ArrowDown'||event.key==='ArrowUp')){
    event.preventDefault();captureCaret();state.move(event.key==='ArrowDown'?1:-1);renderResults();
    $('#d-results [aria-selected=true]')?.scrollIntoView({block:'nearest'});
  }
  else if(event.target===$('#d-query')&&event.key==='Enter'){
    event.preventDefault();if(event.shiftKey)togglePreview();else if(!event.ctrlKey&&!event.altKey)execute();
  }
});
panel.addEventListener('cancel',event=>{event.preventDefault();dismiss();});

$('#draft').addEventListener('select',rememberContext);
$('#draft').addEventListener('focus',()=>{contextKind='desktop';contextElement=$('#draft');});
$('#draft').addEventListener('input',()=>$('#draft-status').textContent='المسودة اتغيرت داخل التجربة فقط');
$('#open-command').addEventListener('pointerdown',event=>{rememberContext();event.preventDefault();});
$('#open-command').addEventListener('click',()=>open('apps'));
$('#scenario-media').addEventListener('click',()=>{
  const active=$('#scenario-media').getAttribute('aria-pressed')!=='true';
  $('#scenario-media').setAttribute('aria-pressed',String(active));referenceMessage('media',{active});
});
$('#apply-bindings').addEventListener('click',()=>{
  const ok=bindingSettings.apply({launcher:$('#launcher-binding').value,clipboard:$('#clipboard-binding').value},$('#simulate-conflict').checked);
  const errors={duplicate:'الاختصاران متطابقان. اختر اختصارين مختلفين؛ الإعداد السابق ما زال فعالًا.',conflict:'تعارض تجريبي. لم يُطبّق الاختصار؛ الإعداد السابق ما زال فعالًا.',unsupported:'اختصار غير مدعوم في هذه التجربة.'};
  $('#binding-status').classList.toggle('error',!ok);
  $('#binding-status').textContent=ok?`فعال داخل الصفحة: ${bindingSettings.value.launcher}. لا تسجيل على Windows.`:errors[bindingSettings.error];
  if(ok)referenceMessage('bindings',{bindings:bindingSettings.value});
});
function invokeFeature(feature,fromReference=false){
  if(feature==='launcher'&&state.open&&state.view==='apps'){close();return;}
  open(feature==='clipboard'?'clipboard':'apps',fromReference);
}
document.addEventListener('keydown',event=>{
  if(event.isComposing||event.repeat)return;
  if(matchesBinding(event,bindingSettings.value.launcher)){event.preventDefault();invokeFeature('launcher');}
  else if(matchesBinding(event,bindingSettings.value.clipboard)){event.preventDefault();invokeFeature('clipboard');}
  else if(state.open&&event.altKey&&!event.ctrlKey&&!event.shiftKey&&['Digit1','Digit2'].includes(event.code)){
    event.preventDefault();switchView(event.code==='Digit1'?'apps':'clipboard');
  }
  else if(state.open&&event.key==='Escape'&&!panel.contains(document.activeElement)){event.preventDefault();close(false);}
});
document.addEventListener('pointerdown',event=>{
  if(!state.open||panel.contains(event.target)||event.target.closest('.v03-tools'))return;
  close(false);
});
window.addEventListener('blur',()=>{if(state.open)close(false);});
window.addEventListener('message',event=>{
  if(event.source!==reference.contentWindow||event.origin!==location.origin||event.data?.channel!=='bloom-v03-reference')return;
  const data=event.data;
  if(data.kind==='region'){
    const clip=$('#original-notch-clip');clip.replaceChildren();
    for(const r of data.rects||[]){
      if(![r.x,r.y,r.width,r.height].every(Number.isFinite))continue;
      const rect=document.createElementNS('http://www.w3.org/2000/svg','rect');
      for(const [k,v] of Object.entries(r))if(['x','y','width','height'].includes(k))rect.setAttribute(k,String(v));
      clip.append(rect);
    }
    // Clipping follows the original region. Palette placement is captured on invocation only.
  }
  if(data.kind==='ready'){$('#notch-ready').textContent='مكونات الأصل · بيانات محاكاة';referenceMessage('bindings',{bindings:bindingSettings.value});}
  if(data.kind==='snapshot'){
    $('#timer-state').textContent=data.timer||'غير مضبوط';$('#media-state').textContent=data.mediaPlaying?'تعمل تجريبيًا':'متوقفة';$('#last-panel').textContent=data.lastPanel;
  }
  if(data.kind==='shortcut')invokeFeature(data.feature,true);
  if(data.kind==='interaction'&&state.open)close(false);
  if(data.kind==='mock-action')status(data.text);
});
reference.addEventListener('load',()=>referenceMessage('bindings',{bindings:bindingSettings.value}));
$('#draft').focus({preventScroll:true});$('#draft').setSelectionRange(0,0);
const params=new URLSearchParams(location.search);
if(params.get('view')==='clipboard')state.switchView('clipboard');
if(params.get('q'))state.query(params.get('q'));
if(params.get('open')==='1')open(state.view);
