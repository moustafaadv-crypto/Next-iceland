import {createSession,concepts} from '../model.mjs';

const key=document.body.dataset.concept;
const concept=concepts[key];
const state=createSession(key);
const params=new URLSearchParams(location.search);
let contextElement,contextRange=[0,0,'none'],closingTimer=null,feedbackTimer=null;
let screen=1,fullscreen=false;
const $=s=>document.querySelector(s);
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths={
 search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/>',
 clipboard:'<rect x="5" y="5" width="14" height="16" rx="3"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6m-6 4h4"/>',
 arrow:'<path d="m8 5 7 7-7 7M4 12h11"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>',
 expand:'<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6m0 6 7-7"/>',
 collapse:'<path d="M20 10h-6V4m0 6 7-7M4 14h6v6m0-6-7 7"/>',
 copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
 note:'<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8m-8 4h5"/>',
 monitor:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
 battery:'<rect x="2" y="6" width="17" height="12" rx="3"/><path d="M22 10v4M6 10v4m4-4v4m4-4v4"/>',
 pin:'<path d="m8 3 8 0-1 6 4 4v2H5v-2l4-4Zm4 12v7"/>',
 keyboard:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 13h.1m4 0h.1m4 0h.1m4 0h.1M8 16h8"/>',
 check:'<path d="m5 12 4 4L19 6"/>',
 windows:'<path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/>'
};
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||paths.search}</svg>`;
const appIcon=(item,large=false)=>`<span class="app-icon ${item.tone} ${large?'large':''}" aria-hidden="true">${esc(item.glyph)}</span>`;

document.body.classList.add('concept-'+key);
$('#app').innerHTML=`
<header class="lab-bar"><a class="lab-logo" href="index.html" target="_top" aria-label="العودة إلى مقارنة الاتجاهات"><span class="bloom-mark">✳</span>bloom <span class="lab-version">next / UX LAB</span></a><div class="concept-label"><span class="letter">${concept.letter}</span><span>${concept.name}</span></div><span class="simulation"><span class="dot"></span>محاكاة تفاعلية · بيانات تجريبية</span></header>
<main class="desktop" id="desktop" aria-label="سطح مكتب Windows تجريبي">
  <div class="wall-art" aria-hidden="true"></div>
  <div class="monitor-tag">${icon('monitor')}<span class="screen-id" id="screen-id">01</span><span id="screen-description">ACTIVE DISPLAY / DESIGN</span></div>
  <div class="desktop-tools"><label>الشاشة <select id="monitor-select" aria-label="الشاشة النشطة التجريبية"><option value="1">01 · تصميم</option><option value="2">02 · مراجع</option></select></label><label><input id="fullscreen-toggle" type="checkbox">ملء الشاشة</label></div>
  <div class="island-anchor"><button class="island-trigger" id="island-trigger" aria-expanded="false" aria-controls="surface"><span><span class="mini-art">♪</span><span id="island-text">${key==='b'?'مساحتك هادية':'مساحتك أقرب'}</span></span><span class="battery">${icon('clipboard')}${icon('battery')}82%</span></button></div>
  <aside class="background-note"><span class="overline">YOUR NEXT SMALL THING</span><p>الفكرة في الوصول.<br>والرجوع لشغلك.</p><small>اكتب في المسودة، افتح Bloom، وبعدين جرّب Escape.</small></aside>
  <section class="workspace-context" aria-label="سياق العمل السابق"><header class="editor-titlebar"><span>${icon('note')}Studio Notes · draft.txt</span><span class="window-buttons" aria-hidden="true">− □ ×</span></header><div class="editor-body"><p class="editor-kicker">BLOOM / PRODUCT EXPLORATION</p><h1>مساحة أهدى للأفكار.</h1><div class="editor-meta"><span class="editor-avatar">م</span><span>مسودة شخصية تجريبية</span><span>الأحد، 29 نوفمبر 2026</span></div><label for="draft" class="draft-label">ملاحظاتي</label><textarea id="draft" class="draft-input" spellcheck="false">هنراجع تجربة الوصول للبرامج، ونرجع لنفس مكان الكتابة بعد إغلاق البحث.</textarea></div><footer class="editor-footer"><span class="context-status"><span class="dot"></span><span id="context-status">مسودة داخل المعاينة فقط</span></span><span>بدون حفظ على الجهاز</span></footer></section>
  <section class="fullscreen-label" aria-label="عرض ملء الشاشة التجريبي">${icon('monitor')}<strong>عرض بملء الشاشة</strong><p>Bloom لا يظهر تلقائيًا. افتحه باختصار أو زر التجربة.</p><button id="fullscreen-context" class="fullscreen-context">استكمال العرض التجريبي</button></section>
  <div class="open-actions"><button class="launch-button" id="open-apps">${icon('search')}البحث في البرامج <kbd>Ctrl Shift Space</kbd></button><button class="launch-button secondary-launch" id="open-clips">${icon('clipboard')}الكليب بورد <kbd>Ctrl Alt V</kbd></button></div>
  <nav class="taskbar" aria-label="دوك تجريبي"><button id="mock-start" aria-label="قائمة بداية تجريبية">${icon('windows')}</button><span class="app-icon amber" aria-hidden="true">▱</span><span class="app-icon sage" aria-hidden="true">G</span><span class="app-icon blue" aria-hidden="true">Ps</span><span class="app-icon sage" aria-hidden="true">F</span><span class="bar-sep"></span><button id="dock-search" aria-label="البحث من الدوك">${icon('search')}</button></nav>
  <div id="feedback" class="feedback" role="status" aria-live="polite" hidden></div>
  <footer class="lab-status"><span id="dismissal-status" role="status" aria-live="polite">جاهز للتجربة · الاختصارات تعمل داخل هذه الصفحة فقط</span><span>MOCK APPS / NO CLIPBOARD ACCESS / V01</span></footer>
</main>
<dialog id="surface" class="surface quick" aria-label="${concept.name} — البحث والكليب بورد"></dialog>`;

const surface=$('#surface');
contextElement=$('#draft');
function feedback(text){clearTimeout(feedbackTimer);$('#feedback').textContent=text;$('#feedback').hidden=false;feedbackTimer=setTimeout(()=>$('#feedback').hidden=true,5200);}
function rememberContext(){const active=document.activeElement;if(active===contextElement&&active instanceof HTMLTextAreaElement)contextRange=[active.selectionStart,active.selectionEnd,active.selectionDirection];}
$('#draft').addEventListener('select',()=>{contextRange=[$('#draft').selectionStart,$('#draft').selectionEnd,$('#draft').selectionDirection];});
$('#draft').addEventListener('input',()=>{$('#context-status').textContent='المسودة اتغيرت داخل التجربة';});
$('#draft').addEventListener('focus',()=>contextElement=$('#draft'));
$('#fullscreen-context').addEventListener('focus',()=>contextElement=$('#fullscreen-context'));

function captureCaret(){const input=$('#query');if(input)state.views[state.view].caret=[input.selectionStart,input.selectionEnd,input.selectionDirection];}
function focusQuery(){const input=$('#query');if(!input)return;input.focus({preventScroll:true});const [start,end,direction]=state.views[state.view].caret;input.setSelectionRange(start,end,direction);}
function modeIsModal(){return key==='b'||state.mode==='workspace';}
function syncDialog(){
  const modal=modeIsModal();
  if(surface.open&&surface.dataset.modal!==String(modal))surface.close();
  surface.classList.toggle('workspace',state.mode==='workspace');surface.classList.toggle('quick',state.mode==='quick');
  surface.dataset.modal=String(modal);
  if(!surface.open){if(modal)surface.showModal();else surface.show();}
  $('#desktop').classList.add('surface-open');$('#island-trigger').setAttribute('aria-expanded','true');
}
function open(view){clearTimeout(closingTimer);surface.classList.remove('closing');rememberContext();state.show(view);$('#feedback').hidden=true;renderSurface();$('#dismissal-status').textContent=`${view==='apps'?'البحث':'الكليب بورد'} مفتوح على الشاشة ${screen} · بيانات تجريبية`;}
function restoreContext(){const target=contextElement&&contextElement.getClientRects().length?contextElement:(fullscreen?$('#fullscreen-context'):$('#draft'));target.focus({preventScroll:true});if(target instanceof HTMLTextAreaElement)target.setSelectionRange(...contextRange);}
function closeSurface(restore=true){
  state.open=false;clearTimeout(closingTimer);surface.classList.add('closing');
  const finish=()=>{surface.close();surface.classList.remove('closing');$('#desktop').classList.remove('surface-open');$('#island-trigger').setAttribute('aria-expanded','false');if(restore)restoreContext();};
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)finish();else closingTimer=setTimeout(finish,130);
  $('#dismissal-status').textContent='تم الإغلاق · البحث والاختيار محفوظان · رجعنا للسياق السابق';
}
function dismiss(){captureCaret();const next=state.dismiss();if(next==='quick'){renderSurface();$('#dismissal-status').textContent='رجعنا للجزيرة · نفس البحث والاختيار ومؤشر الكتابة';}else closeSurface(true);}
function transition(expand){captureCaret();if(expand)state.expand();else state.collapse();renderSurface();$('#dismissal-status').textContent=expand?'نفس البحث والاختيار في مساحة أوسع':'رجعنا للجزيرة بنفس البحث والاختيار';}
function switchView(view){captureCaret();state.switchView(view);renderSurface();}

function renderSurface(){
  const clipboard=state.view==='clipboard',workspace=state.mode==='workspace';
  surface.innerHTML=`
  <header class="surface-heading"><span class="surface-brand"><span class="bloom-mark">✳</span>bloom<span class="surface-subtitle">${key==='b'?'command':workspace?'workspace':'space'}</span>${key==='c'?`<span class="mode-label">${workspace?'مساحة الأوامر':'وصول سريع'}</span>`:''}</span><span class="heading-actions">${key==='c'?`<button class="icon-button" data-action="${workspace?'collapse':'expand'}" aria-label="${workspace?'تصغير إلى الجزيرة':'التوسيع إلى مساحة الأوامر'}" title="${workspace?'العودة للجزيرة':'Ctrl + Enter'}">${icon(workspace?'collapse':'expand')}</button>`:''}<button class="icon-button" data-action="dismiss" aria-label="${key==='c'&&workspace?'العودة إلى الجزيرة':'إغلاق Bloom'}">${icon('close')}</button></span></header>
  <nav class="surface-tabs" aria-label="وضع البحث"><button class="view-tab ${!clipboard?'active':''}" data-view="apps" aria-pressed="${!clipboard}">${icon('search')}البرامج<kbd>Alt 1</kbd></button><button class="view-tab ${clipboard?'active':''}" data-view="clipboard" aria-pressed="${clipboard}">${icon('clipboard')}الكليب بورد<kbd>Alt 2</kbd></button></nav>
  ${key==='c'&&workspace?'<div class="surface-context-line"><span>الجزيرة <span aria-hidden="true">←</span> <b>مساحة الأوامر</b></span><span>السياق محفوظ</span></div>':''}
  <div class="searchbox">${icon(clipboard?'clipboard':'search')}<input id="query" class="query-input" type="text" role="combobox" autocomplete="off" spellcheck="false" maxlength="160" aria-label="${clipboard?'البحث في سجل النسخ التجريبي':'البحث في البرامج التجريبية'}" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="true" aria-controls="results" aria-describedby="result-count" placeholder="${clipboard?'ابحث في اللي نسخته…':'اسم برنامج… بالعربي أو بالإنجليزي'}" value="${esc(state.views[state.view].query)}"><button class="icon-button query-clear" data-action="clear" aria-label="مسح البحث">${icon('close')}</button></div>
  <div class="surface-main">${key==='b'?`<nav class="result-rail" aria-label="مصادر البحث"><button class="rail-button ${!clipboard?'active':''}" data-view="apps" aria-pressed="${!clipboard}">${icon('search')}البرامج</button><button class="rail-button ${clipboard?'active':''}" data-view="clipboard" aria-pressed="${clipboard}">${icon('clipboard')}الحافظة</button><span class="rail-note"><kbd>Alt 1 / 2</kbd><br>بدّل الوضع<br>من غير ما تمسح بحثك.</span></nav>`:''}<section class="results-column" aria-label="نتائج البحث"><div class="results-label"><span id="result-count" role="status" aria-live="polite"></span>${clipboard?`<button class="filter-toggle" data-action="filter" aria-pressed="${state.filter==='pinned'}">${icon('pin')}المثبت</button>`:'<span class="mock-label">قائمة برامج تجريبية</span>'}</div><div id="results" class="results" role="listbox" aria-label="${clipboard?'نتائج الحافظة':'اقتراحات البرامج'}"></div><div id="disclosure"></div></section><aside class="inspector" id="inspector" aria-label="تفاصيل العنصر المختار"></aside></div>
  ${key==='c'&&!workspace?'<div class="hybrid-breadcrumb"><span>للقوائم الطويلة وقراءة التفاصيل</span><button data-action="expand">مساحة أوسع '+icon('expand')+' <kbd>Ctrl ↵</kbd></button></div>':''}
  <footer class="surface-footer"><div class="footer-hints"><span><kbd>↑ ↓</kbd> اختيار</span><span><kbd>↵</kbd> ${clipboard?'نسخ':'فتح'}</span><span><kbd>Esc</kbd> ${key==='c'&&workspace?'للجزيرة':'رجوع'}</span></div><button class="activate-button" id="activate" data-action="activate">${icon(clipboard?'copy':'arrow')}<span>${clipboard?'نسخ تجريبي':'فتح تجريبي'}</span></button></footer>`;
  const input=$('#query');
  input.addEventListener('input',()=>{state.query(input.value);renderResults();});
  input.addEventListener('select',captureCaret);
  input.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();captureCaret();state.move(event.key==='ArrowDown'?1:-1);renderResults();$('#results [aria-selected="true"]')?.scrollIntoView({block:'nearest'});}
    else if(event.key==='Enter'&&!event.ctrlKey){event.preventDefault();captureCaret();activate();}
  });
  renderResults();syncDialog();focusQuery();
}

function renderResults(){
  const list=state.visible(),all=state.results(),selected=state.selected(),clipboard=state.view==='clipboard';
  state.views[state.view].selected=selected?.id||null;
  $('#result-count').textContent=all.length?`${all.length} ${clipboard?'عناصر':'نتائج'}${list.length<all.length?` · ظاهر ${list.length}`:''}`:'لا توجد نتائج';
  $('#query').setAttribute('aria-expanded',String(!!list.length));
  if(selected)$('#query').setAttribute('aria-activedescendant','result-'+selected.id);else $('#query').removeAttribute('aria-activedescendant');
  $('#results').innerHTML=list.length?list.map(item=>`<div class="result" id="result-${item.id}" role="option" aria-selected="${item.id===selected?.id}" data-result="${item.id}">${appIcon(item)}<span class="result-copy"><span class="result-name" dir="auto">${esc(item.name)}</span><span class="result-meta" dir="auto">${esc(clipboard?item.text:(item.ar+' · برنامج تجريبي'))}</span></span><span class="result-arrow" aria-hidden="true">${item.pinned?icon('pin'):item.id===selected?.id?'↵':icon('arrow')}</span></div>`).join(''):`<div class="empty">${icon('search')}<strong>مفيش نتيجة مطابقة.</strong><p>جرّب اسمًا أقصر${clipboard?' أو ألغِ فلتر المثبت.':'، زي «فوتوشوب» أو photo.'}</p><button data-action="clear">مسح البحث${state.filter==='pinned'?' والفلتر':''}</button></div>`;
  const more=all.length>list.length;
  $('#disclosure').innerHTML=key==='a'&&more?`<button class="more-results" data-action="expand"><span>عرض كل النتائج (${all.length})</span><span>↓</span></button>`:key==='a'&&state.views[state.view].expanded?'<button class="more-results" data-action="collapse"><span>عرض مختصر</span><span>↑</span></button>':'';
  $('#activate').disabled=!selected;
  renderInspector(selected);
}
function renderInspector(item){
  const inspector=$('#inspector');if(!inspector)return;
  if(!item){inspector.innerHTML='<span class="inspector-type">معاينة</span><p>اختار نتيجة لعرض تفاصيلها.</p>';return;}
  if(state.view==='apps')inspector.innerHTML=`<span class="inspector-type">برنامج · بيانات تجريبية</span>${appIcon(item,true)}<h3 dir="auto">${esc(item.name)}</h3><p>${esc(item.ar)}</p><p>${esc(item.detail)}</p><div class="mock-path">Mock catalog / ${esc(item.id)}<br>لا توجد قراءة لملفات جهازك.</div><p class="inspector-actions">Enter لاختيار البرنامج والرجوع للمسودة.</p>`;
  else inspector.innerHTML=`<span class="inspector-type">${esc(item.kind)} · ${esc(item.time)}</span><h3>${esc(item.name)}</h3><p>${esc(item.source)}</p><div class="clip-preview" dir="auto">${esc(item.text)}</div><div class="inspector-actions"><button class="pin-button" data-action="pin" aria-pressed="${item.pinned}">${icon('pin')}${item.pinned?'إلغاء التثبيت':'تثبيت العنصر'}</button></div>`;
}
function activate(){
  const item=state.selected();if(!item)return;
  const text=state.view==='apps'?`محاكاة فتح ${item.name}. لم يتم تشغيل أي برنامج.`:`محاكاة نسخ «${item.name}». حافظة جهازك لم تتغير.`;
  captureCaret();closeSurface(true);feedback(text);
  $('#dismissal-status').textContent='الإجراء تمت محاكاته · رجعنا للسياق السابق';
}
surface.addEventListener('click',event=>{
  const result=event.target.closest('[data-result]');if(result){state.views[state.view].selected=result.dataset.result;renderResults();focusQuery();return;}
  const tab=event.target.closest('[data-view]');if(tab){switchView(tab.dataset.view);return;}
  const action=event.target.closest('[data-action]')?.dataset.action;
  if(action==='dismiss')dismiss();
  if(action==='clear'){state.query('');state.filter='all';renderSurface();}
  if(action==='activate')activate();
  if(action==='expand')transition(true);
  if(action==='collapse')transition(false);
  if(action==='filter'){captureCaret();state.filter=state.filter==='all'?'pinned':'all';state.reconcile();renderSurface();}
  if(action==='pin'){const item=state.selected();if(item){item.pinned=!item.pinned;renderResults();focusQuery();}}
});
surface.addEventListener('dblclick',event=>{if(event.target.closest('[data-result]'))activate();});
surface.addEventListener('cancel',event=>{event.preventDefault();dismiss();});
surface.addEventListener('keydown',event=>{
  if(event.isComposing)return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();dismiss();}
  else if(event.ctrlKey&&event.key==='Enter'&&key==='c'){event.preventDefault();event.stopPropagation();transition(state.mode!=='workspace');}
});
// Retain the prior editor focus on pointer invocation; keyboard buttons remain focusable.
for(const id of ['open-apps','open-clips','dock-search','island-trigger']){
  $('#'+id).addEventListener('pointerdown',event=>{rememberContext();event.preventDefault();});
  $('#'+id).onclick=()=>{if(id==='island-trigger'&&state.open)dismiss();else open(id==='open-clips'?'clipboard':id==='island-trigger'?state.view:'apps');};
}
$('#mock-start').onclick=()=>feedback('قائمة البداية هنا شكل توضيحي فقط.');
document.addEventListener('pointerdown',event=>{
  if(!state.open||modeIsModal()||surface.contains(event.target)||event.target.closest('.island-trigger,.open-actions,.taskbar,.desktop-tools'))return;
  captureCaret();closeSurface(false);
});
document.addEventListener('keydown',event=>{
  if(event.isComposing)return;
  if(event.ctrlKey&&event.shiftKey&&!event.altKey&&event.code==='Space'){event.preventDefault();if(event.repeat)return;if(state.open){captureCaret();closeSurface(true);}else open('apps');}
  if(event.ctrlKey&&event.altKey&&!event.shiftKey&&event.code==='KeyV'){event.preventDefault();if(!event.repeat)open('clipboard');}
  if(event.altKey&&!event.ctrlKey&&!event.shiftKey&&['Digit1','Digit2'].includes(event.code)&&state.open){event.preventDefault();switchView(event.code==='Digit1'?'apps':'clipboard');}
});
$('#monitor-select').onchange=event=>{if(state.open)closeSurface(false);screen=Number(event.target.value);$('#screen-id').textContent=String(screen).padStart(2,'0');$('#screen-description').textContent=screen===1?'ACTIVE DISPLAY / DESIGN':'ACTIVE DISPLAY / REFERENCES';$('#dismissal-status').textContent=`محاكاة الشاشة ${screen} · نفس المسودة والبحث محفوظان؛ لا نقل نافذة حقيقية`;};
$('#fullscreen-toggle').onchange=event=>{if(state.open)closeSurface(false);fullscreen=event.target.checked;$('#desktop').classList.toggle('fullscreen',fullscreen);contextElement=fullscreen?$('#fullscreen-context'):$('#draft');$('#dismissal-status').textContent=fullscreen?'ملء شاشة تجريبي · الظهور بطلب صريح فقط':'عدنا لسطح المكتب التجريبي';};
window.addEventListener('blur',()=>{if(state.open){captureCaret();closeSurface(false);}});
$('#draft').focus({preventScroll:true});
$('#draft').setSelectionRange(0,0);
if(params.get('view')==='clipboard')state.view='clipboard';
if(params.get('q'))state.query(params.get('q'));
if(params.get('wide')==='1')state.expand();
if(params.get('open')==='1')open(state.view);
