import {writeTableClipboard} from './clipboard.mjs';

export const floatIcon='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="M4 5v14m16-7H9m5-5-5 5 5 5"/></svg>';
const kinds={
  '表格':'.table-copy-wrap > table',
  '文本':'.text-block-wrap pre > code',
  '图片':'img[data-zoom-image]',
  '图表':'.visualization-preview',
  '流程图':'[data-mermaid-source]'
};
const targets=new WeakMap();
export function addFloatActions(root){
  for(const [kind,selector] of Object.entries(kinds)){
    for(const node of root.querySelectorAll(selector)){
      if(!node.closest('.turn-detail')||targets.get(node)?.isConnected)continue;
      const button=document.createElement('button');
      button.type='button';button.dataset.floatPart=kind;
      button.title='浮出'+kind+' · 点击或拖到左侧边缘';
      button.setAttribute('aria-label','浮出'+kind);
      button.innerHTML=floatIcon;
      if(kind==='文本')node.closest('.text-block-wrap').querySelector('.text-block-actions').prepend(button);
      else if(kind==='表格')node.parentNode.prepend(button);
      else node.before(button);
      targets.set(node,button);targets.set(button,node);
    }
  }
}

export function setupCompare({getCard,locate,notify,openSource,hydrate,detail,dock}){
  const panels=new Map(),tray=document.createElement('div');
  tray.className='compare-tray';document.body.append(tray);
  const zone=document.querySelector('.left-reader-drop');
  let gesture,ignore,order=0;
  function raise(win){
    win.dataset.order=++order;
    const visible=[...panels.values()].map(p=>p.win).filter(w=>!w.hidden);
    visible.sort((a,b)=>Number(a.classList.contains('fixed-top'))-Number(b.classList.contains('fixed-top'))||a.dataset.order-b.dataset.order);
    visible.forEach((w,i)=>w.style.zIndex=String(32+Math.min(i,44)));
  }
  const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  const topEdge=()=>Math.max(4,document.getElementById('workspace-header')?.getBoundingClientRect().bottom||0);
  function move(win,x,y){
    win.style.left=clamp(x,0,innerWidth-win.offsetWidth)+'px';
    win.style.top=clamp(y,topEdge(),innerHeight-win.offsetHeight)+'px';
  }
  function fit(win){
    if(win.hidden)return;
    win.style.maxHeight=Math.max(100,innerHeight-topEdge())+'px';
    move(win,win.offsetLeft,win.offsetTop);
  }
  let narrow=innerWidth<660;
  window.addEventListener('resize',()=>{
    const next=innerWidth<660;
    panels.forEach(p=>fit(p.win));
    if(next!==narrow&&panels.size>1)arrange();
    narrow=next;
  });
  const observer=new ResizeObserver(list=>list.forEach(e=>fit(e.target)));
  function arrange(){
    const wins=[...panels.values()].map(p=>p.win).filter(w=>!w.hidden);
    if(!wins.length)return;
    const left=document.querySelector('#detail:not([hidden])')?.getBoundingClientRect().left;
    const available=left>=336&&innerWidth>=660?left:innerWidth;
    const top=topEdge()+10,cols=clamp(Math.floor((available-10)/322),1,wins.length);
    const rows=clamp(Math.floor((innerHeight-top)/170),1,Math.ceil(wins.length/cols));
    const width=Math.floor((available-10)/cols)-10,height=Math.floor((innerHeight-top)/rows)-10;
    wins.forEach((win,i)=>{
      const offset=Math.floor(i/(cols*rows))*22;
      win.style.width=width+'px';win.style.height=height+'px';
      move(win,10+i%cols*(width+10)+offset,top+Math.floor(i/cols)%rows*(height+10)+offset);
    });
    if(wins.length>cols*rows)notify('空间有限，可先最小化部分窗口');
  }
  function spawn(key,id,label,build){
    if(panels.has(key)){panels.get(key).restore();return true;}
    const win=document.createElement('aside'),tab=document.createElement('button');
    win.className='compare-page';
    win.innerHTML='<div class="compare-head"><span title="拖动窗口 · 双击平铺对照" role="button" tabindex="0" aria-label="平铺对照">⠿</span><button class="compare-source" title="定位来源卡片"></button><button title="缩小">−</button><button title="恢复原始比例">100%</button><button title="放大">＋</button><button title="置顶" aria-pressed="false"></button><button title="最小化">─</button><button title="关闭浮出">×</button></div><div class="compare-scroll" tabindex="0"><div class="compare-content"></div></div>';
    const head=win.firstChild,scroll=win.lastChild,content=scroll.firstChild;
    const [source,minus,reset,plus,pin,min,close]=head.querySelectorAll('button');
    pin.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M7 4h10l-1 8 3 3H5l3-3zM12 15v6"/></svg>';
    for(const b of head.querySelectorAll('button'))b.setAttribute('aria-label',b.title);
    source.textContent=tab.textContent=label;
    source.onclick=()=>{if(getCard(id)){locate(id);openSource(id);}else notify('请先加载来源卡片');};
    let scale=100;
    function zoom(n){scale=clamp(n,40,400);reset.textContent=scale+'%';content.style.zoom=scale+'%';}
    minus.onclick=()=>zoom(scale-20);plus.onclick=()=>zoom(scale+20);reset.onclick=()=>zoom(100);
    scroll.addEventListener('wheel',e=>{
      e.stopPropagation();
      if(e.ctrlKey||e.metaKey){e.preventDefault();zoom(scale+(e.deltaY<0?20:-20));}
    },{passive:false});
    pin.onclick=()=>{pin.setAttribute('aria-pressed',String(win.classList.toggle('fixed-top')));raise(win);};
    min.onclick=()=>{win.hidden=true;tray.append(tab);};
    function restore(){tab.remove();win.hidden=false;raise(win);fit(win);scroll.focus({preventScroll:true});}
    tab.onclick=restore;
    const lifetime=new AbortController();
    function dispose(){lifetime.abort();observer.unobserve(win);panels.delete(key);tab.remove();win.remove();}
    close.onclick=dispose;
    win.addEventListener('pointerdown',()=>raise(win),true);
    head.firstChild.ondblclick=arrange;
    head.firstChild.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();arrange();}};
    head.onpointerdown=e=>{
      if(e.button||e.target.closest('button'))return;
      const dx=e.clientX-win.offsetLeft,dy=e.clientY-win.offsetTop;
      head.setPointerCapture(e.pointerId);
      head.onpointermove=f=>move(win,f.clientX-dx,f.clientY-dy);
      head.onlostpointercapture=()=>head.onpointermove=null;
    };
    const visible=[...panels.values()].filter(p=>!p.win.hidden).length;
    panels.set(key,{win,restore,dispose});
    document.body.append(win);
    const available=document.querySelector('#detail:not([hidden])')?.getBoundingClientRect().left||innerWidth;
    if(available>=660)win.style.width=Math.min(460,Math.floor((available-36)/2))+'px';
    const step=win.offsetWidth+12,cols=Math.max(1,Math.floor((available-12)/step));
    move(win,12+(visible%cols)*step+Math.floor(visible/cols)*26,topEdge()+16+Math.floor(visible/cols)*38);
    observer.observe(win);restore();
    try{build(content,scroll,head,lifetime.signal);return true;}catch(error){dispose();notify(error.message);return false;}
  }
  function showPart(button){
    const node=targets.get(button),section=node?.closest('.turn-detail');
    if(!section?.isConnected)return;
    const kind=button.dataset.floatPart,{sourceCard:id,turn}=section.dataset;
    const index=[...section.querySelectorAll(kinds[kind])].indexOf(node);
    const key=kind==='图片'?'image:'+node.getAttribute('src'):JSON.stringify([id,turn,kind,index]);
    spawn(key,id,kind+' · '+(getCard(id)?.title||'来源'),content=>{
      content.classList.add('rich-text');
      function copy(action){
        const b=document.createElement('button');b.type='button';b.className='compare-copy';b.textContent='复制'+kind;
        b.onclick=async()=>{try{await action();notify('已复制'+kind);}catch{notify('复制失败');}};
        content.append(b);
      }
      if(kind==='文本'){
        const text=node.textContent,pre=document.createElement('pre');
        copy(()=>navigator.clipboard.writeText(text));pre.textContent=text;content.append(pre);
      }else if(kind==='表格'){
        const table=node.cloneNode(true);
        table.querySelectorAll('button,iframe').forEach(n=>n.remove());
        copy(()=>writeTableClipboard(table));content.append(table);
      }else if(kind==='图片'){
        const img=document.createElement('img');img.alt=node.alt;img.referrerPolicy='no-referrer';img.src=node.src;content.append(img);
      }else if(kind==='图表'){
        // Let the existing sandbox loader create a fresh request and CSP.
        const original=node.querySelector('iframe'),frame=document.createElement('iframe');
        frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';
        frame.dataset.visualPath=original.dataset.visualPath;frame.dataset.visualUrl=original.dataset.visualUrl;
        frame.title='交互图表预览';
        const figure=document.createElement('figure');figure.className='visualization-preview';
        figure.innerHTML='<span class="visualization-loading">正在加载图表…</span><button data-retry-visual hidden>重新加载</button>';
        figure.append(frame);content.dataset.readerRoot='';content.append(figure);
      }else{
        const diagram=node.cloneNode(true);
        delete diagram.dataset.rendered;diagram.querySelector('.diagram-render')?.replaceChildren();
        content.append(diagram);hydrate(content);
      }
    });
  }
  document.addEventListener('pointerdown',e=>{
    if(e.button||!e.isPrimary||e.target.closest('input,textarea'))return;
    const button=e.target.closest('[data-float-part],#detail [data-move-left],#detail-title');
    if(!button)return;
    const c=button.hasAttribute('data-float-part')?null:detail();
    if(button.id==='detail-title'&&['file','website'].includes(c?.kind))return;
    gesture={button,x:e.clientX,y:e.clientY,id:e.pointerId,cardId:c?.id};
    button.setPointerCapture(e.pointerId);
    e.preventDefault();e.stopPropagation();
  },true);
  window.addEventListener('pointermove',e=>{
    if(gesture?.id!==e.pointerId)return;
    if(!gesture.moved&&Math.hypot(e.clientX-gesture.x,e.clientY-gesture.y)<8)return;
    gesture.moved=true;zone.hidden=false;zone.classList.toggle('drop-ready',e.clientX<100);
  });
  function finish(e){
    if(!gesture||(e.pointerId!=null&&gesture.id!==e.pointerId))return;
    const g=gesture;gesture=null;zone.hidden=true;zone.classList.remove('drop-ready');
    if(!g.moved)return;
    ignore=g.button;setTimeout(()=>ignore=null,0);
    if(e.type!=='pointerup'||e.clientX<0||e.clientX>=100||!g.button.isConnected)return;
    if(g.cardId)dock(g.cardId);else showPart(g.button);
  }
  for(const name of ['pointerup','pointercancel','blur'])window.addEventListener(name,finish);
  document.addEventListener('click',e=>{
    if(ignore?.contains(e.target)){e.preventDefault();e.stopPropagation();return;}
    const b=e.target.closest('[data-float-part]');
    if(b){e.preventDefault();e.stopPropagation();showPart(b);}
  },true);
  function useFreeSpace(){
    if(!document.getElementById('detail')?.hidden)return;
    const wins=[...panels.values()].map(p=>p.win).filter(w=>!w.hidden);
    if(wins.length<2)return;
    const last=wins.pop();
    const right=Math.max(...wins.map(w=>w.offsetLeft+w.offsetWidth))+12;
    if(right+last.offsetWidth<=innerWidth)move(last,right,wins[0].offsetTop);
  }
  return {spawn,useFreeSpace,clear(){finish({});panels.forEach(p=>p.dispose());}};
}
