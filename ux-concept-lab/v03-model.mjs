import {createContextualSession} from './contextual-model.mjs';

export const DEFAULT_BINDINGS=Object.freeze({launcher:'Ctrl+Shift+Space',clipboard:'none'});
const allowed=new Set(['Ctrl+Shift+Space','Ctrl+Alt+Space','Ctrl+Alt+V','none']);
export function matchesBinding(event,binding){
  if(!binding||binding==='none')return false;
  const parts=binding.split('+'),key=parts.at(-1),code=key==='Space'?'Space':'Key'+key;
  return event.code===code&&!!event.ctrlKey===parts.includes('Ctrl')&&!!event.shiftKey===parts.includes('Shift')&&!!event.altKey===parts.includes('Alt')&&!event.metaKey;
}
export function validateBindings(next,conflict=false){
  if(!allowed.has(next.launcher)||next.launcher==='none'||!allowed.has(next.clipboard))return 'unsupported';
  if(next.launcher===next.clipboard)return 'duplicate';
  return conflict?'conflict':null;
}
export function createBindingSettings(){
  const s={value:{...DEFAULT_BINDINGS},error:null};
  s.apply=(next,conflict=false)=>{s.error=validateBindings(next,conflict);if(!s.error)s.value={...next};return !s.error;};
  return s;
}
export function createIndependentSession(){
  const s=createContextualSession();s.entry='command';s.error=null;
  // The launcher owns no Notch state, mount handles, timers or media objects.
  s.activate=feature=>{s.show('command',feature==='clipboard'?'clipboard':'apps');s.error=null;};
  return s;
}
