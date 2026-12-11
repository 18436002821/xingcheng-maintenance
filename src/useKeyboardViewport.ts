import {useEffect,type RefObject} from 'react';

// Use the visible viewport in embedded mobile browsers. Scroll only on focus
// or keyboard resize, never on a user's scroll gesture.
export function useKeyboardViewport(ref:RefObject<HTMLDivElement|null>){
 useEffect(()=>{
  const modal=ref.current,overlay=modal?.parentElement;
  if(!modal||!overlay)return;
  const viewport=window.visualViewport;
  const media=window.matchMedia('(max-width:760px)');
  let revealTimer:ReturnType<typeof setTimeout>|undefined;
  let frame=0;
  const textField=(el:Element|null)=>el instanceof HTMLTextAreaElement||(el instanceof HTMLInputElement&&!['button','submit','reset','checkbox','radio','file','hidden','date','month','time','color','range'].includes(el.type));
  function reveal(){
   const field=document.activeElement;
   if(!media.matches||!modal||!modal.contains(field)||!textField(field))return;
   // Single scroll container while editing: do not move the underlying page.
   const rect=field!.getBoundingClientRect(),box=modal.getBoundingClientRect();
   const head=modal.querySelector('.modal-head')?.getBoundingClientRect().height||0;
   const top=box.top+head+16,bottom=box.bottom-24;
   const available=Math.max(44,bottom-top);
   let delta=0;
   if(rect.height>available)delta=rect.top-top;
   else if(rect.bottom>bottom)delta=rect.bottom-bottom;
   else if(rect.top<top)delta=rect.top-top;
   if(Math.abs(delta)>1)modal.scrollTop+=delta;
  }
  function sync(){
   if(!modal||!overlay)return;
   const editing=media.matches&&modal.contains(document.activeElement)&&textField(document.activeElement);
   modal.classList.toggle('keyboard-editing',editing);
   overlay.style.setProperty('--visible-height',`${viewport?.height||window.innerHeight}px`);
   overlay.style.setProperty('--visible-top',`${viewport?.offsetTop||0}px`);
  }
  function schedule(){sync();clearTimeout(revealTimer);cancelAnimationFrame(frame);frame=requestAnimationFrame(reveal);revealTimer=setTimeout(()=>{sync();reveal()},300)}
  function focusOut(){clearTimeout(revealTimer);revealTimer=setTimeout(()=>{sync();/* Preserve scroll position when the keyboard closes. */},80)}
  function visibleScroll(){sync()}
  schedule();
  modal.addEventListener('focusin',schedule);modal.addEventListener('focusout',focusOut);
  viewport?.addEventListener('resize',schedule);viewport?.addEventListener('scroll',visibleScroll);
  window.addEventListener('resize',schedule);
  return()=>{clearTimeout(revealTimer);cancelAnimationFrame(frame);modal.removeEventListener('focusin',schedule);modal.removeEventListener('focusout',focusOut);viewport?.removeEventListener('resize',schedule);viewport?.removeEventListener('scroll',visibleScroll);window.removeEventListener('resize',schedule)};
 },[ref]);
}
