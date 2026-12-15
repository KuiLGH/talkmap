import {cardSize} from './map-model.mjs';
export function setupResizing({getCard,getZoom,saveCard,onChange,onGesture,readWidth,saveWidth,onError}){
  const detail=document.getElementById('detail'),handle=document.getElementById('detail-resize');let drag=null;
  const width=value=>Math.max(280,Math.min(1400,innerWidth-(innerWidth>820?document.querySelector('.sidebar').getBoundingClientRect().width+220:80),value));
  function panel(value,persist=false){const value2=width(value);detail.style.setProperty('--detail-width',value2+'px');document.getElementById('detail-deck')?.style.setProperty('--detail-width',value2+'px');handle.setAttribute('aria-valuenow',String(Math.round(value2)));if(persist)saveWidth(value2);onChange();}
  panel(readWidth());
  document.addEventListener('pointerdown',e=>{const grip=e.target.closest('.card-resize,#detail-resize');if(!grip||e.button!==0)return;
    const el=grip.closest('.card'),c=el&&getCard(el.dataset.id);if(el&&!c)return;
    e.preventDefault();e.stopPropagation();drag={grip,el,c,start:{x:e.clientX,y:e.clientY},size:c?cardSize(c):null,width:document.getElementById('detail-deck').getBoundingClientRect().width,zoom:getZoom(),pointer:e.pointerId};onGesture(true);grip.setPointerCapture(e.pointerId);
  },true);
  document.addEventListener('pointermove',e=>{if(!drag)return;e.preventDefault();e.stopPropagation();const d=drag;if(d.c){Object.assign(d.c,cardSize({width:d.size.width+(e.clientX-d.start.x)/d.zoom,height:d.size.height+(e.clientY-d.start.y)/d.zoom}));d.el.style.width=d.c.width+'px';d.el.style.height=d.c.height+'px';onChange();}else panel(d.width+d.start.x-e.clientX);},true);
  async function finish(cancel=false){if(!drag)return;const d=drag;drag=null;if(d.grip.hasPointerCapture(d.pointer))d.grip.releasePointerCapture(d.pointer);if(cancel){if(d.c){Object.assign(d.c,d.size);d.el.style.width=d.size.width+'px';d.el.style.height=d.size.height+'px';}else panel(d.width);}onGesture(false);
    try{if(!cancel){if(d.c)await saveCard(d.c);else panel(document.getElementById('detail-deck').getBoundingClientRect().width,true);}}catch(e){onError(e.message);}onChange();
  }
  document.addEventListener('pointerup',e=>{if(drag){e.stopPropagation();e.preventDefault();finish();}},true);
  document.addEventListener('pointercancel',()=>finish(true),true);window.addEventListener('blur',()=>finish(true));
  document.addEventListener('keydown',e=>{
    if(drag&&e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(true);return;}
    const grip=e.target.closest('.card-resize,#detail-resize');if(!grip||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key))return;e.preventDefault();e.stopPropagation();
    if(grip===handle){panel(e.key==='Home'?420:document.getElementById('detail-deck').getBoundingClientRect().width+(e.key==='ArrowLeft'?24:e.key==='ArrowRight'?-24:0),true);return;}
    const c=getCard(grip.closest('.card').dataset.id);if(c){Object.assign(c,cardSize(e.key==='Home'?{}:{width:c.width+(e.key==='ArrowRight'?24:e.key==='ArrowLeft'?-24:0),height:c.height+(e.key==='ArrowDown'?24:e.key==='ArrowUp'?-24:0)}));saveCard(c).catch(e=>onError(e.message));}
  },true);
  handle.addEventListener('dblclick',()=>panel(420,true));window.addEventListener('resize',()=>panel(readWidth()));
}

// This fixed pane is independent of the right-hand deck and canvas coordinates.
export function setupFloatingResize(win,{read,write,cancelFlight}){
  const grip=win.querySelector('#floating-resize'),key='floating-reader-width';
  let drag=null,frame=0;
  const saved=read(key,null);
  if(Number.isFinite(saved)&&saved>0)win.style.width=saved+'px';

  // CSS constrains the saved width on smaller screens without losing the preference.
  new ResizeObserver(()=>{
    if(!win.offsetWidth)return;
    const style=getComputedStyle(win);
    grip.setAttribute('aria-valuemin',Math.round(parseFloat(style.minWidth)));
    grip.setAttribute('aria-valuemax',Math.round(parseFloat(style.maxWidth)));
    grip.setAttribute('aria-valuenow',win.offsetWidth);
    grip.setAttribute('aria-valuetext',win.offsetWidth+' 像素');
  }).observe(win);

  function save(width){
    win.style.width=width==null?'':width+'px';
    write(key,width==null?null:win.offsetWidth);
  }
  function finish(cancel){
    if(!drag)return;
    const d=drag;
    drag=null;
    cancelAnimationFrame(frame);
    frame=0;
    if(cancel||d.next===d.width)win.style.width=d.original;
    else save(d.next);
    delete grip.dataset.dragging;
    if(grip.hasPointerCapture(d.id))grip.releasePointerCapture(d.id);
  }
  const cancel=()=>finish(true);
  grip.addEventListener('pointerdown',event=>{
    if(drag||!event.isPrimary||event.button!==0)return;
    event.preventDefault();
    event.stopPropagation();
    cancelFlight();
    grip.focus({preventScroll:true});
    grip.setPointerCapture(event.pointerId);
    const width=win.offsetWidth;
    drag={id:event.pointerId,start:event.clientX,width,next:width,original:win.style.width};
    grip.dataset.dragging='';
  });
  grip.addEventListener('pointermove',event=>{
    if(event.pointerId!==drag?.id)return;
    drag.next=Math.max(0,drag.width+event.clientX-drag.start);
    if(!frame)frame=requestAnimationFrame(()=>{
      frame=0;
      if(drag)win.style.width=drag.next+'px';
    });
  });
  grip.addEventListener('pointerup',event=>{
    if(event.pointerId!==drag?.id)return;
    drag.next=Math.max(0,drag.width+event.clientX-drag.start);
    finish(false);
  });
  grip.addEventListener('lostpointercapture',cancel);
  grip.addEventListener('pointercancel',cancel);
  window.addEventListener('blur',cancel);
  window.addEventListener('resize',cancel);
  grip.addEventListener('dblclick',()=>save(null));
  grip.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&drag)cancel();
    else if(!drag&&event.key==='Home')save(null);
    else if(!drag&&['ArrowLeft','ArrowRight'].includes(event.key)){
      save(win.offsetWidth+(event.key==='ArrowRight'?24:-24));
    }else return;
    event.preventDefault();
    event.stopPropagation();
  });
  return cancel;
}
