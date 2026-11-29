import {matchesBinding} from '../v03-model.mjs';
// A browser fixture at the API boundary. No production Notch handlers are edited.
const fixture={
  'bloom-first-run':'done','bloom-app-version':'3.10.1','bloom-notch-mode':'fixed',
  'bloom-notch-devices-enabled':'true','bloom-notch-remember-panel':'true',
  'bloom-notch-default-panel':'calendar','bloom-notch-last-panel':'calendar',
  'bloom-notch-battery-percentage':'true','bloom-time-format-24h':'true',
  'bloom-timer-sound-enabled':'false','bloom-weather-lat':'30','bloom-weather-lon':'31',
  'bloom-weather-city':'Demo city','bloom-theme':'dark'
};
const store={...fixture};
const storage={getItem:key=>store[key]??null,setItem:(key,value)=>{store[key]=String(value);},removeItem:key=>{delete store[key];},clear:()=>{for(const key of Object.keys(store))delete store[key];},key:i=>Object.keys(store)[i]??null};
Object.defineProperty(storage,'length',{get:()=>Object.keys(store).length});
Object.defineProperty(window,'localStorage',{value:storage});
Object.defineProperty(window,'sessionStorage',{value:storage});
Object.defineProperty(navigator,'getBattery',{value:async()=>({level:.82,charging:false,addEventListener(){},removeEventListener(){}})});
// Even original weather/announcement hooks run against in-memory responses.
window.fetch=async input=>{
  const url=String(input);
  const body=url.includes('open-meteo')?{current:{temperature_2m:22,weather_code:0,is_day:1}}:
    url.includes('ipapi')||url.includes('ipwho')?{latitude:30,longitude:31,city:'Demo city',success:true}:{};
  return new Response(JSON.stringify(body),{status:200,headers:{'Content-Type':'application/json'}});
};

const listeners=new Map();
const post=(kind,data={})=>parent.postMessage({channel:'bloom-v03-reference',kind,...data},location.origin);
const emitLocal=(name,payload)=>{for(const fn of listeners.get(name)||[])fn({event:name,payload,id:0});};
export async function listen(name,fn){
  if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);
  if(name==='media-update')queueMicrotask(()=>fn({payload:{...media},event:name,id:0}));
  return ()=>listeners.get(name)?.delete(fn);
}
export async function emit(name,payload){emitLocal(name,payload);}
export async function emitTo(_target,name,payload){emitLocal(name,payload);}
export const getVersion=async()=> '3.10.1';
export const getCurrentWebviewWindow=()=>({label:'main',isVisible:async()=>true,setFocus:async()=>{},listen,
  onDragDropEvent:async()=>()=>{},onFocusChanged:async()=>()=>{},setIgnoreCursorEvents:async()=>{}});
export const enable=async()=>{};
export const disable=async()=>{};
export const isEnabled=async()=>false;
export const convertFileSrc=()=>'';
export const openUrl=async()=>post('mock-action',{text:'فتح رابط من الـNotch: محاكاة فقط.'});
export const writeText=async()=>post('mock-action',{text:'نسخ من الـNotch: محاكاة فقط؛ حافظة الجهاز لم تتغير.'});
export const startDrag=async()=>post('mock-action',{text:'سحب ملفات النظام غير ممثل في المتصفح.'});
const pc={present:true,percent:82,plugged_in:false,charging:false,seconds_left:14400,seconds_to_full:null};
const devices=[{id:'demo-headphones',name:'Studio headphones',kind:'audio',form:'headphones',connected:true,battery:76}];
const wifi={enabled:true,connected:true,ssid:'Studio · mock',signal:88};
let volume=.45,brightness=65;
const artwork='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="128" height="128" fill="#405c44"/><circle cx="64" cy="64" r="34" fill="#bdd4a9"/><circle cx="64" cy="64" r="9" fill="#405c44"/></svg>');
let media={title:'Quiet Workspace',artist:'Bloom Lab · simulated media',is_playing:false,has_media:false,artwork:[artwork],position_ms:42000,duration_ms:240000,seek_enabled:true};
export async function invoke(command,args={}){
  switch(command){
    case 'load_settings':return {...store};
    case 'settings_file_readable':return false;
    case 'save_setting':store[args.key]=String(args.value);emitLocal('settings-changed',{key:args.key,value:args.value});return null;
    case 'set_window_region':post('region',{rects:args.rects});return null;
    case 'get_battery_details':return {...pc};
    case 'get_battery_saver_state':return false;
    case 'get_bluetooth_state':return true;
    case 'bluetooth_list_devices':return devices.map(x=>({...x}));
    case 'usb_list_devices':case 'jack_list_devices':return [];
    case 'get_device_looks':return {};
    case 'get_wifi_status':return {...wifi};
    case 'wifi_list_networks':case 'wifi_scan':return {networks:[{ssid:wifi.ssid,signal:88,security:'wpa2',connected:true,saved:true}],location_denied:false};
    case 'get_volume_state':return {volume,is_muted:false};
    case 'get_brightness':return brightness;
    case 'get_cpu_usage':return 12;
    case 'get_ram_usage':return 34;
    case 'get_disk_space':return 58;
    case 'get_network_speed':return [128,512];
    case 'get_system_accent_color':return '#007aff';
    case 'get_update_state':return {available:false};
    case 'keyboard_layouts':return [{id:'en',label:'EN',active:true},{id:'ar',label:'AR',active:false}];
    case 'shelf_prune':return args.paths||[];
    case 'shelf_thumbnail':case 'shelf_drag_icon':return null;
    case 'media_play_pause':media={...media,has_media:true,is_playing:!media.is_playing};emitLocal('media-update',media);return null;
    case 'media_next':case 'media_previous':media={...media,title:media.title==='Quiet Workspace'?'Small Hours':'Quiet Workspace'};emitLocal('media-update',media);return null;
    case 'media_seek':media={...media,position_ms:args.positionMs??args.position_ms??0};emitLocal('media-update',media);return null;
    case 'set_volume':volume=args.volume;emitLocal('volume-change',{volume,is_muted:false});return null;
    case 'set_brightness':brightness=args.brightness;emitLocal('brightness-change',{brightness});return null;
    case 'set_wifi_state':wifi.enabled=args.enabled;emitLocal('wifi-changed',{});return null;
    case 'get_cursor_position':return {x:-1,y:-1};
    default:
      if(/^(open_|restart_|wifi_|bluetooth_(pair|unpair|set)|select_keyboard)/.test(command))post('mock-action',{text:`${command} · محاكاة فقط؛ لا تأثير على Windows.`});
      return null;
  }
}

let restoreNode=null,restoreRange=null,bindings={launcher:'Ctrl+Shift+Space',clipboard:'none'};
window.addEventListener('keydown',event=>{
  if(event.isComposing||event.repeat)return;
  const feature=matchesBinding(event,bindings.launcher)?'launcher':matchesBinding(event,bindings.clipboard)?'clipboard':null;
  if(!feature)return;
  event.preventDefault();event.stopPropagation();restoreNode=document.activeElement;
  restoreRange=restoreNode instanceof HTMLInputElement||restoreNode instanceof HTMLTextAreaElement?[restoreNode.selectionStart,restoreNode.selectionEnd,restoreNode.selectionDirection]:null;
  post('shortcut',{feature});
},true);
window.addEventListener('pointerdown',()=>post('interaction'),true);
window.addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==location.origin||event.data?.channel!=='bloom-v03-host')return;
  const {kind}=event.data;
  if(kind==='bindings')bindings=event.data.bindings;
  if(kind==='media'){
    media={...media,has_media:event.data.active,is_playing:event.data.active};emitLocal('media-update',media);
  }
  if(kind==='restore-focus'&&restoreNode?.isConnected){
    restoreNode.focus({preventScroll:true});if(restoreRange)restoreNode.setSelectionRange(...restoreRange);
  }
});
// Fixtures keep the original visualizer alive without recording sound.
setInterval(()=>{
  if(media.is_playing){
    const t=performance.now()/450;
    emitLocal('audio-visualization',{frequencies:Array.from({length:64},(_,i)=>.13+.64*Math.abs(Math.sin(t+i*.31)))});
  }
},90);
setInterval(()=>{
  const clock=document.querySelector('.compact-timer')?.textContent?.trim()||document.querySelector('.timer-clock')?.textContent?.replace(/\s/g,'')||'';
  post('snapshot',{timer:clock,mediaPlaying:media.is_playing,mediaTitle:media.title,lastPanel:store['bloom-notch-last-panel']||'calendar',
    view:document.querySelector('.calendar-timer-content')?'calendar':document.querySelector('.connected-devices-panel')?'devices':document.querySelector('.cc-content')?'controls':'compact'});
},1000);
post('ready');
