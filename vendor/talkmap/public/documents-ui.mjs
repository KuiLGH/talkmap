import {documentKind,readerState,clampZoom} from './resources-model.mjs';
import {showTextBlock} from './vendor/text-blocks.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Binary search keeps scroll work independent of document length.
export function readerPageAt(count,top,line){let low=0,high=count-1;while(low<high){const mid=Math.ceil((low+high)/2);if(top(mid)<=line)low=mid;else high=mid-1;}return low;}
export function readerPageWindow(page,last,count){const first=Math.max(0,page-1),end=Math.min(count-1,Math.max(page+1,last+1),first+6);return Array.from({length:end-first+1},(_,i)=>first+i);}
async function interactivePreview(fallback,html,passive,session){
  const frame=document.createElement('iframe');
  frame.className=fallback.className;frame.title=fallback.title;
  frame.setAttribute('sandbox','allow-scripts');
  frame.referrerPolicy='no-referrer';
  let last=performance.now(),timer,visibility;
  const beat=e=>{
    if(!frame.isConnected||e.source!==frame.contentWindow)return;
    if(e.data==='tm-preview-alive'){last=performance.now();return;}
    const data=e.data;
    if(data?.type!=='tm-outline')return;
    if(Array.isArray(data.rows)){
      if(data.rows.length>1200||!data.rows.every(r=>typeof r?.text==='string'&&r.text.length<=140&&Number.isFinite(r.depth)))return;
      session.outline=data.rows.map((r,index)=>({text:r.text,depth:Math.max(0,Math.min(5,Math.floor(r.depth)-1)),index,page:0}));
      session.position=null;
      session.scroll.dispatchEvent(new Event('outline-change',{bubbles:true}));
    }else if([data.first,data.end,data.active].every(i=>Number.isInteger(i)&&i>=0&&i<session.outline?.length)){
      session.position={first:data.first,end:data.end,active:data.active};
      session.scroll.dispatchEvent(new Event('outline-position',{bubbles:true}));
    }
  };
  const dispose=()=>{
    clearInterval(timer);
    if(visibility)document.removeEventListener('visibilitychange',visibility);
    window.removeEventListener('message',beat);
  };
  const stop=()=>{
    dispose();
    if(!frame.isConnected)return;
    const banner=document.createElement('p');
    banner.className='document-page-notice';
    banner.textContent=passive?'已切换到基础静态预览。':'交互预览无响应或资源占用过高，已切换到静态预览。';
    session.outline=[];session.position=null;session.jump=null;
    frame.replaceWith(banner,fallback);
    session.scroll.dispatchEvent(new Event('outline-change',{bubbles:true}));
    if(!passive)interactivePreview(fallback,session.staticHTML,true,session);
  };
  try{
    frame.src=await window.talkmapDesktop.previewPage(html,passive);
    if(!fallback.isConnected)return;
    window.addEventListener('message',beat);
    frame.addEventListener('preview-limit',stop,{once:true});
    session.dispose=dispose;
    session.jump=index=>frame.contentWindow?.postMessage({type:'tm-jump',index},'*');
    fallback.replaceWith(frame);
    visibility=()=>{
      last=performance.now();
    };
    document.addEventListener('visibilitychange',visibility);
    timer=setInterval(()=>{
      if(!frame.isConnected)return stop();
      if(document.hidden)last=performance.now();
      else if(performance.now()-last>8500)stop();
    },1500);
  }catch{fallback.title='静态预览';}
}
export function setupDocuments({api,getProject,getSelected,root,onPage,onError,hydrate,read,write,signal}){
  let serial=0,current=null,resize=null,timer,frame;
  const stateKey=(project,id)=>'document-reader:'+project+':'+id;
  const alive=s=>current===s&&s.ticket===serial&&getProject()===s.project&&getSelected()===s.id;
  function activePage(s){return readerPageAt(s.slots.length,i=>s.slots[i].el.getBoundingClientRect().top,s.scroll.getBoundingClientRect().top+32);}
  function persist(){
    clearTimeout(timer);const s=current;if(!s)return;
    if(root.contains(s.scroll)){const page=activePage(s);s.state.page=page;s.state.positions[page]={top:Math.max(0,s.scroll.getBoundingClientRect().top-s.slots[page].el.getBoundingClientRect().top),left:s.scroll.scrollLeft};}
    write(stateKey(s.project,s.id),s.state);onPage(s.id,s.state.page);
  }
  function cancel(){persist();current?.dispose?.();if(current?.scroll&&root.contains(current.scroll))root.replaceChildren();serial++;cancelAnimationFrame(frame);resize?.disconnect();resize=null;current=null;root.classList.remove('document-mode');root.closest('.detail')?.querySelector('.reader-resource-menu')?.remove();}
  function restore(){const s=current;if(!s?.slots)return;const p=s.state.positions[s.state.page]||{top:0,left:0};s.scroll.scrollTop+=s.slots[s.state.page].el.getBoundingClientRect().top-s.scroll.getBoundingClientRect().top+p.top;s.scroll.scrollLeft=p.left;}
  function preserve(s,change){const page=activePage(s),before=s.slots[page].el.getBoundingClientRect().top;change();s.scroll.scrollTop+=s.slots[page].el.getBoundingClientRect().top-before;}
  function applyZoom(){
    const s=current;if(!s)return;
    if(s.info.format==='html'){
      s.body.style.setProperty('--web-zoom',s.state.zoom);
    }else preserve(s,()=>{const width=Math.max(1,s.scroll.clientWidth);s.body.style.width=(['word','text'].includes(s.info.format)?Math.min(760,width):width)+'px';s.body.style.zoom=String(s.state.zoom);const height=s.info.format==='pdf'?width*1.414:s.info.format==='slides'?width*.5625:Math.max(360,s.scroll.clientHeight);s.body.style.setProperty('--document-placeholder-height',height+'px');});
    root.querySelector('[data-document-zoom]').textContent=Math.round(s.state.zoom*100)+'%';
  }
  function resourceMenu(c,info){const head=root.closest('.detail')?.querySelector('.detail-head');head?.querySelector('.reader-resource-menu')?.remove();if(!head)return;const menu=document.createElement('details');menu.className='reader-resource-menu';menu.innerHTML='<summary aria-label="资料操作" title="资料操作">⋯</summary><div><a href="'+esc(c.file.url)+'" download="'+esc(c.file.name)+'">下载原文件 ↗</a><small>'+esc(documentKind(c).label)+' · '+info.count+documentKind(c).unit+' · '+Math.max(1,Math.round(c.file.size/1024))+' KB</small><p>'+esc(info.format==='html'?'本地网页预览，外部网络资源已禁用。':info.format==='pdf'?'保留页面版式。有文字层时可划线、记笔记。':info.format==='slides'?'版式预览保留文字、图片与表格。复杂图形和动画请查看原文件。':info.format==='sheet'?'只读显示已保存的单元格值，不执行公式或宏。':'适合连续阅读，保留常用文字格式、图片与表格。')+'</p></div>';head.append(menu);}
  async function show(c,requested){
    persist();current?.dispose?.();cancelAnimationFrame(frame);resize?.disconnect();const ticket=++serial,project=getProject(),saved=read(stateKey(project,c.id),null);current=null;root.closest('.detail')?.querySelector('.reader-resource-menu')?.remove();root.classList.add('document-mode');root.innerHTML='<div class="document-loading">正在打开资料…</div>';
    try{
      const info=await api('documentInfo',{id:c.id},project);if(ticket!==serial||project!==getProject()||getSelected()!==c.id)return;
      const state=readerState(saved,requested??read('document-page:'+project+':'+c.id,0),info.count),article=['word','text'].includes(info.format),body=document.createElement('div'),scroll=document.createElement('div'),footer=document.createElement('footer');
      body.className='document-paper document-continuous '+(article?'article-paper':info.format==='sheet'?'sheet-paper':'page-paper');scroll.className='document-scroll';scroll.dataset.format=info.format;scroll.tabIndex=0;scroll.setAttribute('aria-label','资料正文');scroll.append(body);footer.className='document-reader-tools';
      footer.innerHTML=(info.sheets?.length?'<div class="document-sheet-tabs" role="tablist" aria-label="工作表">'+info.sheets.map(s=>'<button role="tab" data-document-sheet="'+s.page+'" aria-selected="false">'+esc(s.name)+'</button>').join('')+'</div>':'')+'<div class="document-reader-controls"><div class="document-pagination" '+(info.count<=1?'hidden':'')+'><button data-document-step="-1" aria-label="上一页" title="向上阅读上一页">↑</button><select aria-label="选择文档页面">'+info.labels.map((l,i)=>'<option value="'+i+'">'+esc(l)+'</option>').join('')+'</select><button data-document-step="1" aria-label="下一页" title="向下阅读下一页">↓</button><small>/ '+info.count+'</small></div><div class="document-zoom-controls"><button data-document-scale="-1" aria-label="缩小资料">−</button><output data-document-zoom></output><button data-document-scale="1" aria-label="放大资料">＋</button><button data-document-fit title="适应阅读宽度" aria-label="适应阅读宽度">适宽</button></div></div>';
      const slots=info.labels.map((label,page)=>{const el=document.createElement('section'),content=document.createElement('div'),heading=document.createElement('div');el.className='document-section message assistant';el.dataset.documentPage=String(page);heading.className='document-page-label';heading.textContent=info.count>1?label:'';content.className='document-page-content document-placeholder';content.setAttribute('aria-label',label);el.append(heading,content);body.append(el);return {el,content,phase:'empty'};});
      root.replaceChildren(scroll,footer);const session=current={id:c.id,c,project,info,state,scroll,body,slots,ticket,outline:info.outline||[],loaded:new Set(),loading:false};resourceMenu(c,info);
      function controls(){if(!alive(session))return;const page=state.page;footer.querySelector('select').value=String(page);footer.querySelector('[data-document-step="-1"]').disabled=page===0;footer.querySelector('[data-document-step="1"]').disabled=page>=info.count-1;const selected=info.sheets?.findLast(s=>s.page<=page)?.name;for(const b of footer.querySelectorAll('[data-document-sheet]'))b.setAttribute('aria-selected',String(info.sheets.find(s=>s.page===Number(b.dataset.documentSheet))?.name===selected));}
      function track(){if(!alive(session))return;const page=activePage(session);if(page!==state.page){state.page=page;onPage(c.id,page);}controls();}
      function trim(keep){const selection=window.getSelection();preserve(session,()=>{for(const page of session.loaded){const slot=slots[page];if(keep.has(page)||selection&&!selection.isCollapsed&&(slot.el.contains(selection.anchorNode)||slot.el.contains(selection.focusNode)))continue;const height=slot.content.getBoundingClientRect().height/state.zoom;slot.content.replaceChildren();slot.content.style.height=height+'px';slot.content.classList.add('document-placeholder');slot.phase='empty';session.loaded.delete(page);}});}
      async function pump(){
        if(!alive(session)||session.loading)return;track();const last=readerPageAt(slots.length,i=>slots[i].el.getBoundingClientRect().top,scroll.getBoundingClientRect().bottom),wanted=readerPageWindow(state.page,last,info.count),keep=new Set(wanted);trim(keep);
        const page=wanted.sort((a,b)=>Math.abs(a-state.page)-Math.abs(b-state.page)).find(p=>slots[p].phase==='empty');if(page===undefined)return;
        const slot=slots[page];session.loading=true;slot.phase='loading';slot.content.setAttribute('aria-busy','true');
        try{
          const content=await api('documentPage',{id:c.id,page},project);if(!alive(session))return;
          preserve(session,()=>{slot.content.classList.remove('document-placeholder');slot.content.style.height='';if(typeof content.staticPage==='string'){
            const frame=document.createElement('iframe');
            frame.title=c.title||'HTML 预览';frame.setAttribute('sandbox','');
            frame.className='study-html';
            frame.srcdoc=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><style>body{font:16px/1.7 system-ui;color:#23282a;margin:0}img,svg{max-width:100%}*,*::before,*::after{animation:none!important;transition:none!important}</style>`+content.staticPage;
            slot.content.replaceChildren(frame);
            if(window.talkmapDesktop?.previewPage){
              const passive=document.documentElement.dataset.htmlMode==='static';
              session.staticHTML='<!doctype html><style>body{margin:0}img,svg{max-width:100%}*,*::before,*::after{animation:none!important;transition:none!important}</style>'+content.staticPage;
              interactivePreview(frame,passive?session.staticHTML:content.interactivePage,passive,session);
            }
          }else if(typeof content.plainText==='string')showTextBlock(slot.content,c,content.plainText,onError);
          else slot.content.innerHTML='<div class="rich-text">'+content.html+'</div>'+(content.notice?'<p class="document-page-notice">'+esc(content.notice)+'</p>':'');slot.phase='ready';session.loaded.add(page);hydrate();});
          if(session.restorePage===page){delete session.restorePage;state.page=page;restore();}
          for(const image of slot.content.querySelectorAll('img'))if(!image.complete)image.addEventListener('load',()=>{if(alive(session))schedule();},{once:true});
          if(session.pendingEntry?.page===page)seekBlock(session.pendingEntry);
          track();
        }catch(e){if(alive(session)){slot.phase='failed';slot.content.replaceChildren();const retry=document.createElement('button');retry.className='document-continue';retry.textContent=info.labels[page]+'读取失败 · 点击重试';retry.onclick=()=>{slot.phase='empty';schedule();};slot.content.append(retry);onError(e.message);}}
        finally{slot.content.removeAttribute('aria-busy');session.loading=false;if(alive(session))schedule();}
      }
      function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(alive(session)){track();pump();}});}
      function seekBlock(entry){
        const slot=slots[entry.page];
        if(slot?.phase!=='ready'){session.pendingEntry=entry;return;}
        delete session.pendingEntry;
        const target=slot.content.querySelector('[data-outline-block="'+entry.block+'"]');
        if(target)scroll.scrollTop+=target.getBoundingClientRect().top-scroll.getBoundingClientRect().top-12;
      }
      function navigate(page){if(!alive(session))return;delete session.pendingEntry;persist();state.page=Math.max(0,Math.min(info.count-1,page));session.restorePage=state.page;restore();controls();schedule();}
      session.go=(page,entry)=>{if(!alive(session)||!slots[page])return;delete session.pendingEntry;persist();state.page=page;delete session.restorePage;
        scroll.scrollTop+=slots[page].el.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
        if(entry?.block!=null)seekBlock(entry);
        controls();schedule();};
      footer.querySelector('select').onchange=e=>navigate(Number(e.target.value));footer.querySelectorAll('[data-document-step]').forEach(b=>b.onclick=()=>navigate(state.page+Number(b.dataset.documentStep)));footer.querySelectorAll('[data-document-sheet]').forEach(b=>b.onclick=()=>navigate(Number(b.dataset.documentSheet)));
      footer.querySelectorAll('[data-document-scale]').forEach(b=>b.onclick=()=>{state.zoom=clampZoom(state.zoom+Number(b.dataset.documentScale)*.15);applyZoom();persist();schedule();});footer.querySelector('[data-document-fit]').onclick=()=>{state.zoom=1;applyZoom();scroll.scrollLeft=0;persist();schedule();};
      scroll.addEventListener('scroll',()=>{if(!alive(session))return;schedule();clearTimeout(timer);timer=setTimeout(()=>{persist();controls();},150);},{passive:true});
      const refit=()=>{if(alive(session)){applyZoom();schedule();}};
      if(c.textBlock)scroll.style.scrollbarGutter='stable';
      resize=new ResizeObserver(()=>{if(c.textBlock)requestAnimationFrame(refit);else refit();});
      resize.observe(scroll);applyZoom();session.restorePage=state.page;restore();controls();await pump();
    }catch(e){if(ticket===serial){root.innerHTML='<div class="document-loading"><p>'+esc(e.message)+'</p><button data-document-retry>重新打开</button></div>';root.querySelector('button').onclick=()=>show(c,requested);onError(e.message);}}
  }
  window.addEventListener('preview-mode',()=>{if(current?.info.format==='html')show(current.c);},{signal});
  window.addEventListener('pagehide',persist,{signal});document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();},{signal});
  signal?.addEventListener('abort',cancel,{once:true});
  return {show,cancel,get outline(){return current?.outline||[];},get position(){return current?.position;},
    jump:entry=>{
      if(entry.index!=null)return current?.jump?.(entry.index);
      current?.go?.(entry.page,entry);
    },go:page=>current?.go?.(page),save:persist,restore,scroller:()=>current?.scroll,reference:id=>current?.id===id?{id,page:current.state.page,label:current.info.labels[current.state.page]}:null};
}
