// Design-only mock data. No installed-app reads, native calls, or clipboard API.
export const apps = [
  {id:'photos',name:'Microsoft Photos',ar:'الصور',aliases:'photos صور الصور',glyph:'▧',tone:'sky',detail:'عارض الصور · مثال تجريبي'},
  {id:'photoshop',name:'Adobe Photoshop',ar:'فوتوشوب',aliases:'photoshop photo ps فوتوشوب فوتو شوب',glyph:'Ps',tone:'blue',detail:'تصميم الصور · مثال تجريبي'},
  {id:'illustrator',name:'Adobe Illustrator',ar:'إليستريتور',aliases:'illustrator ai اليستريتور إليستريتور',glyph:'Ai',tone:'amber',detail:'تصميم متجهي · مثال تجريبي'},
  {id:'figma',name:'Figma',ar:'فيجما',aliases:'figma فيجما فيغما',glyph:'F',tone:'sage',detail:'تصميم الواجهات · مثال تجريبي'},
  {id:'chrome',name:'Google Chrome',ar:'جوجل كروم',aliases:'google chrome كروم جوجل',glyph:'G',tone:'sage',detail:'متصفح الويب · مثال تجريبي'},
  {id:'code',name:'Visual Studio Code',ar:'فيجوال ستوديو كود',aliases:'visual studio code vscode vsc كود فيجوال',glyph:'⌁',tone:'blue',detail:'محرر أكواد · مثال تجريبي'},
  {id:'blender',name:'Blender',ar:'بلندر',aliases:'blender بلندر',glyph:'B',tone:'amber',detail:'تصميم ثلاثي الأبعاد · مثال تجريبي'},
  {id:'explorer',name:'File Explorer',ar:'مستكشف الملفات',aliases:'file explorer files ملفات مستكشف',glyph:'▱',tone:'amber',detail:'إدارة الملفات · مثال تجريبي'},
  {id:'notes',name:'Notepad',ar:'المفكرة',aliases:'notepad notes مفكرة المفكره ملاحظات',glyph:'≡',tone:'sky',detail:'محرر نصوص · مثال تجريبي'},
  {id:'terminal',name:'Windows Terminal',ar:'الطرفية',aliases:'terminal windows ترمنال طرفية تيرمنال',glyph:'>_',tone:'neutral',detail:'سطر أوامر · مثال تجريبي'}
];
export const initialClips = [
  {id:'brief',name:'ملخص المشروع',text:'هوية هادئة. خطوة أقل للوصول للبرنامج، ورجوع واضح للشغل.',kind:'نص',glyph:'≡',tone:'sage',pinned:true,source:'مسودة الملاحظات',time:'الآن'},
  {id:'link',name:'رابط ملف التصميم',text:'https://example.com/bloom/design-brief',kind:'رابط',glyph:'↗',tone:'sky',pinned:false,source:'المتصفح التجريبي',time:'منذ دقيقتين'},
  {id:'color',name:'لون Bloom',text:'#BDD4A9',kind:'نص',glyph:'#',tone:'sage',pinned:true,source:'لوحة الألوان',time:'منذ 5 دقائق'},
  {id:'handoff',name:'Design handoff',text:'Keep the query, selection and caret when changing surfaces.',kind:'نص',glyph:'≡',tone:'neutral',pinned:false,source:'مستند تجريبي',time:'منذ 8 دقائق'},
  {id:'code',name:'مقتطف كود',text:'const focus = "one thing at a time";',kind:'كود',glyph:'{}',tone:'amber',pinned:false,source:'محرر الأكواد التجريبي',time:'منذ 12 دقيقة'},
  {id:'todo',name:'مهمة اليوم',text:'راجع مسار الكيبورد وحالات عدم وجود نتائج.',kind:'نص',glyph:'✓',tone:'neutral',pinned:false,source:'مسودة الملاحظات',time:'منذ 15 دقيقة'}
];
export const concepts = {
  a:{letter:'A',name:'Island Native',tagline:'المكان المألوف. مساحة تكبر عند الطلب.',description:'بحث وحافظة يتفرعان من الـNotch نفسه. ثلاثة اقتراحات أولًا، وقائمة أطول عندما تحتاجها.',rationale:'استمرارية بصرية مع Bloom، وظهور تدريجي يحافظ على هدوء الشاشة.',tradeoff:'الهوية واضحة، لكن القوائم الطويلة تحتاج كشفًا إضافيًا، والوصول للحافة العليا قد يبطّئ حركة الماوس.'},
  b:{letter:'B',name:'Command First',tagline:'اكتب، اختار، وارجع لشغلك.',description:'لوحة مستقلة في مجال النظر، بقائمة نتائج كاملة. الحافظة وضع مستقل داخل نفس اللوحة.',rationale:'نموذج واحد سهل الحفظ للكيبورد، بدون انتقال بين أحجام أو أماكن.',tradeoff:'أوضح نقطة بداية للمهام المتكررة، مع حضور أقل لشخصية الجزيرة ومقاطعة بصرية أكبر أثناء الفتح.'},
  c:{letter:'C',name:'Adaptive Hybrid',tagline:'خفيف في اللحظة. أوسع لما تحتاج.',description:'جزيرة صغيرة للاختيار السريع، ومساحة أوامر بتفاصيل عند التوسّع. البحث والاختيار ومؤشر الكتابة ينتقلون معك.',rationale:'يجمع الوصول السريع مع مساحة لقراءة النصوص الطويلة والإجراءات الإضافية.',tradeoff:'أعلى مرونة، لكنه يحتاج تعلم مستويين للإغلاق، وضبطًا دقيقًا للتركيز وحفظ السياق.'}
};
export function normalize(text){return text.normalize('NFKD').replace(/[\u064b-\u065f\u0670\u0300-\u036f]/g,'').replace(/[أإآ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').toLowerCase().trim();}
export function search(items,query){const terms=normalize(query).split(/\s+/).filter(Boolean);return items.filter(item=>terms.every(term=>normalize([item.name,item.ar,item.aliases,item.text].filter(Boolean).join(' ')).includes(term)));}
export function createSession(concept){
  if(!concepts[concept])throw Error('Unknown concept');
  const session={concept,open:false,mode:concept==='b'?'palette':'quick',view:'apps',filter:'all',clips:initialClips.map(x=>({...x})),views:{apps:{query:'',selected:null,caret:[0,0,'none'],expanded:false},clipboard:{query:'',selected:null,caret:[0,0,'none'],expanded:false}}};
  session.results=()=>search(session.view==='apps'?apps:session.clips.filter(x=>session.filter!=='pinned'||x.pinned),session.views[session.view].query);
  session.visible=()=>{const all=session.results();return session.mode==='workspace'||concept==='b'||(concept==='a'&&session.views[session.view].expanded)?all:all.slice(0,3);};
  session.selected=()=>session.visible().find(x=>x.id===session.views[session.view].selected)||session.visible()[0]||null;
  session.reconcile=()=>{const visible=session.visible();if(!visible.some(x=>x.id===session.views[session.view].selected))session.views[session.view].selected=visible[0]?.id||null;};
  session.show=(view=session.view)=>{session.open=true;session.view=view;session.reconcile();};
  session.switchView=view=>{session.view=view;session.reconcile();};
  session.query=value=>{const current=session.views[session.view];current.query=value.slice(0,160);current.expanded=false;current.selected=null;current.caret=[current.query.length,current.query.length,'none'];session.reconcile();};
  session.move=delta=>{const list=session.visible();if(!list.length)return;const i=Math.max(0,list.findIndex(x=>x.id===session.selected()?.id));session.views[session.view].selected=list[(i+delta+list.length)%list.length].id;};
  session.expand=()=>{if(concept==='c')session.mode='workspace';else if(concept==='a')session.views[session.view].expanded=true;session.reconcile();};
  session.collapse=()=>{session.mode=concept==='b'?'palette':'quick';if(concept==='a')session.views[session.view].expanded=false;/* keep selected item visible on return */if(concept==='c'&&session.results().findIndex(x=>x.id===session.views[session.view].selected)>2)session.views[session.view].expanded=true;};
  session.dismiss=()=>{if(concept==='c'&&session.mode==='workspace'){session.collapse();return 'quick';}session.open=false;return 'context';};
  // Hybrid quick mode keeps the chosen result in its 3-row window after collapse.
  if(concept==='c')session.visible=()=>{const all=session.results();if(session.mode==='workspace')return all;const chosen=all.findIndex(x=>x.id===session.views[session.view].selected);return chosen>2?all.slice(chosen-2,chosen+1):all.slice(0,3);};
  return session;
}
