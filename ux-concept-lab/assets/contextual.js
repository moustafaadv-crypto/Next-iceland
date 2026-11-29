import {createContextualSession} from '../contextual-model.mjs';

const state=createContextualSession();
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
<header class="lab-bar"><a class="lab-logo" href="index.html" target="_top" aria-label="العودة إلى مقارنة الاتجاهات"><span class="bloom-mark">✳</span>bloom <span class="lab-version">next / UX LAB V02</span></a><span class="concept-label"><span class="letter">D</span><bdi>Contextual Hybrid</bdi></span><span class="simulation"><span class="dot"></span>بيانات وإجراءات تجريبية</span></header>
<main id="desktop" class="desktop" aria-label="سطح مكتب تجريبي للمفهوم D">
  <div class="wall-art" aria-hidden="true"></div>
  <div class="monitor-tag">${icon('monitor')}<span class="screen-id" id="screen-id">01</span><span id="screen-description">ACTIVE DISPLAY / DESIGN</span></div>
  <div class="desktop-tools"><label>الشاشة <select id="monitor-select" aria-label="الشاشة النشطة التجريبية"><option value="1">01 · تصميم</option><option value="2">02 · مراجع</option></select></label><label><input id="fullscreen-toggle" type="checkbox">ملء الشاشة</label></div>
  <div class="island-anchor"><div class="d-island"><button id="island-trigger" aria-expanded="false" aria-controls="d-panel" aria-haspopup="dialog"><span class="mini-art">✳</span>مساحتك أقرب<span class="d-island-status">82%</span></button><button id="island-search" class="d-island-search" aria-label="البحث من الجزيرة" aria-haspopup="dialog">${icon('search')}</button></div></div>
  <aside class="background-note"><span class="overline">TWO ENTRIES. ONE CONTEXT.</span><p>على قدّ المهمة.<br>في مكانها المناسب.</p><small>الجزيرة للماوس. لوحة الأوامر للكيبورد. والمعاينة لما تحتاج تقرأ.</small></aside>
  <section class="workspace-context" aria-label="سياق العمل السابق"><header class="editor-titlebar"><span>Studio Notes · draft.txt</span><span class="window-buttons" aria-hidden="true">− □ ×</span></header><div class="editor-body"><p class="editor-kicker">BLOOM / PRODUCT EXPLORATION</p><h1>مساحة أهدى للأفكار.</h1><div class="editor-meta"><span class="editor-avatar">م</span><span>مسودة تجريبية</span><span>29 نوفمبر 2026</span></div><label class="draft-label" for="draft">ملاحظاتي</label><textarea id="draft" class="draft-input" dir="auto" spellcheck="false">هنراجع تجربة الوصول للبرامج، ونرجع لنفس مكان الكتابة بعد إغلاق البحث.</textarea></div><footer class="editor-footer"><span id="draft-status">المسودة في ذاكرة الصفحة فقط</span><span>بدون حفظ</span></footer></section>
  <section class="d-fullscreen-label"><h2>عرض ملء الشاشة التجريبي</h2><p>الجزيرة مخفية. الظهور بطلب صريح فقط.</p><button id="fullscreen-context">استكمال العرض التجريبي</button></section>
  <div class="d-entry-controls"><button id="open-island">${icon('island')}بحث من الجزيرة</button><button id="open-command">${icon('keyboard')}لوحة الأوامر ${shortcut('Ctrl','Shift','Space')}</button><button id="demo-preview">${icon('preview')}جرّب مهمة تحتاج معاينة</button></div>
  <nav class="taskbar" aria-label="دوك تجريبي"><button id="dock-search" aria-label="البحث من الدوك">${icon('search')}</button><span class="app-icon amber" aria-hidden="true">▱</span><span class="app-icon sage" aria-hidden="true">G</span><span class="app-icon blue" aria-hidden="true">Ps</span><span class="app-icon sage" aria-hidden="true">F</span></nav>
  <div id="feedback" class="d-feedback" role="status" aria-live="polite" hidden></div>
  <footer class="lab-status"><span id="dismissal-status" role="status" aria-live="polite">اختصارات تجريبية داخل الصفحة فقط · جرّب الجزيرة أو Ctrl + Shift + Space</span><span>MOCK DATA / NO CLIPBOARD ACCESS / V02</span></footer>
</main>
<dialog id="d-panel" class="d-panel" aria-label="Bloom D — البحث والحافظة"></dialog>`;

const panel=$('#d-panel');
let contextElement=$('#draft'),contextRange=[0,0,'none'],closeTimer,feedbackTimer;
let fullscreen=false;
const status=text=>$('#dismissal-status').textContent=text;

function rememberContext(){
  const active=document.activeElement;
  if(active===$('#draft')){contextElement=active;contextRange=[active.selectionStart,active.selectionEnd,active.selectionDirection];}
  else if(active===$('#fullscreen-context'))contextElement=active;
}
function restoreContext(){
  const target=contextElement?.getClientRects().length?contextElement:(fullscreen?$('#fullscreen-context'):$('#draft'));
  target.focus({preventScroll:true});
  if(target instanceof HTMLTextAreaElement)target.setSelectionRange(...contextRange);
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
  const modal=state.entry==='command';
  if(panel.open&&panel.dataset.modal!==String(modal))panel.close();
  panel.dataset.entry=state.entry;panel.dataset.view=state.view;panel.dataset.preview=String(state.preview);panel.dataset.modal=String(modal);
  if(!panel.open){if(modal)panel.showModal();else panel.show();}
  $('#desktop').classList.add('surface-open');$('#island-trigger').setAttribute('aria-expanded','true');
}
function open(entry,view=state.view){
  if(state.open)captureCaret();else rememberContext();
  clearTimeout(closeTimer);panel.classList.remove('d-closing');$('#feedback').hidden=true;
  state.show(entry,view);renderPanel();
  status(`${entry==='island'?'بحث من الجزيرة':'لوحة الأوامر'} · نفس البحث والاختيار · محاكاة`);
}
function transfer(){captureCaret();state.transfer(state.entry==='island'?'command':'island');renderPanel();status('انتقلنا بنفس البحث والاختيار ومؤشر الكتابة.');}
function close(restore=true){
  captureCaret();state.open=false;state.preview=false;clearTimeout(closeTimer);
  panel.classList.add('d-closing');
  const finish=()=>{panel.close();panel.classList.remove('d-closing');$('#desktop').classList.remove('surface-open');$('#island-trigger').setAttribute('aria-expanded','false');if(restore)restoreContext();};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)finish();else closeTimer=setTimeout(finish,110);
  status(restore?'تم الإغلاق · رجعنا لنفس موضع الكتابة.':'تم الإغلاق · البحث محفوظ عند الرجوع.');
}
function dismiss(){captureCaret();if(state.preview){state.dismiss();renderPanel();status('أغلقنا المعاينة فقط · البحث والاختيار محفوظان.');}else close();}
function switchView(view){captureCaret();state.switchView(view);renderPanel();}

function renderPanel(){
  const clip=state.view==='clipboard';
  panel.innerHTML=`
  <header class="d-heading"><span class="d-brand"><span class="bloom-mark">✳</span>bloom<span class="d-origin">${state.entry==='island'?'من الجزيرة':'لوحة الأوامر'}</span></span><span class="d-heading-tools"><button class="d-transfer" data-action="transfer" aria-label="${state.entry==='island'?'نقل البحث إلى لوحة الأوامر':'نقل البحث إلى الجزيرة'}">${icon(state.entry==='island'?'keyboard':'island')}${state.entry==='island'?'للوحة الأوامر':'للجزيرة'}</button><button class="d-close" data-action="close" aria-label="إغلاق البحث بالكامل">${icon('close')}</button></span></header>
  <nav class="d-tabs" aria-label="مصادر البحث"><button class="d-tab" data-view="apps" aria-pressed="${!clip}">${icon('search')}البرامج ${shortcut('Alt','1')}</button><button class="d-tab" data-view="clipboard" aria-pressed="${clip}">${icon('clipboard')}الحافظة ${shortcut('Alt','2')}</button></nav>
  <div class="d-searchbox">${icon(clip?'clipboard':'search')}<input id="d-query" class="d-query" role="combobox" dir="auto" aria-label="${clip?'البحث في الحافظة التجريبية':'البحث في البرامج التجريبية'}" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="true" aria-controls="d-results" aria-describedby="d-count" autocomplete="off" spellcheck="false" maxlength="160" placeholder="${clip?'عنوان أو كلمة من النص…':'برنامج بالعربي أو بالإنجليزي…'}" value="${escapeHtml(state.current().query)}"><button class="d-clear" data-action="clear" aria-label="مسح البحث">${icon('close')}</button></div>
  <div class="d-middle"><div class="d-count"><span id="d-count" role="status" aria-live="polite"></span>${clip?`<button class="filter-toggle" data-action="filter" aria-pressed="${state.filter==='pinned'}">المثبت فقط</button>`:'<span>قائمة برامج تجريبية</span>'}</div><div class="d-results" id="d-results" role="listbox" aria-label="${clip?'عناصر الحافظة':'اقتراحات البرامج'}"></div>
  ${clip?`<div class="d-clip-tools"><button data-action="preview" id="d-preview-toggle" aria-expanded="${state.preview}" aria-controls="d-preview" title="Shift + Enter">${icon('preview')}معاينة ${shortcut('Shift','↵')}</button><button data-action="pin" id="d-pin">${icon('pin')}تثبيت</button><button data-action="delete" id="d-delete" class="d-delete">${icon('trash')}حذف</button></div><section id="d-preview" class="d-preview" aria-label="معاينة العنصر المختار" hidden></section>`:''}
  <div id="d-undo-slot"></div></div>
  <footer class="d-footer"><div class="d-hints"><span><span class="d-shortcut"><kbd>↑</kbd><kbd>↓</kbd></span>اختيار</span><span>${shortcut('↵')}${clip?'نسخ':'فتح'}</span><span>${shortcut('Esc')}<span id="d-escape-hint">${state.preview?'إغلاق المعاينة':'رجوع'}</span></span></div><button id="d-execute" class="d-execute" data-action="execute">${icon(clip?'copy':'arrow')}${clip?'نسخ تجريبي':'فتح تجريبي'}</button></footer>`;
  $('#d-query').addEventListener('input',event=>{state.query(event.target.value);renderResults();$('#d-results').scrollTop=0;});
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
  panel.dataset.preview=String(state.preview);
  $('#d-escape-hint').textContent=state.preview?'إغلاق المعاينة':'رجوع';
  // A single result never leaves a stale scroll position from a longer list.
  if(list.length<3)$('#d-results').scrollTop=0;
}
function execute(){
  const item=state.selected();if(!item)return;
  const clip=state.view==='clipboard';
  close();feedback(clip?`محاكاة نسخ «${item.name}». حافظة جهازك لم تتغير.`:`محاكاة فتح ${item.name}. لم يتم تشغيل برنامج.`);
}
function togglePreview(){captureCaret();state.togglePreview();renderPanel();}

panel.addEventListener('click',event=>{
  const row=event.target.closest('[data-result]');
  if(row){captureCaret();state.select(row.dataset.result);renderResults();focusQuery();return;}
  const view=event.target.closest('button[data-view]')?.dataset.view;
  if(view){switchView(view);return;}
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action==='transfer')transfer();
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
$('#draft').addEventListener('focus',()=>{contextElement=$('#draft');});
$('#draft').addEventListener('input',()=>$('#draft-status').textContent='المسودة اتغيرت داخل التجربة فقط');
$('#fullscreen-context').addEventListener('focus',()=>contextElement=$('#fullscreen-context'));
for(const id of ['island-trigger','island-search','open-island','open-command','dock-search','demo-preview']){
  $('#'+id).addEventListener('pointerdown',event=>{rememberContext();event.preventDefault();});
  $('#'+id).addEventListener('click',()=>{
    if(id==='demo-preview'){open('island','clipboard');state.query('تسليم');state.preview=false;renderPanel();status('مهمة المعاينة: اقرأ المسودة والمعتمد، ثم انسخ الموعد الصحيح.');}
    else if(id==='island-trigger'&&state.open&&state.entry==='island')close();
    else open(id==='open-command'?'command':'island',id==='island-search'||id==='dock-search'?'apps':state.view);
  });
}
document.addEventListener('keydown',event=>{
  if(event.isComposing)return;
  if(event.ctrlKey&&event.shiftKey&&!event.altKey&&event.code==='Space'){
    event.preventDefault();if(event.repeat)return;
    if(state.open&&state.entry==='command')close();else open('command');
  }
  else if(event.ctrlKey&&event.altKey&&!event.shiftKey&&event.code==='KeyV'){
    event.preventDefault();if(!event.repeat)open(state.open?state.entry:'command','clipboard');
  }
  else if(state.open&&event.altKey&&!event.ctrlKey&&!event.shiftKey&&['Digit1','Digit2'].includes(event.code)){
    event.preventDefault();switchView(event.code==='Digit1'?'apps':'clipboard');
  }
});
document.addEventListener('pointerdown',event=>{
  if(!state.open||state.entry==='command'||panel.contains(event.target)||event.target.closest('.island-anchor,.d-entry-controls,.taskbar,.desktop-tools'))return;
  close(false);
});
window.addEventListener('blur',()=>{if(state.open)close(false);});
$('#monitor-select').addEventListener('change',event=>{
  if(state.open)close(false);$('#screen-id').textContent=event.target.value.padStart(2,'0');
  $('#screen-description').textContent=event.target.value==='1'?'ACTIVE DISPLAY / DESIGN':'ACTIVE DISPLAY / REFERENCES';
  status('شاشة تجريبية مختلفة · البحث والمسودة محفوظان؛ لا نقل لنافذة حقيقية.');
});
$('#fullscreen-toggle').addEventListener('change',event=>{
  if(state.open)close(false);fullscreen=event.target.checked;$('#desktop').classList.toggle('fullscreen',fullscreen);
  contextElement=fullscreen?$('#fullscreen-context'):$('#draft');status(fullscreen?'ملء شاشة تجريبي · الظهور بطلب صريح.':'عدنا لسطح المكتب التجريبي.');
});
$('#draft').focus({preventScroll:true});$('#draft').setSelectionRange(0,0);
const params=new URLSearchParams(location.search);
if(params.get('view')==='clipboard')state.switchView('clipboard');
if(params.get('q'))state.query(params.get('q'));
if(params.get('preview')==='1')state.togglePreview();
if(params.get('open')==='1')open(params.get('entry')==='command'?'command':'island');
