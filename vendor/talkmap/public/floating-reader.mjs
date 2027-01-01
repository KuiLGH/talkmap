import {setupDocuments} from './documents-ui.mjs';
import {setupFloatingResize} from './resizing.mjs';
import {setupDetailRich} from './detail-rich.mjs';
import {showWebsitePreview} from './website-preview.mjs';
export function returnedReaderStack(stack,id){const rest=stack.filter(r=>r.cardId!==id);const item={cardId:id};if(!rest.length)return [item];return [...rest.slice(0,-1),item,rest.at(-1)];}

// The window-bar tabs keep insertion order. Only the current reader mounts its document or history.
export function setupFloatingReader({api,getProject,getCard,getSurface,onChange,renderNative,onDock,onReturn,onNative,onAnnotations,onApprovals,onAnswer,onError,read,write}){
  const rail=document.createElement('nav');
  rail.id='left-reader-tabs';
  rail.setAttribute('aria-label','左侧详情');
  rail.hidden=true;
  rail.innerHTML=`<button type="button" data-slide="-1" aria-label="查看前面的浮窗标题" hidden>‹</button>
    <div class="floating-tab-strip"></div>
    <button type="button" data-slide="1" aria-label="查看后面的浮窗标题" hidden>›</button>`;
  document.querySelector('#workspace-header .breadcrumbs').append(rail);
  const strip=rail.querySelector('.floating-tab-strip');
  const arrows=rail.querySelectorAll('[data-slide]');
  function checkOverflow(){
    const overflow=strip.scrollWidth>rail.clientWidth+1;
    for(const btn of arrows){
      btn.hidden=!overflow;
      btn.disabled=btn.dataset.slide==='-1'?strip.scrollLeft<1:strip.scrollLeft+strip.clientWidth>=strip.scrollWidth-1;
    }
  }
  for(const btn of arrows)btn.onclick=()=>strip.scrollBy({left:Number(btn.dataset.slide)*Math.max(95,strip.clientWidth*.75)});
  strip.addEventListener('scroll',checkOverflow,{passive:true});
  strip.addEventListener('wheel',e=>{
    if(e.ctrlKey||e.metaKey||Math.abs(e.deltaY)<=Math.abs(e.deltaX)||strip.scrollWidth<=strip.clientWidth)return;
    e.preventDefault();strip.scrollLeft+=e.deltaY;
  },{passive:false});
  new ResizeObserver(()=>{
    checkOverflow();
    strip.querySelector('[aria-pressed="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }).observe(rail);
  const win=document.createElement('aside');
  win.id='floating-reader';
  win.className='detail floating-detail';
  win.hidden=true;
  win.tabIndex=-1;
  win.setAttribute('aria-label','左侧详情浮窗');
  win.innerHTML=`<div id="floating-resize" role="separator" aria-orientation="vertical"
    aria-label="调整左侧浮窗宽度" aria-controls="floating-reader" tabindex="0"
    title="左右拖动调整宽度，双击恢复默认宽度"></div>
  <div class="detail-head">
    <button class="icon-btn" data-floating-close aria-label="关闭左侧浮窗" title="关闭这张详情">×</button>
    <div class="floating-grip" role="slider" tabindex="0" aria-label="左右移动悬浮页" title="左右拖动移动悬浮页，双击靠左"></div>
    <div class="reader-title-row"><h2 tabindex="0" role="button" aria-label="编辑浮窗标题"></h2><span class="reader-favorite" hidden>★</span></div>
    <button data-floating-collapse aria-label="收至顶栏" title="收起浮窗，标题保留在顶栏">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 4h14M12 20V9m-5 5 5-5 5 5"/></svg><span>收至顶栏</span>
    </button>
    <button data-floating-return aria-label="返回抽屉第二层" title="返回右侧抽屉第二层">
      <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M20 5v14M4 12h11m-5-5 5 5-5 5"/></svg><span>移回右侧</span>
    </button>
  </div>
  <div class="messages" data-reader-root tabindex="0" role="region" aria-label="浮窗详情"></div>
  <div class="detail-input" data-floating-approval hidden></div>
  <div class="detail-native-footer"><button data-floating-native>在 Codex 中打开 ↗</button></div>`;
  document.body.append(win);
  const grip=win.querySelector('.floating-grip');
  let drag=null;
  function shift(x){
    const max=Math.max(0,innerWidth-win.offsetWidth);
    const left=Math.round(Math.min(max,Math.max(0,x)));
    win.style.left=left+'px';
    grip.setAttribute('aria-valuemax',String(max));grip.setAttribute('aria-valuenow',String(left));
  }
  grip.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();grip.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,start:e.clientX,left:win.offsetLeft};
  };
  grip.onpointermove=e=>{if(drag?.id===e.pointerId)shift(drag.left+e.clientX-drag.start);};
  grip.onlostpointercapture=()=>{drag=null;};
  grip.ondblclick=()=>shift(0);
  grip.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
      e.preventDefault();shift(e.key==='Home'?0:e.key==='End'?innerWidth:win.offsetLeft+(e.key==='ArrowLeft'?-24:24));
    }
  };
  const clampPosition=()=>{if(!win.hidden&&win.offsetWidth)shift(win.offsetLeft);};
  new ResizeObserver(clampPosition).observe(win);
  window.addEventListener('resize',clampPosition);
  const root=win.querySelector('.messages'),title=win.querySelector('h2'),native=win.querySelector('[data-floating-native]');
  const approval=win.querySelector('[data-floating-approval]');
  const zone=document.createElement('div');
  zone.className='left-reader-drop';
  zone.textContent='松开放到左侧浮窗';
  zone.hidden=true;
  document.body.append(zone);
  const entries=new Map();
  let textDocuments=()=>[];
  const dismissing=new Set();
  let item=null,serial=0,pane=null,collapsed=false,railProject=null;
  const rich=setupDetailRich({root,onCopy:onError,onLayout:()=>{}});
  const documents=setupDocuments({
    api,getProject:()=>item?.projectId,getSelected:()=>item?.id,root,read,write,
    onPage:(id,page)=>write('document-page:'+item.projectId+':'+id,page),onError,
    hydrate:()=>{rich.hydrate();onAnnotations();}
  });

  // Expand from the actual title, even after horizontal tab scrolling. Only
  // transform the mounted view. No screenshot, duplicate reader or frame loop.
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let flight=null;
  function cancelFlight(){
    flight?.cancel();
    flight=null;
  }
  function fly(open){
    const mode=document.documentElement.dataset.motion;
    const button=entries.get(item?.id)?.button;
    if(!button||mode==='off'||reduced.matches||document.hidden)return cancelFlight();
    if(flight?.playState==='running'){
      flight.reverse();
      return;
    }
    cancelFlight();
    const tab=button.getBoundingClientRect(),bounds=win.getBoundingClientRect();
    if(!tab.width||!bounds.width||!bounds.height)return;
    const dx=tab.left+tab.width/2-(bounds.left+bounds.width/2);
    const dy=tab.top-bounds.top;
    const startW=Math.min(.44,tab.width/bounds.width),startH=tab.height/bounds.height;
    const standard=mode==='standard'&&document.documentElement.dataset.denseMap!=='true';
    const frames=[
      {transform:`translate3d(${dx}px,${dy}px,0) scale(${startW},${startH})`, opacity:.18,visibility:'visible'},
      {transform:`translate3d(${dx*.52}px,${dy*.25}px,0) scale(.59,.71) perspective(1200px) rotateX(5deg)`,opacity:.96,visibility:'visible',offset:.59},
      {transform:'translate3d(0,0,0) scale(1,1) perspective(1200px) rotateX(0deg)',opacity:1,visibility:'visible'}
    ];
    const a=win.animate(frames,{duration:standard?380:260,direction:open?'normal':'reverse',easing:'cubic-bezier(.35,0,.19,1)'});
    flight=a;
    a.onfinish=()=>{if(flight===a)flight=null;};
  }
  const cancelResize=setupFloatingResize(win,{read,write,cancelFlight});
  reduced.addEventListener('change',cancelFlight);
  window.addEventListener('resize',cancelFlight);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelFlight();});
  function syncRail(){
    rail.hidden=!entries.size;
    let changed=false;
    for(const [id,entry] of entries){
      const c=getCard(id);
      if(c){
        if(entry.label.textContent!==c.title){entry.label.textContent=c.title;changed=true;}
        if(entry.star.hidden===!!c.favorite){entry.star.hidden=!c.favorite;changed=true;}
        entry.button.classList.toggle('resource-tab',['file','website'].includes(c.kind));
      }
      const active=item?.id===id&&!collapsed;
      if(entry.button.getAttribute('aria-pressed')!==String(active)){
        entry.button.setAttribute('aria-pressed',String(active));
        entry.button.setAttribute('aria-expanded',String(active));
        changed=true;
      }
      const hint=(active?'收起':'展开')+' · '+entry.label.textContent;
      if(entry.button.title!==hint)entry.button.title=hint;
    }
    if(changed){
      checkOverflow();
      if(!collapsed)entries.get(item?.id)?.button.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  function addTab(c){
    if(entries.has(c.id))return;
    const button=document.createElement('button'),label=document.createElement('span'),star=document.createElement('span');
    button.type='button';
    button.dataset.leftReader=c.id;
    button.setAttribute('aria-controls',win.id);
    star.className='reader-favorite';
    star.textContent='★';
    star.hidden=!c.favorite;
    label.textContent=c.title;
    button.append(star,label);
    const id=c.id;
    if(['file','image','website'].includes(c.kind)){
      button.draggable=true;
      button.ondragstart=e=>{
        e.dataTransfer.effectAllowed='copy';
        e.dataTransfer.setData('application/x-talk-map-resource',JSON.stringify({projectId:railProject,id,tile:true}));
      };
    }
    button.onclick=()=>item?.id===id&&!collapsed?setCollapsed(true):focus(id);
    entries.set(id,{button,label,star,textPin:c.textBlock?.pinned===true});
    strip.append(button);
  }
  function setCollapsed(value){
    if(!item)return;
    if(collapsed===value){if(!value)win.focus({preventScroll:true});return;}
    if(value){cancelResize();save();}
    collapsed=value;
    win.classList.toggle('left-collapsed',value);
    win.inert=value;
    syncRail();
    entries.get(item.id)?.button.scrollIntoView({block:'nearest',inline:'nearest'});
    fly(!value);
    if(value)entries.get(item.id)?.button.focus({preventScroll:true});
    else {update();win.focus({preventScroll:true});}
  }
  async function focus(id){
    if(!entries.has(id))return;
    if(item?.id===id){setCollapsed(false);return;}
    const c=getCard(id);
    if(c)await show(c,{animate:true});
    else onError('暂时无法读取这张卡片');
  }
  function save(){
    if(!item)return;
    if(item.kind==='file')documents.save();
    else if(pane||item.kind)write('reader-scroll:'+item.projectId+':'+item.id,root.scrollTop);
  }
  function unmount(){
    cancelResize();
    cancelFlight();
    save();
    serial++;
    documents.cancel();
    root.replaceChildren();
    root.classList.remove('document-mode','website-mode');
    approval.hidden=true;
    approval.replaceChildren();
    win.hidden=true;
    win.removeAttribute('data-floating-card');
    item=null;pane=null;
  }
  function close(){
    unmount();
    entries.clear();railProject=null;
    strip.replaceChildren();
    syncRail();
  }
  function removeCurrent(){
    const id=item?.id;
    unmount();
    entries.get(id)?.button.remove();
    entries.delete(id);
    syncRail();checkOverflow();
    onChange();
  }
  async function show(c,{turns=null,top,animate=false}={}){
    if(!c)return;
    if(railProject!==getProject())close();
    else unmount();
    const ticket=++serial;
    railProject=getProject();
    item={...c,projectId:railProject};
    collapsed=false;
    addTab(c);
    syncRail();
    win.classList.remove('left-collapsed');
    win.inert=false;
    win.dataset.floatingCard=c.id;
    win.classList.toggle('comparable-resource',['image','file'].includes(c.kind));
    win.style.setProperty('--reader-context',getSurface(c));
    win.hidden=false;
    title.textContent=c.title;
    win.querySelector('.reader-favorite').hidden=!c.favorite;
    win.classList.toggle('resource-detail',['file','website'].includes(c.kind));
    root.dataset.sourceCard=c.id;
    native.textContent=c.kind==='file'?'打开所在文件夹 ↗':c.kind==='website'?'在浏览器中打开 ↗':'在 Codex 中打开 ↗';
    onChange();
    if(animate)fly(true);
    try{
      if(c.kind==='file')await documents.show(c);
      else if(c.kind==='website')showWebsitePreview(root,c);
      else if(c.kind==='image'){
        const image=document.createElement('img');
        image.className='docked-image';image.dataset.zoomImage='';image.alt=c.title;image.src=c.url;
        root.replaceChildren(image);
      }else{
        root.textContent='正在读取详情…';
        const history=turns?{turns}:await api(c.fusionMembers?'fusionHistory':'history',{id:c.threadId,turnId:c.turnId,cursor:c.pageCursor},item.projectId);
        if(ticket!==serial)return;
        const initialTop=top??read('reader-scroll:'+item.projectId+':'+item.id,0);
        pane={root,rich,selected:c.threadId,selectedCard:c.id,historyTurns:history.turns,historyCursor:null,detailMode:'turn',historySignature:'',initialTop};
        renderNative(true,pane);
      }
    }catch(e){if(ticket===serial){root.textContent=e.message;onError(e.message);}}
    if(ticket===serial)update();
  }
  function update(){
    if(railProject&&railProject!==getProject())close();
    let changed=false;
    for(const d of textDocuments()){
      if(d.kind!=='file'||d.textBlock?.version!==1||d.textBlock.pinned!==true||entries.has(d.id)||dismissing.has(d.id))continue;
      railProject=getProject();addTab(d);changed=true;
    }
    for(const [id,entry] of entries){
      if(!entry.textPin||getCard(id)?.textBlock?.pinned||dismissing.has(id))continue;
      if(item?.id===id)unmount();
      entry.button.remove();entries.delete(id);changed=true;
    }
    if(changed)checkOverflow();
    if(!entries.size){rail.hidden=true;return;}
    syncRail();
    if(!item||collapsed)return;
    const c=getCard(item.id);
    if(c){
      item={...item,...c};
      if(!title.querySelector('input')&&title.textContent!==c.title)title.textContent=c.title;
      win.querySelector('.reader-favorite').hidden=!c.favorite;
      win.style.setProperty('--reader-context',getSurface(c));
    }
    if(pane){renderNative(true,pane);onApprovals(item,approval);}
  }
  approval.onclick=onAnswer;
  async function dismiss(){
    if(!item)return false;
    const {id,projectId}=item;
    if(dismissing.has(id))return false;
    if(item.textBlock?.pinned){
      dismissing.add(id);
      try{
        await api('unparkText',{id},projectId);
        if(projectId!==getProject())return false;
        const d=textDocuments().find(d=>d.id===id);
        if(d?.textBlock)d.textBlock.pinned=false;
        if(item?.id!==id){
          entries.get(id)?.button.remove();entries.delete(id);syncRail();checkOverflow();return false;
        }
      }catch(e){onError(e.message);return false;}
      finally{dismissing.delete(id);}
    }
    removeCurrent();return true;
  }
  win.querySelector('[data-floating-close]').onclick=dismiss;
  win.querySelector('[data-floating-collapse]').onclick=()=>setCollapsed(true);
  win.querySelector('[data-floating-return]').onclick=async()=>{
    if(!item)return;
    const c=item;
    if(!await dismiss())return;
    try{await onReturn(c);}catch(error){onError(error.message);}
  };
  native.onclick=()=>item&&onNative(item,root);
  window.addEventListener('pagehide',save);
  title.onclick=()=>{if(!item||title.querySelector('input'))return;const c=item,input=document.createElement('input');input.value=c.title;input.setAttribute('aria-label','浮窗卡片标题');title.replaceChildren(input);input.focus();input.select();let done=false;const finish=async cancel=>{if(done)return;done=true;const value=input.value;title.textContent=cancel?c.title:value;if(cancel||value===c.title)return;try{await api('cardView',{id:c.threadId,turnId:c.turnId,title:value},c.projectId);if(item?.id===c.id)item.title=value;}catch(e){title.textContent=c.title;onError(e.message);}};input.onblur=()=>finish(false);input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();finish(false);}if(e.key==='Escape'){e.preventDefault();finish(true);}};};
  document.addEventListener('dragstart',e=>{if(e.target.closest('#detail-title')&&e.dataTransfer.types.includes('application/x-talk-map-detail'))zone.hidden=false;});
  document.addEventListener('dragend',()=>zone.hidden=true);zone.addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('application/x-talk-map-detail')){e.preventDefault();e.dataTransfer.dropEffect='move';}});zone.addEventListener('drop',e=>{e.preventDefault();e.stopPropagation();zone.hidden=true;try{const data=JSON.parse(e.dataTransfer.getData('application/x-talk-map-detail'));if(data.projectId===getProject()&&getCard(data.id))onDock(data.id);}catch(error){onError(error.message);}});
  return {
    setTextDocuments(get){textDocuments=get;},
    show,close,update,focus,has:id=>entries.has(id),documents,
    unpark(id){
      if(item?.id===id)return removeCurrent();
      entries.get(id)?.button.remove();entries.delete(id);syncRail();checkOverflow();
    },
    park(c){
      if(railProject!==getProject())close();
      railProject=getProject();addTab(c);syncRail();checkOverflow();
      if(item?.id===c.id)setCollapsed(true);
      entries.get(c.id)?.button.scrollIntoView({block:'nearest',inline:'nearest'});onChange();
    },
    get id(){return item?.id;},
    get card(){return item;},
    stats:()=>({bytes:root.innerHTML.length*2+(pane?JSON.stringify(pane.historyTurns).length*2:0),projectId:item?.projectId})
  };
}
