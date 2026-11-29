// One session, two presentations. Imports V01 data/matching without altering it.
import {apps, initialClips, search} from './model.mjs';

export const previewClips = [
  {id:'delivery-draft',name:'تسليم الواجهة · مسودة',text:'Bloom / Interface handoff\n\nالحالة: مسودة للمراجعة — لا تُستخدم للتسليم.\nالنطاق: بحث البرامج وحافظة النصوص.\nالمطلوب: مراجعة رجوع التركيز، ثم تأكيد النص العربي.\nموعد المراجعة التجريبي: الثلاثاء، 10:00.\n\nهذه ملاحظات تجريبية لتوضيح أهمية قراءة المحتوى قبل النسخ.',kind:'نص طويل',glyph:'≡',tone:'neutral',pinned:false,source:'مستند التسليم التجريبي',time:'منذ دقيقة'},
  {id:'delivery-final',name:'تسليم الواجهة · معتمد',text:'Bloom / Interface handoff\n\nالحالة: معتمد للتسليم.\nالنطاق: بحث البرامج وحافظة النصوص.\nالمطلوب: إرسال النص العربي بعد مراجعة ترتيب الاختصارات واتجاهها.\nموعد التسليم التجريبي: الخميس، 14:00.\n\nملاحظة: احتفظ بالبحث والعنصر المختار عند الانتقال بين الجزيرة ولوحة الأوامر. المعاينة اختيارية؛ لا تفتح تلقائيًا عند اختيار برنامج.',kind:'نص طويل',glyph:'≡',tone:'sage',pinned:false,source:'مستند التسليم التجريبي',time:'الآن'}
];

export function createContextualSession(){
  const s={open:false,entry:'island',view:'apps',preview:false,filter:'all',undo:null,
    clips:[...initialClips,...previewClips].map(x=>({...x})),
    views:{apps:{query:'',selected:null,caret:[0,0,'none']},clipboard:{query:'',selected:null,caret:[0,0,'none']}}};
  s.current=()=>s.views[s.view];
  s.results=()=>search(s.view==='apps'?apps:s.clips.filter(x=>s.filter!=='pinned'||x.pinned),s.current().query);
  s.selected=()=>s.results().find(x=>x.id===s.current().selected)||null;
  s.reconcile=()=>{if(!s.selected())s.current().selected=s.results()[0]?.id||null;if(!s.selected())s.preview=false;};
  s.show=(entry,view=s.view)=>{s.open=true;s.entry=entry;s.view=view;if(view!=='clipboard')s.preview=false;s.reconcile();};
  s.transfer=entry=>{s.entry=entry;};
  s.switchView=view=>{s.view=view;s.preview=false;s.reconcile();};
  s.query=value=>{const v=s.current();v.query=value.slice(0,160);v.caret=[v.query.length,v.query.length,'none'];v.selected=null;s.reconcile();};
  s.select=id=>{if(s.results().some(x=>x.id===id))s.current().selected=id;};
  s.move=delta=>{const list=s.results();if(!list.length)return;const index=Math.max(0,list.findIndex(x=>x.id===s.current().selected));s.current().selected=list[(index+delta+list.length)%list.length].id;};
  s.togglePreview=()=>{if(s.view==='clipboard'&&s.selected())s.preview=!s.preview;};
  s.pin=()=>{const item=s.selected();if(s.view!=='clipboard'||!item)return;item.pinned=!item.pinned;s.reconcile();};
  s.remove=()=>{
    const item=s.selected();if(s.view!=='clipboard'||!item)return null;
    const index=s.clips.findIndex(x=>x.id===item.id),resultIndex=s.results().findIndex(x=>x.id===item.id);
    s.undo={item,index};s.clips.splice(index,1);
    const remaining=s.results();s.current().selected=remaining[Math.min(resultIndex,remaining.length-1)]?.id||null;
    if(!s.selected())s.preview=false;
    return item;
  };
  s.restore=()=>{if(!s.undo)return null;const {item,index}=s.undo;s.clips.splice(Math.min(index,s.clips.length),0,item);s.undo=null;if(s.view==='clipboard'&&s.results().some(x=>x.id===item.id))s.current().selected=item.id;s.reconcile();return item;};
  s.dismiss=()=>{if(s.preview){s.preview=false;return 'preview';}s.open=false;return 'context';};
  s.reconcile();
  return s;
}
