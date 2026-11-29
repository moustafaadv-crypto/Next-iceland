import {concepts as originalConcepts} from '../model.mjs';
const concepts={...originalConcepts,d:{letter:'D',name:'Contextual Hybrid',tagline:'مدخلان. نفس السياق. تفاصيل عند الطلب.',description:'الجزيرة تفتح بحثًا مرتبطًا بها. اختصار الكيبورد يفتح لوحة مستقلة. البحث والاختيار والحافظة ينتقلون معك، والمعاينة اختيارية للحافظة فقط.',tradeoff:'أقل مساحة فارغة ومعاينة عند الحاجة، مقابل ضرورة فهم مدخلين لنفس الحالة. التوصية للتقييم؛ لم يتم اعتماد تصميم إنتاجي.'}};
concepts['d-v03']={letter:'D V03',name:'Original Notch + Launcher',tagline:'الـNotch الأصلي. وقدرات مستقلة.',description:'مكونات الـNotch الأصلية ببيانات محاكاة، ولوحة أوامر مستقلة بالكيبورد. لا بحث أو أزرار جديدة في الـNotch. الحافظة والمعاينة داخل اللوحة فقط.',tradeoff:'بساطة مدخل واحد؛ مع ضرورة اختبار تعايش التركيز والاختصارات على Windows. إطار المرجع في المتصفح لا يثبت تطابقًا بصريًا أو أداءً أصليًا.'};
const $=selector=>document.querySelector(selector);
let active='d-v03';
function select(key){
  const concept=concepts[key];if(!concept)return;active=key;
  document.querySelectorAll('[data-concept]').forEach(button=>{const selected=button.dataset.concept===key;button.classList.toggle('selected',selected);button.setAttribute('aria-pressed',String(selected));});
  for(const [id,value] of Object.entries({'active-letter':concept.letter,'active-name':concept.name,'active-tagline':concept.tagline,'active-description':concept.description,'active-tradeoff':concept.tradeoff,'active-frame-label':`${concept.letter} / ${concept.name}`}))$('#'+id).textContent=value;
  $('#standalone-link').href=`concept-${key}.html`;
  let frame=$('#frame-'+key);
  if(!frame){frame=document.createElement('iframe');frame.id='frame-'+key;frame.src=`concept-${key}.html?open=1`;frame.title=`${concept.letter} — ${concept.name} interactive prototype`;$('#frame-stack').append(frame);}
  document.querySelectorAll('iframe').forEach(item=>{item.hidden=item!==frame;item.setAttribute('aria-hidden',String(item!==frame));});
}
document.querySelectorAll('[data-concept]').forEach(button=>button.addEventListener('click',()=>select(button.dataset.concept)));
$('#restart-frame').onclick=()=>{const frame=$('#frame-'+active);frame.src=`concept-${active}.html?open=1`;};
select('d-v03');
