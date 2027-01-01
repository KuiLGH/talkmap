import {readingIndex,sourceKey,visibleNotes,clearNoteChange} from './reading-model.mjs';
import {savedTree,savedLinks} from './saved-tree.mjs';
const glyph={
  outline:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.6M3 12h.6M3 18h.6"/>',
  bookmark:'<path d="M6 20V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v15l-6-4-6 4Z"/>',
  highlight:'<path d="m5 15 9-11 6 5-9 11-6-5ZM3 21l2-6 6 5-8 1Z"/>',
  underline:'<path d="M6 4v7a6 6 0 0 0 12 0V4M4 21h16"/>',plain:'<path d="M5 5h14v14H5zM8 9h8m-8 4h5"/>',
  note:'<path d="M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 5l3 3M9 12 18 3a2.12 2.12 0 1 1 3 3l-9 9-4 1Z"/>',
  star:'<path d="m12 2.5 3 6.2 6.8 1-4.9 4.8 1.2 6.7-6.1-3.1-6.1 3.1 1.2-6.7-4.9-4.8 6.8-1Z"/>',
  check:'<path d="m4 12 5 5L20 6"/>',close:'<path d="m6 6 12 12M6 18 18 6"/>'
};
const icon=name=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+glyph[name]+'</svg>';
function node(tag,cls,text){
  const item=document.createElement(tag);item.className=cls;
  if(text!=null)item.textContent=text;
  return item;
}
function button(cls,label,symbol,text){
  const b=node('button',cls);b.type='button';b.title=label;b.setAttribute('aria-label',label);
  if(symbol)b.innerHTML=icon(symbol);
  if(text)b.append(node('span','',text));
  return b;
}
const compact=(text,limit=100)=>(text||'').replace(/\s+/g,' ').trim().slice(0,limit);
const rectOf=el=>el.getBoundingClientRect();
const nextFrame=()=>new Promise(r=>requestAnimationFrame(r));
const sourceSelector='.turn-detail,[data-document-page]';
const prose='.rich-text';
function blocks(scope){
  const list=[...scope.querySelectorAll('.rich-text :is(h1,h2,h3,h4,h5,h6,p,li,table,pre,figure),.document-page-content>.rich-text,.answer-output-list')];
  return list.length?list:[...scope.querySelectorAll(prose)];
}
function sourceFor(root,cardId,key){
  return [...root.querySelectorAll(sourceSelector)].find(el=>sourceKey(el,cardId)===key);
}
function rangeAt(el,offset){
  const walk=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  for(let text;text=walk.nextNode();){
    if(offset<text.length){
      const range=new Range();
      range.setStart(text,offset);range.setEnd(text,offset+1);
      return range;
    }
    offset-=text.length;
  }
}
function bookmarkAt(root,scroll,cardId,range){
  const line=rectOf(scroll).top+26;
  const from=range?.startContainer;
  const start=from?.nodeType===1?from:from?.parentElement;
  const sources=[...root.querySelectorAll(sourceSelector)];
  const scope=start?.closest(sourceSelector)||sources.find(s=>rectOf(s).bottom>line)||sources.at(-1);
  if(!scope||!scope.querySelector(prose))return;
  const list=blocks(scope);
  const target=(start&&list.findLast(el=>el.contains(start)))||list.find(el=>rectOf(el).bottom>line)||list.at(-1);
  if(!target)return;
  const rect=rectOf(target),text=target.textContent;
  let caret=range;
  const y=Math.max(rect.top,Math.min(rect.bottom-1,line));
  if(!caret&&rect.top<line){
    const position=document.caretPositionFromPoint?.(Math.max(rect.left,rectOf(scroll).left)+5,y);
    if(position&&target.contains(position.offsetNode)){
      caret=new Range();caret.setStart(position.offsetNode,position.offset);
    }
  }
  let offset=0;
  if(caret&&target.contains(caret.startContainer)){
    const prefix=new Range();prefix.selectNodeContents(target);prefix.setEnd(caret.startContainer,caret.startOffset);
    offset=prefix.toString().length;
  }
  const quote=text.slice(offset,offset+96);
  const page=scope.dataset.documentPage;
  const label=compact(range?.toString()||quote||text,80)||(page!=null?'第 '+(Number(page)+1)+' 页':'阅读位置');
  const ratio=Math.min(1,Math.max(0,((range?rectOf(range).top:y)-rect.top)/Math.max(1,rect.height)));
  return {source:sourceKey(scope,cardId),id:crypto.randomUUID(),label,block:list.indexOf(target),offset,quote,ratio};
}
function bookmarkPosition(scope,link,list=blocks(scope)){
  if(link.media){
    const el=scope.querySelectorAll(link.media.tag)[link.media.index];
    return el?{el,offset:0}:null;
  }
  let el=list[link.block],offset=link.offset;
  if(link.quote&&el?.textContent.slice(offset,offset+link.quote.length)!==link.quote){
    el=list.find(v=>v.textContent.includes(link.quote));
    if(el)offset=el.textContent.indexOf(link.quote);
  }
  return el?{el,offset}:null;
}
function findBookmark(scope,link){
  const position=bookmarkPosition(scope,link);
  if(!position)return null;
  const {el,offset}=position;
  const r=rectOf(el),line=link.quote&&rangeAt(el,offset);
  const y=line&&rectOf(line).height?rectOf(line).top:r.top+r.height*link.ratio;
  return {el,y};
}

export function setupReadingDesk({locateUnread,unreadCards,unreadPages,earlierUnread,getProject,getLocation,getBoard,getCards,getCard,current,getDocument,open,save,toggle,releaseScroll,toast}){
  const $=id=>document.getElementById(id);
  let index=new Map();
  let entries=[],tab='saved',signature='',ticket=0,project=null;
  const expanded=new Set(),panes=[];
  const folded=new Set();
  const foldKey=()=> 'talk-map-folded-favorites:'+project;
  function restoreFolds(){
    folded.clear();
    try{
      const saved=JSON.parse(localStorage.getItem(foldKey())||'[]');
      if(Array.isArray(saved))for(const id of saved)if(typeof id==='string'||id===null)folded.add(id);
    }catch{/* Optional local preference. */}
  }
  function savedContainers(tree,frag,query){
    const containers=new Map();
    function section(group,parent){
      const id=group?.id??null,name=group?.name??'未分框';
      const box=node('section',group?'saved-frame':'saved-loose');
      if(group){
        box.dataset.frame=id;
        box.dataset.depth=group.depth;
        box.classList.toggle('saved-deep',group.depth>=4);
        box.style.setProperty('--group-color',group.color);
        if(!group.depth){
          const star=node('span','saved-frame-star');
          star.innerHTML=icon('star');box.append(star);
        }
      }
      const heading=node('h4','saved-heading');
      const disclosure=button('saved-disclosure',name);
      const arrow=node('span','saved-arrow');
      const quantity=group?.count??tree.loose.length;
      disclosure.append(arrow,node('span','saved-name',name),node('span','saved-count',quantity));
      disclosure.setAttribute('aria-label',name+'，'+quantity+' 张收藏卡片');
      heading.append(disclosure);
      const body=node('div','saved-body'),items=node('div','saved-items');
      containers.set(id,items);body.append(items);
      box.append(heading,body);parent.append(box);
      const setOpen=on=>{body.hidden=!on;disclosure.setAttribute('aria-expanded',String(on));};
      setOpen(!!query||!folded.has(id));
      disclosure.onclick=()=>{
        setOpen(body.hidden);
        if(query)return;
        if(body.hidden)folded.add(id);else folded.delete(id);
        try{localStorage.setItem(foldKey(),JSON.stringify([...folded]));}catch{/* Memory only. */}
      };
      for(const child of group?.children||[])section(child,body);
    }
    for(const root of tree.roots)section(root,frag);
    if(tree.loose.length)section(null,frag);
    return containers;
  }
  const search=$('search'),threads=$('node-list'),head=$('count').parentElement;
  const list=node('div','node-list study-list');list.id='study-list';threads.before(list);
  head.classList.add('study-tabs');
  const count=$('count');head.replaceChildren();
  for(const [id,label] of [['saved','收藏'],['notes','笔记'],['unread','未读'],['threads','会话']]){
    const b=button('study-switch',label,null,label);b.dataset.tab=id;
    b.onclick=()=>{if(tab===id)return;tab=id;search.value='';list.scrollTop=0;search.dispatchEvent(new Event('input'));};
    head.append(b);
  }
  head.append(count);
  const guarded=fn=>async(...args)=>{try{await fn(...args);}catch(e){toast(e.message);}};
  async function visit(entry,link){
    const seq=++ticket,scope=getProject();
    const pane=await open(entry.id,()=>seq===ticket&&scope===getProject());
    if(seq!==ticket||scope!==getProject()||!pane)return;
    if(entry.unread)locateUnread(entry.id);
    const reader=panes.find(p=>p.el===pane);
    if(link)await reader?.jump(link);
  }
  function renderUnread(query){
    const {loading,more}=unreadPages();
    const items=unreadCards().filter(c=>!query||(c.title+' '+c.threadTitle+' '+c.answer).toLowerCase().includes(query))
      .sort((a,b)=>timeOf(b)-timeOf(a));
    count.textContent=items.length;
    const sig=JSON.stringify(['unread',query,loading,more,items.map(c=>[c.id,c.title,c.startedAt])]);
    if(signature===sig)return;
    signature=sig;
    const frag=document.createDocumentFragment();
    for(const c of items){
      const b=button('study-unread',c.title);
      const words=node('span','study-unread-words');
      words.append(node('span','study-unread-title',c.title));
      const date=timeOf(c);
      const hint=date?new Date(date).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
      words.append(node('small','',[hint,c.threadTitle!==c.title?c.threadTitle:''].filter(Boolean).join(' · ')));
      b.append(node('i','study-dot'),words);
      b.onclick=guarded(()=>visit({id:c.id,unread:true}));
      frag.append(b);
    }
    if(!items.length){
      const empty=node('div','study-empty');
      empty.append(node('strong','',loading?'正在检查未读问答…':query?'没有匹配的卡片':more?'已加载的卡片都已读':'没有未读卡片'));
      frag.append(empty);
    }
    if(more){
      const b=button('study-earlier','检查更早的未读卡片',null,'检查更早的问答');
      b.onclick=guarded(async()=>{b.disabled=true;try{await earlierUnread();}finally{b.disabled=false;}});
      frag.append(b);
    }
    list.replaceChildren(frag);
  }
  function timeOf(card){
    const raw=card.startedAt;
    if(!raw)return 0;
    return typeof raw==='number'?(raw<1e12?raw*1000:raw):Date.parse(raw)||0;
  }
  function renderList(){
    const query=search.value.toLowerCase().trim(),showThreads=tab==='threads';
    for(const el of head.querySelectorAll('button'))el.setAttribute('aria-pressed',String(el.dataset.tab===tab));
    head.querySelector('[data-tab="unread"]').classList.toggle('has-unread',tab!=='unread'&&unreadCards().length>0);
    search.placeholder='快捷键：“CTRL+F”';search.setAttribute('aria-label','文字搜索');
    threads.hidden=!showThreads;list.hidden=showThreads;
    if(tab==='unread')return renderUnread(query);
    if(showThreads){count.textContent=getBoard().nodes.length;signature='';return;}
    const saved=tab==='saved';
    const filtered=entries.filter(e=>saved?e.favorite:e.links.some(a=>a.type==='note'))
      .map(e=>saved?{...e,links:savedLinks(e)}:e)
      .filter(e=>!query||e.title.toLowerCase().includes(query)||e.links.some(a=>(a.label+' '+a.quote).toLowerCase().includes(query)));
    count.textContent=filtered.length;
    const tree=saved?savedTree(getBoard(),getCards(),filtered):null;
    const sig=JSON.stringify([tab,query,current(false),current(true),[...expanded],tree?.signature,filtered.map(e=>[e.id,tree?.owner.get(e.id),e.title,e.favorite,e.links])]);
    if(signature===sig)return;
    signature=sig;
    const frag=document.createDocumentFragment();
    const groups=saved?savedContainers(tree,frag,query):null;
    for(const entry of filtered){
      const group=node('section','study-group');
      group.classList.toggle('study-current',[current(false),current(true)].includes(entry.id));
      const title=tab==='saved'?button('study-card',entry.title,null,entry.title):
        button(entry.favorite?'study-card starred':'study-card',entry.title,entry.favorite?'star':'note',entry.title);
      title.onclick=guarded(()=>visit(entry));
      if(saved){
        group.dataset.savedCard=entry.id;
        const row=node('div','saved-row'),remove=button('saved-remove','取消收藏，保留书签和笔记','close');
        remove.onclick=guarded(async()=>{
          if(remove.disabled||!entries.some(e=>e.id===entry.id&&e.favorite))return;
          remove.disabled=true;
          const c=getCard(entry.id),at=entry.id.indexOf(':turn:');
          // Older pages need not be loaded to clear this owner's favorite.
          const ref=c||{threadId:at<0?entry.id:entry.id.slice(0,at),turnId:at<0?null:entry.id.slice(at+6)};
          try{await toggle({...ref,favorite:true});}finally{remove.disabled=false;}
        });
        row.append(title,remove);group.append(row);
      }else group.append(title);
      const links=entry.links.filter(a=>tab!=='notes'||a.type==='note');
      const showAll=expanded.has(entry.id)||query;
      const other=links.find(l=>l.type!==links[0].type);
      const preview=other?[links[0],other]:links.slice(0,2);
      for(const link of showAll?links:preview){
        const mark=link.type==='mark';
        const kind=mark?link.kind:link.type;
        const label=({note:'笔记',bookmark:'书签',underline:'下划线',highlight:'高亮'})[kind]||'标记';
        const b=button('study-link '+link.type,label+' · '+link.label,kind,compact(link.label,160));
        b.onclick=guarded(()=>visit(entry,link));group.append(b);
      }
      if(links.length>2&&!query){
        const more=button('study-more','展开或收起阅读记录',null,showAll?'收起记录':'另有 '+(links.length-2)+' 条记录');
        more.onclick=()=>{if(showAll)expanded.delete(entry.id);else expanded.add(entry.id);renderList();};group.append(more);
      }
      (saved?groups.get(tree.owner.get(entry.id)):frag).append(group);
    }
    if(!filtered.length){
      const empty=node('div','study-empty');
      empty.innerHTML=icon(tab==='saved'?'star':'note');
      empty.append(node('strong','',query?'没有匹配的记录':tab==='saved'?'还没有收藏':'还没有笔记'),
        node('p','',query?'试试更短的关键词':tab==='saved'?'点亮卡片上的星标，或在阅读时加书签、写笔记。':'选中正文并高亮，点击高亮的句子就能写笔记。'));
      frag.append(empty);
    }
    list.replaceChildren(frag);
  }
  function sync(){
    if(project!==getProject()){project=getProject();expanded.clear();restoreFolds();signature='';ticket++;tab='saved';list.scrollTop=0;}
    entries=readingIndex(getBoard(),getCards());
    index=new Map(entries.map(e=>[e.id,[...e.excerpts,...e.links]]));
    renderList();
    for(const pane of panes)pane.sync();
  }

  function mount(el,left){
    const root=el.querySelector('[data-reader-root]'),head=el.querySelector('.detail-head');
    const body=node('div','study-body'),rail=node('aside','study-rail');
    root.before(body);body.append(root,rail);
    const tools=node('div','study-tools');
    const star=button('study-tool','收藏卡片','star'),add=button('study-tool','查看书签','bookmark');
    const menu=button('study-tool','目录与书签','outline');
    tools.append(star,add,menu);head.insertBefore(tools,head.querySelector('[data-move-left],[data-floating-collapse]'));
    rail.setAttribute('aria-label','阅读导航');
    rail.innerHTML='<section class="study-index"><div class="study-heading">'+icon('outline')+'目录</div><nav aria-label="正文目录"></nav></section>'+
      '<section class="study-bookmarks" hidden><div class="study-heading">'+icon('bookmark')+'书签<small></small></div><div class="study-marks"></div></section>'+
      '<div class="study-margin" hidden></div>';
    const outline=rail.querySelector('nav'),marks=rail.querySelector('.study-marks'),notes=rail.querySelector('.study-margin');
    const location=node('span','study-location');
    rail.querySelector('.study-index .study-heading').append(location);
    function updateLocation(c){
      const {name,color}=getLocation(c);
      if(location.textContent!==name)location.textContent=name;
      if(location.dataset.color!==color){
        location.dataset.color=color;
        location.style.color=color;
      }
    }
    let marksStamp='';
    let bookmarksOnly=false;
    function bookmarksMode(value){
      bookmarksOnly=value;
      add.setAttribute('aria-pressed',String(value));
      rail.classList.toggle('bookmarks-only',value);
      marksStamp='';dirty=true;
    }
    const divider=node('div','study-resize');
    divider.tabIndex=0;divider.setAttribute('role','separator');
    divider.setAttribute('aria-orientation','vertical');
    divider.setAttribute('aria-label','调整目录宽度');
    divider.title='左右拖动调整目录宽度，双击恢复默认';
    rail.prepend(divider);
    let drag=null;
    const limits=()=>{
      const w=body.clientWidth;
      const max=Math.floor(wide?Math.min(w*.55,w-420):w*.91);
      return {min:Math.min(186,max),max};
    };
    function setWidth(width){
      const {min,max}=limits();
      if(width==null)rail.style.removeProperty('--rail-width');
      else rail.style.setProperty('--rail-width',Math.round(Math.min(max,Math.max(min,width)))+'px');
      schedule();
    }
    function endResize(){
      if(!drag)return;
      const {pointerId}=drag;
      drag=null;
      divider.removeAttribute('data-dragging');
      if(divider.hasPointerCapture(pointerId))divider.releasePointerCapture(pointerId);
    }
    divider.onpointerdown=e=>{
      if(e.button!==0||drag)return;
      e.preventDefault();e.stopPropagation();
      divider.setPointerCapture(e.pointerId);
      drag={pointerId:e.pointerId,start:e.clientX,width:rail.offsetWidth};
      divider.dataset.dragging='';
    };
    divider.onpointermove=e=>{
      if(e.pointerId===drag?.pointerId)setWidth(drag.width+drag.start-e.clientX);
    };
    divider.onlostpointercapture=divider.onpointerup=divider.onpointercancel=endResize;
    divider.ondblclick=()=>setWidth(null);
    divider.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End','Enter'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter')return setWidth(null);
      if(e.key==='Home'||e.key==='End')return setWidth(e.key==='Home'?limits().min:limits().max);
      setWidth(rail.offsetWidth+(e.key==='ArrowLeft'?1:-1)*(e.shiftKey?48:16));
    };
    const refreshWidth=()=>{
      if(!shown)return;
      const {min,max}=limits();
      divider.setAttribute('aria-valuemin',min);divider.setAttribute('aria-valuemax',max);
      divider.setAttribute('aria-valuenow',rail.offsetWidth);
      schedule();
    };
    new ResizeObserver(refreshWidth).observe(rail);
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('class','study-wires');svg.setAttribute('aria-hidden','true');body.append(svg);
    let id,wide=false,openSmall=false,hideWide=false,shown=false,sig='',frame=0,dirty=true,sequence=0;
    let links=[],excerpts=[],items=[],targets=[],active=-1,scroller=root;
    const cards=new Map(),folded=new Set();
    let followBody=false,browsing=false,sections=null;
    function followReading(){
      if(!shown||bookmarksOnly)return;
      followBody=true;browsing=false;schedule();
    }
    function browseOutline(event){
      browsing=true;followBody=false;
      if(!sections?.compact)return;
      // Opening earlier chapters must not displace the row under the pointer.
      const anchor=event.target.closest('.study-row')||[...outline.children].find(row=>
        !row.hidden&&rectOf(row).bottom>rectOf(outline).top);
      const before=anchor&&rectOf(anchor).top;
      sections.expand();
      if(anchor)outline.scrollTop+=rectOf(anchor).top-before;
      schedule();
    }
    for(const [box,act] of [[outline,browseOutline],[root,followReading]]){
      box.addEventListener('wheel',e=>{if(e.deltaY&&!e.ctrlKey&&!e.metaKey)act(e);},{passive:true});
      box.addEventListener('pointerdown',e=>{
        if(e.target===box||e.target.matches('.document-scroll')||e.pointerType==='touch'||e.button===1)act(e);
      },{passive:true});
      box.addEventListener('keydown',e=>{
        if(['PageUp','PageDown','Home','End','ArrowUp','ArrowDown'].includes(e.key))act(e);
      });
    }
    const card=()=>getCard(current(left));
    const refresh=()=>{
      const on=!!id&&(wide?!hideWide:openSmall);
      if(!on&&bookmarksOnly)bookmarksMode(false);
      body.classList.toggle('study-wide',on&&wide);body.classList.toggle('study-overlay',on&&!wide);
      rail.hidden=svg.hidden=!on;svg.style.display=on&&wide?'':'none';
      menu.setAttribute('aria-expanded',String(on));
      if(shown!==on){
        shown=on;dirty=true;endResize();setWidth(null);
        if(!shown){
          sections=null;followBody=browsing=false;
          outline.onpointerover=outline.onpointerleave=null;
          marksStamp='';contentResize.disconnect();items=[];targets=[];cards.clear();
          outline.replaceChildren();marks.replaceChildren();notes.replaceChildren();svg.replaceChildren();
        }
      }
      schedule();
    };
    function collapse(){if(openSmall){openSmall=false;refresh();}}
    menu.onclick=()=>{if(bookmarksOnly)bookmarksMode(false);else if(wide)hideWide=!hideWide;else openSmall=!openSmall;refresh();};
    document.addEventListener('pointerdown',e=>{if(openSmall&&!rail.contains(e.target)&&!tools.contains(e.target))collapse();},true);
    document.addEventListener('keydown',e=>{
      if(openSmall&&e.key==='Escape'&&!e.target.closest?.('.study-rename')){e.stopPropagation();collapse();menu.focus();}
    },true);
    star.onclick=guarded(()=>toggle(card()));
    // Keep the action outside prose so text offsets remain stable.
    const pin=button('study-media-pin','添加书签','bookmark','书签');
    body.append(pin);pin.hidden=true;
    let mediaTarget;
    root.addEventListener('pointerover',e=>{
      const media=e.target.closest('table,img');
      if(!media||!media.closest(sourceSelector)||!id){pin.hidden=true;return;}
      mediaTarget=media;
      const box=rectOf(media),bounds=rectOf(body),view=rectOf(scroller);
      pin.hidden=false;
      pin.style.left=Math.max(0,Math.min(box.right,view.right-10)-bounds.left-pin.offsetWidth-5)+'px';
      pin.style.top=Math.max(0,Math.max(box.top,view.top)-bounds.top+4)+'px';
    });
    body.addEventListener('pointerleave',()=>pin.hidden=true);
    root.addEventListener('scroll',()=>pin.hidden=true,true);
    pin.onclick=guarded(async()=>{
      const scope=mediaTarget?.closest(sourceSelector);
      if(!scope||!root.contains(scope))return;
      const tag=mediaTarget.localName,index=[...scope.querySelectorAll(tag)].indexOf(mediaTarget);
      const source=sourceKey(scope,id),media={tag,index};
      const prior=links.find(l=>l.type==='bookmark'&&l.source===source&&l.media?.tag===tag&&l.media.index===index);
      if(prior)return markDialog([prior],false);
      const desc=tag==='table'?[...(mediaTarget.rows[0]?.cells||[])].slice(0,5).map(c=>c.textContent).join(' · '):mediaTarget.alt;
      const label=compact((tag==='table'?'表格 ':'图片 ')+(index+1)+'  '+(desc||''),80);
      await save(source,{id:crypto.randomUUID(),label,excerpt:label,media,block:0,offset:0,ratio:0,quote:''});
      pin.hidden=true;toast('已添加书签');
    });
    async function bookmark(range,excerpt){
      const c=card();
      if(!id||c?.id!==id)return;
      return saveBookmark(root,scroller,id,range,excerpt,links,c);
    }
    add.onclick=()=>{
      const open=!(shown&&bookmarksOnly);
      bookmarksMode(open);
      if(wide)hideWide=!open;else openSmall=open;
      refresh();
      if(open)marks.scrollTop=0;
    };
    function sync(){
      const c=card();
      const next=c&&!c.draft&&!c.pending&&(c.kind==='file'||(!c.kind&&c.turnId))?c.id:null;
      tools.hidden=!next;
      if(next!==id){
        pin.hidden=true;mediaTarget=null;
        folded.clear();
        sections=null;followBody=browsing=false;
        bookmarksMode(false);id=next;sequence++;endResize();setWidth(null);openSmall=false;hideWide=false;sig='';links=[];excerpts=[];dirty=true;
        refresh();
      }
      if(!next)return;
      updateLocation(c);
      const entry=entries.find(e=>e.id===id);
      const saved=!!(entry?.favorite||c.favorite);
      star.setAttribute('aria-pressed',String(saved));
      star.title=saved?'取消收藏，保留书签和笔记':'收藏卡片';star.setAttribute('aria-label',star.title);
      const updated=entry?.links||[],quotes=entry?.excerpts||[];
      const stamp=JSON.stringify([updated,quotes]);
      if(sig!==stamp){sig=stamp;links=updated;excerpts=quotes;dirty=true;schedule();}
    }
    function schedule(){
      if(shown&&!frame)frame=requestAnimationFrame(layout);
    }
    const resize=new ResizeObserver(()=>{
      const now=body.clientWidth>=820;
      if(wide!==now){wide=now;openSmall=false;endResize();setWidth(null);refresh();}
      if(shown&&rail.style.getPropertyValue('--rail-width'))setWidth(parseFloat(rail.style.getPropertyValue('--rail-width')));
      refreshWidth();
      schedule();
    });
    resize.observe(body);
    if(left)new MutationObserver(()=>{
      if(el.hidden||el.classList.contains('left-collapsed')){endResize();setWidth(null);}
    }).observe(el,{attributes:true,attributeFilter:['class','hidden']});
    const contentResize=new ResizeObserver(schedule);
    new ResizeObserver(schedule).observe(location);
    const mutation=new MutationObserver(records=>{
      if(records.every(r=>r.target.parentElement?.closest('.thinking-timer')))return;
      dirty=true;
      const scroll=root.querySelector('.document-scroll')||root;
      if(scroll!==scroller){
        scroller.removeEventListener('scroll',schedule);scroller=scroll;
        scroller.addEventListener('scroll',schedule,{passive:true});
      }
      sync();schedule();
    });
    root.addEventListener('outline-change',()=>{dirty=true;schedule();});
    root.addEventListener('outline-position',()=>{followReading();schedule();});
    mutation.observe(root,{subtree:true,childList:true});
    root.addEventListener('scroll',schedule,{passive:true});
    root.addEventListener('load',schedule,true);
    notes.addEventListener('scroll',schedule,{passive:true});
    el.addEventListener('transitionend',schedule);
    el.addEventListener('animationend',schedule);
    function go(target,y){
      collapse();
      if(!target?.isConnected)return;
      followReading();
      releaseScroll(left);
      const inset=y!=null||target.matches('[data-annotation-id]')?scroller.clientHeight*.4:24;
      scroller.scrollTop+=(y??rectOf(target).top)-rectOf(scroller).top-inset;
      if(!matchMedia('(prefers-reduced-motion:reduce)').matches&&document.documentElement.dataset.motion!=='off'){
        target.animate([{boxShadow:'0 0 0 3px var(--studio-accent)'},{boxShadow:'0 0 0 3px transparent'}],{duration:980});
      }
      schedule();
    }
    async function jump(link){
      if(link.bookmarkNote)link={...link,type:'bookmark'};
      const seq=++sequence,source=id;
      collapse();
      // Floating readers animate with a scale transform. Resolve document
      // coordinates after that short animation, not in the transformed space.
      const flight=el.getAnimations().filter(a=>a.playState==='running'&&a.effect.getKeyframes().some(f=>f.transform));
      if(flight.length)await Promise.allSettled(flight.map(a=>a.finished));
      if(seq!==sequence||source!==current(left))return;
      if(link.page!=null)getDocument(left)?.go(link.page);
      // Keep virtual pages lazy. Wait only for the requested page or an in-flight reader transition.
      const deadline=performance.now()+8000;
      do{
        await nextFrame();
        if(seq!==sequence||source!==current(left))return;
        const scope=sourceFor(root,source,link.source);
        if(scope?.querySelector(prose)){
          const mark=link.type!=='bookmark'?scope.querySelector('[data-annotation-id="'+CSS.escape(link.id)+'"]'):null;
          const location=mark?{el:mark}:link.type==='bookmark'?findBookmark(scope,link):null;
          if(location){
            go(location.el,location.y);
            return;
          }
          break;
        }
        if(link.page==null||scope?.querySelector('.document-continue'))break;
        await new Promise(resolve=>setTimeout(resolve,80));
      }while(performance.now()<deadline);
      toast('原文位置暂时无法定位，已保留阅读记录');
    }
    function editMarks(b,rows,heading=false){
      const iconEl=b.querySelector('svg');
      if(!iconEl)return;
      iconEl.classList.add('mark-action');
      b.addEventListener('click',e=>{
        if(!iconEl.contains(e.target))return;
        e.stopImmediatePropagation();e.preventDefault();
        const choices=rows.flatMap(row=>row.bookmark&&row.bookmark!==row.link?[row.link,row.bookmark]:[row.link]);
        markDialog(choices,heading);
      },true);
    }
    function markDialog(choices,heading){
      const project=getProject(),dialog=node('dialog','study-dialog');
      const form=node('form',''),select=node('select',''),caption=node('input',''),note=node('textarea','');
      const remove=button('danger','删除标记',null,'删除'),cancel=button('','取消',null,'取消'),submit=button('primary','保存',null,'保存');
      submit.type='submit';cancel.onclick=()=>dialog.close();
      const quote=node('blockquote',''),actions=node('div','study-actions');
      for(const l of choices)select.add(new Option(({highlight:'高亮',underline:'下划线'})[l.kind]||(l.type==='bookmark'?'书签':'笔记')+' · '+compact(l.label||l.quote,38)));
      select.hidden=choices.length<2;
      select.onchange=()=>{
        const l=choices[select.selectedIndex],book=l.type==='bookmark';
        const a=getBoard().cardViews?.[l.source]?.annotations?.find(a=>a.id===l.id);
        quote.textContent=l.excerpt||l.quote||l.label;
        caption.hidden=heading;caption.maxLength=book?120:240;caption.value=book?l.label:(l.caption||compact(l.quote,240));
        caption.placeholder='目录显示文字';caption.setAttribute('aria-label',caption.placeholder);
        note.value=(book?l.note:a?.note)||'';
        remove.textContent=book?'删除书签':'删除标记';
        remove.setAttribute('aria-label',remove.textContent);remove.title=remove.textContent;
      };
      select.onchange();note.maxLength=6000;note.placeholder='写下你的笔记…';note.rows=5;
      actions.append(remove,cancel,submit);
      form.append(node('strong','','编辑标记'),select,quote,caption,note,actions);dialog.append(form);
      document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();note.focus();
      const commit=guarded(async deleting=>{
        if(project!==getProject())return dialog.close();
        const l=choices[select.selectedIndex],label=caption.value.trim(),text=note.value.trim();
        if(!deleting&&!label)return toast('请填写目录文字');
        submit.disabled=remove.disabled=true;
        try{
          if(l.type==='bookmark')await save(l.source,deleting?{id:l.id,remove:true}:{id:l.id,edit:true,label,note:text});
          else{
            const old=getBoard().cardViews[l.source]?.annotations||[];
            if(!old.some(a=>a.id===l.id))return dialog.close();
            const records=deleting?old.filter(a=>a.id!==l.id):old.map(a=>a.id===l.id?{...a,note:text,...(!heading?{caption:label}:{})}:a);
            await save(l.source,undefined,records);
          }
          dialog.close();toast(deleting?'已删除':'已保存');
        }finally{submit.disabled=remove.disabled=false;}
      });
      remove.onclick=()=>commit(true);
      form.onsubmit=e=>{e.preventDefault();commit(false);};
    }
    function renderMarks(){
      const bookmarks=links.filter(l=>l.type==='bookmark');
      const stamp=JSON.stringify([id,bookmarks.map(v=>[v.id,v.label,v.source])]);
      if(stamp===marksStamp)return;
      marksStamp=stamp;
      rail.querySelector('.study-bookmarks').hidden=!bookmarksOnly;
      if(!bookmarksOnly){marks.replaceChildren();return;}
      rail.querySelector('.study-bookmarks small').textContent=bookmarks.length;
      marks.replaceChildren();
      if(bookmarksOnly&&!bookmarks.length)marks.append(node('p','bookmark-help','还没有书签。选中正文或点击高亮的句子，即可添加书签。'));
      for(const link of bookmarks){
        const row=node('div','study-mark');
        const b=button('study-anchor',link.label,'bookmark',link.label);
        b.onclick=guarded(()=>jump(link));
        const edit=button('study-edit','编辑书签与笔记','note');
        edit.onclick=()=>markDialog([link],false);editMarks(b,[{link}]);
        const del=button('study-delete','删除此书签','close');
        del.onclick=guarded(async()=>{await save(link.source,{id:link.id,remove:true});toast('已删除书签');});
        row.append(b,edit,del);marks.append(row);
      }
    }
    function buildIndex(){
      items=[];active=-1;
      const frag=document.createDocumentFragment();
      function addItem(target,text,depth,page,entry){
        const label=compact(text,100);if(!label)return;
        const b=button('study-anchor',label,null,label);
        b.onclick=()=>{sequence++;if(entry){collapse();followReading();getDocument(left).jump(entry);}else if(page!=null){collapse();getDocument(left).go(page);}else go(target);};
        items.push({target,b,depth,rows:[],titleMarks:[]});
      }
      function addHeadings(headings){
        const level=h=>/^H[1-6]$/.test(h.tagName)?Number(h.tagName[1]):null;
        const base=Math.min(6,...headings.map(level).filter(Boolean));
        let depth=0;
        for(const h of headings){
          if(level(h))depth=1+level(h)-base;
          const prefix=h.textContent.trim().match(/^(\d+(?:\.\d+)+)(?:\D|$)/);
          const rank=level(h)?depth:prefix?prefix[1].split('.').length:depth+1;
          addItem(h,h.textContent,rank);
        }
      }
      const pages=root.querySelectorAll('[data-document-page]');
      if(pages.length){
        const entries=getDocument(left)?.outline||[];
        if(entries.length){
          for(const entry of entries){
            const page=pages[entry.page];if(!page)continue;
            const target=entry.block!=null?page.querySelector('[data-outline-block="'+entry.block+'"]'):null;
            addItem(target||page,entry.text,entry.depth,entry.page,entry);
          }
        }else for(const page of pages){
          const index=Number(page.dataset.documentPage);
          const label=page.querySelector('.document-page-label')?.textContent;
          addItem(page,label||card()?.title||'第 '+(index+1)+' 页',0,index);
          addHeadings([...page.querySelectorAll('h1,h2,h3,h4,h5,h6')]);
        }
      }else for(const turn of root.querySelectorAll('.turn-detail')){
        for(const msg of turn.querySelectorAll('.message')){
          if(msg.classList.contains('user')){
            addItem(msg,msg.querySelector(prose)?.textContent||'我的提问',0);continue;
          }
          const headings=[...msg.querySelectorAll('.rich-text :is(h1,h2,h3,h4,h5,h6,p>strong:first-child)')].filter(h=>
            h.tagName!=='STRONG'||(h.parentElement.firstChild===h&&h.textContent.length<80));
          if(!headings.length)addItem(msg,'回答',1);
          addHeadings(headings);
          const outputs=msg.querySelector('.answer-output-list');if(outputs)addItem(outputs,'产出文件',1);
        }
      }
      // Group anchors within their own turn or document page. A bookmark and
      // a mark on the same selection share one row, even across inline markup.
      const noteMap=new Map(links.filter(l=>l.type==='note').map(l=>[l.id,l]));
      const scopes=new Map(),firstMark=new Map();
      targets=[];
      for(const scope of root.querySelectorAll(sourceSelector)){
        const source=sourceKey(scope,id);
        scopes.set(source,{scope,headings:[]});
        for(const mark of scope.querySelectorAll('[data-annotation-id]')){
          const key=mark.dataset.annotationId,link=noteMap.get(key);
          if(link&&link.source===source)targets.push({mark,link});
          if(!firstMark.has(key))firstMark.set(key,mark);
        }
      }
      for(const item of items)scopes.get(sourceKey(item.target,id))?.headings.push(item);
      // Pages without a chapter title belong to the preceding section.
      let section;
      for(const group of scopes.values()){
        if(!group.scope.hasAttribute('data-document-page'))continue;
        if(group.headings.length)section=group.headings.at(-1);
        else if(section||items[0])group.headings.push(section||items[0]);
      }
      const rows=[],marked=new Map();
      for(const link of excerpts){
        const row={link,anchor:firstMark.get(link.id),label:link.quote};
        rows.push(row);marked.set(link.id,row);
      }
      for(const link of links){
        if(link.type!=='bookmark')continue;
        const group=scopes.get(link.source);if(!group)continue;
        const pos=bookmarkPosition(group.scope,link,group.blocks??=blocks(group.scope));
        if(pos&&link.note)targets.push({mark:link.media?pos.el:rangeAt(pos.el,pos.offset)||pos.el,link:{...link,label:link.note}});
        const text=pos&&!link.media&&rangeAt(pos.el,pos.offset);
        const anchor=text?.startContainer||pos?.el;
        const match=marked.get(anchor?.parentElement?.closest('[data-annotation-id]')?.dataset.annotationId);
        const label=link.excerpt||link.label;
        if(match&&match.link.source===link.source&&compact(match.label,80)===compact(label,80)){
          match.bookmark=link;
        }else rows.push({link,anchor,label,bookmark:link,offset:text?.startOffset||0});
      }
      for(const row of rows){
        const headings=scopes.get(row.link.source)?.headings;
        if(!headings?.length)continue;
        const item=row.anchor&&headings.findLast(h=>h.target===row.anchor||h.target.contains(row.anchor)||
          (h.target.compareDocumentPosition(row.anchor)&Node.DOCUMENT_POSITION_FOLLOWING));
        // Only a real heading can absorb a mark. A page or answer wraps its entire body.
        if(item?.target.matches('h1,h2,h3,h4,h5,h6,strong')&&item.target.contains(row.anchor)){
          const heading=item.target;
          const range=new Range();range.selectNodeContents(heading);range.setEnd(row.anchor,row.offset||0);
          const prefix=range.toString(),quote=compact(row.link.excerpt||row.link.quote,240);
          const rest=compact(heading.textContent.slice(prefix.length),240);
          if((row.link.type==='bookmark'&&!row.link.excerpt)||rest.startsWith(quote)){
            const start=compact(prefix,100).length;
            item.titleMarks.push({...row,start,length:quote.length});
            continue;
          }
        }
        (item||headings[0]).rows.push(row);
      }
      // Keep buttons in reading order. Draw only the branches with siblings ahead.
      const stack=[],tree=[];
      let deepest=0,hasExcerpts=false;
      function addHeading(b,depth){
        while(stack.length&&stack.at(-1).depth>=depth)stack.pop();
        const parent=stack.at(-1),row={b,depth,parent,level:stack.length};
        if(parent)parent.last=row;
        tree.push(row);stack.push(row);
        deepest=Math.max(deepest,row.level);
        return row;
      }
      const occurrences=new Map();
      for(const [index,item] of items.entries()){
        if(item.titleMarks.length){
          const b=item.b,span=b.querySelector('span'),text=span.textContent;
          const bookmark=item.titleMarks.some(r=>r.bookmark);
          const symbol=bookmark?'bookmark':item.titleMarks.some(r=>r.link.hasNote)?'note':item.titleMarks[0].link.kind;
          b.insertAdjacentHTML('afterbegin',icon(symbol));
          editMarks(b,item.titleMarks,true);
          const types=new Set(bookmark?['书签']:[]);
          const styles=Array(text.length).fill('');
          for(const {link,start,length} of item.titleMarks){
            if(link.hasNote)types.add('笔记');
            if(!['highlight','underline'].includes(link.kind))continue;
            types.add(link.kind==='highlight'?'高亮':'下划线');
            const at=start+(text[start]===' '?1:0);
            for(let j=at;j<Math.min(text.length,at+length);j++)styles[j]+=' title-'+link.kind;
          }
          span.replaceChildren();
          for(let i=0,j;i<text.length;i=j){
            j=i+1;while(j<text.length&&styles[j]===styles[i])j++;
            span.append(styles[i]?node('i',styles[i].trim(),text.slice(i,j)):text.slice(i,j));
          }
          b.title=[text,...types].join(' · ');b.setAttribute('aria-label',b.title);
        }
        const heading=addHeading(item.b,item.depth);
        const key=JSON.stringify([sourceKey(item.target,id),item.depth,item.b.textContent]);
        const ordinal=occurrences.get(key)||0;
        occurrences.set(key,ordinal+1);
        heading.key=key+ordinal;
        heading.index=index;
        item.row=heading;
        // The question is a container; chapters start at the first answer heading.
        heading.question=item.target.matches('.message.user');
        if(item.target.matches('.answer-output-list'))heading.chapter=items[index-1]?.row?.chapter;
        else if(!heading.question)heading.chapter=heading.parent?.chapter||heading;
        item.rows.sort((a,b)=>{
          if(!a.anchor||!b.anchor||a.anchor===b.anchor)return 0;
          return a.anchor.compareDocumentPosition(b.anchor)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1;
        });
        for(const {link,label,bookmark} of item.rows){
          const kind=link.kind||'bookmark',hasNote=link.hasNote;
          const type=kind==='underline'?'下划线':kind==='highlight'?'高亮':kind==='bookmark'?'书签':'笔记';
          const title=[bookmark&&'书签 · '+bookmark.label,kind!=='bookmark'&&type+' · '+label,hasNote&&kind!=='plain'&&'含笔记'].filter(Boolean).join(' · ');
          const b=button('study-anchor study-excerpt',title,bookmark?'bookmark':hasNote?'note':kind,compact(link.caption||(bookmark?.renamed?bookmark.label:label),240));
          editMarks(b,[{link,bookmark}]);
          b.dataset.kind=kind;
          b.onclick=guarded(()=>jump(link));
          // Excerpts are leaves. Keep their real parent but align them past every heading.
          hasExcerpts=true;
          heading.last={b,parent:heading};
          tree.push(heading.last);
        }
      }
      const levels=Math.max(1,deepest+(hasExcerpts?1:0));
      outline.style.setProperty('--levels',levels);
      const automatic=new Set();
      const closed=row=>folded.has(row.key)||automatic.has(row);
      function applyFolds(){
        for(const row of tree){
          const parent=row.parent;
          row.hiddenBy=parent?.hiddenBy||(parent?.toggle&&closed(parent)?parent:null);
          row.wrap.hidden=!!row.hiddenBy;
          if(row.index!=null)items[row.index].visibleIndex=row.hiddenBy?.index??row.index;
          if(row.toggle){
            const open=!closed(row);
            row.toggle.setAttribute('aria-expanded',String(open));
            row.toggle.title=(open?'收起':'展开')+'「'+row.b.textContent+'」';
            row.toggle.setAttribute('aria-label',row.toggle.title);
          }
        }
      }
      for(const row of tree){
        const {b,level=levels}=row;
        const wrap=row.wrap=node('div','study-row');
        if(row.chapter===row)wrap.classList.add('study-chapter');
        wrap.style.setProperty('--level',level);
        if(row.last){
          b.classList.add('study-parent');
          const toggle=row.toggle=button('study-fold','展开');
          toggle.onclick=()=>{
            if(closed(row)){
              folded.delete(row.key);
              automatic.delete(row);
            }else{
              folded.add(row.key);
            }
            applyFolds();sections.changed(closed(row)?null:row);schedule();
          };
          wrap.append(toggle);
        }
        for(let child=row;child.parent;child=child.parent){
          const last=child.parent.last===child;
          if(last&&child!==row)continue;
          const guide=node('div','study-guide');
          guide.setAttribute('aria-hidden','true');
          guide.style.setProperty('--column',child.parent.level);
          (child.parent.guides??=[]).push(guide);
          if(row.toggle)guide.classList.add('to-parent');
          if(child===row)guide.classList.add('elbow');
          if(last)guide.classList.add('end');
          b.append(guide);
        }
        wrap.append(b);frag.append(wrap);
      }
      outline.replaceChildren(frag);
      sections=makeSections(tree,applyFolds,automatic);
      applyFolds();
      renderMarks();
      for(const [key,el] of cards)if(!noteMap.has(key)&&!links.some(l=>l.id===key&&l.note)){el.remove();cards.delete(key);}
      contentResize.disconnect();
      for(const el of root.querySelectorAll('.turn-detail,.document-continuous'))contentResize.observe(el);
      dirty=false;
    }

    function makeSections(tree,applyFolds,automatic){
      const chapters=tree.filter(r=>r.chapter===r);
      const anchors=tree.filter(r=>r.question||r.chapter===r);
      const byElement=new Map(tree.map(r=>[r.wrap,r]));
      let current=null,selected=null,hover=null,painted=null;
      let width=-1,height=-1,pins=[],pinTop=0,pinBottom=0,repin=false;
      let excess=0,last=null,manualOpen=null;
      function paint(){
        const next=hover||selected;
        if(painted===next)return;
        for(const [r,on] of [[painted,false],[next,true]]){
          for(const group of [r,r?.parent]){
            group?.wrap.classList.toggle('study-path',on);
            for(const guide of group?.guides||[])guide.classList.toggle('near',on);
          }
        }
        painted=next;
      }
      outline.onpointerover=e=>{
        if(document.documentElement.dataset.outlineStyle!=='focus')return;
        hover=byElement.get(e.target.closest('.study-row'));paint();
      };
      outline.onpointerleave=()=>{hover=null;paint();};
      function clearPins(){
        for(const r of pins){r.wrap.classList.remove('study-pinned');r.wrap.style.removeProperty('top');r.wrap.style.removeProperty('bottom');}
        pins=[];pinTop=pinBottom=0;
      }
      function pin(){
        clearPins();
        if(!current||outline.scrollHeight<=outline.clientHeight)return;
        // Reserve reading room even when there are too many chapter headings to pin.
        const limit=outline.clientHeight*.35;
        const before=anchors.filter(r=>r.index<=current.index&&!r.hiddenBy).reverse();
        const after=anchors.filter(r=>r.index>current.index&&!r.hiddenBy);
        for(const [side,list] of [['top',before],['bottom',after]]){
          const chosen=[];
          let total=0;
          const question=list.find(r=>r.question);
          for(const r of question?[question,...list.filter(r=>r!==question)]:list){
            if(total+r.h>limit)continue;
            total+=r.h;
            chosen.push(r);
          }
          chosen.sort((a,b)=>side==='top'?b.index-a.index:a.index-b.index);
          pins.push(...chosen);
          if(side==='top')pinTop=total;else pinBottom=total;
          for(const r of chosen){
            total-=r.h;r.wrap.style[side]=total+'px';r.wrap.classList.add('study-pinned');
          }
        }
      }
      function show(next,end){
        current=next;last=end;
        automatic.clear();
        if(next){
          let remaining=excess;
          const distance=r=>Math.max(next.index-r.index,r.index-end.index,0);
          const outside=chapters.filter(r=>r.saved>0&&r!==manualOpen&&distance(r)>0);
          outside.sort((a,b)=>distance(b)-distance(a));
          for(const r of outside){
            if(remaining<=1)break;
            automatic.add(r);remaining-=r.saved;
          }
        }
        applyFolds();pin();
      }
      return {
        get compact(){return !!current;},
        expand(){manualOpen=null;show(null,null);},
        changed(open){manualOpen=open;repin=true;},
        fit(index,noteSpace,firstVisible,lastVisible){
          if(!tree.length)return false;
          const w=rail.clientWidth;
          const available=rail.clientHeight-outline.offsetTop-noteSpace;
          const measure=w!==width||height!==available||repin;
          if(measure){
            // Measure actual overflow with the user's folds and visible notes in place.
            clearPins();
            automatic.clear();applyFolds();
            width=w;
            excess=outline.scrollHeight-outline.clientHeight;
            for(const r of chapters)r.saved=0;
            for(const r of tree){
              r.h=r.wrap.offsetHeight;
              const owner=r.index==null?r.parent.chapter:r.chapter;
              if(owner&&owner!==r&&(r.index==null||r.level>owner.level))owner.saved+=r.h;
            }
          }
          const next=followBody&&excess>1?items[firstVisible]?.row?.chapter||items[firstVisible]?.row:null;
          const end=next?(items[lastVisible]?.row?.chapter||items[lastVisible]?.row||next):null;
          const changed=next!==current||end!==last;
          if(next!==current)manualOpen=null;
          if(changed||measure){hover=null;show(next,end);}
          repin=false;
          height=available;
          selected=items[items[index]?.visibleIndex]?.row;paint();
          return changed||measure;
        },
        reveal(b){
          const top=rectOf(outline).top,delta=rectOf(b).top-top;
          // A sticky chapter title can be visible while its first child is covered.
          if(current&&selected===current&&current.last&&!current.last.hiddenBy){
            const bottom=rectOf(current.last.wrap).bottom-top;
            const room=outline.clientHeight-pinBottom;
            if(bottom>room&&bottom-delta<=room-pinTop+current.h){
              outline.scrollTop+=bottom-room;
              return;
            }
          }
          if(b.parentElement.classList.contains('study-pinned')&&delta>=0&&delta+b.offsetHeight<=outline.clientHeight+1)return;
          if(delta<pinTop||delta+b.offsetHeight>outline.clientHeight-pinBottom)
            outline.scrollTop+=delta-(outline.clientHeight+pinTop-pinBottom-b.offsetHeight)/2;
        }
      };
    }

    function layout(){
      frame=0;
      if(!shown||!id||!body.clientHeight)return;
      if(dirty)buildIndex();
      const viewport=rectOf(scroller),bounds=rectOf(body);
      let low=0,high=items.length-1;
      while(low<high){
        const mid=Math.ceil((low+high)/2);
        if(rectOf(items[mid].target).top<=viewport.top+52)low=mid;else high=mid-1;
      }
      const web=getDocument(left)?.position;
      if(web)low=web.first;
      const current=web?web.active:scroller.scrollHeight>scroller.clientHeight&&scroller.scrollTop+scroller.clientHeight>=scroller.scrollHeight-2?items.length-1:low;
      if(bookmarksOnly){svg.replaceChildren();return;}
      const firstVisible=low;
      if(followBody){
        high=items.length-1;
        while(low<high){
          const mid=Math.ceil((low+high)/2);
          if(rectOf(items[mid].target).top<viewport.bottom-4)low=mid;else high=mid-1;
        }
      }
      const lastVisible=web?web.end:low;
      const visible=new Map();
      for(const {mark,link} of targets){
        if(visible.has(link.id))continue;
        const r=[...mark.getClientRects()].find(r=>r.width&&r.height&&r.bottom>viewport.top&&r.top<viewport.bottom&&r.left<viewport.right&&r.right>viewport.left);
        if(!r||r.bottom<=0)continue;
        const x=Math.min(viewport.right-8,r.right+3)-bounds.left;
        const y=Math.min(viewport.bottom-2,Math.max(viewport.top+2,r.bottom+5))-bounds.top;
        visible.set(link.id,{x,y,link});
      }
      for(const [key,item] of cards)if(!visible.has(key)){item.remove();cards.delete(key);}
      for(const [key,{link}] of visible){
        if(cards.has(key)){
          const b=cards.get(key);
          if(b.title!==link.label){b.title=link.label;b.querySelector('span').textContent=link.label;}
          continue;
        }
        const b=node('div','study-note');
        b.title=link.label;
        const jumpButton=button('study-note-jump',link.label,'note',link.label);
        jumpButton.onclick=guarded(()=>jump(link));
        const clear=button('study-note-clear','仅删除笔记，保留原标记');
        clear.textContent='×';
        const project=getProject();
        clear.onclick=guarded(async()=>{
          if(project!==getProject()||clear.disabled)return;
          const view=getBoard().cardViews?.[link.source];
          if(!view)return;
          clear.disabled=true;
          try{
            const change=clearNoteChange(view,link);
            if(!change)return;
            await save(link.source,change.bookmark,change.annotations);
            toast('已删除笔记，原标记已保留');
          }finally{clear.disabled=false;}
        });
        b.append(jumpButton,clear);
        cards.set(key,b);notes.append(b);
      }
      const visibilityChanged=notes.hidden!==!visible.size;
      notes.hidden=!visible.size;
      const rows=[...visible.values()].map(r=>({...r,height:cards.get(r.link.id).offsetHeight}));
      const space=Math.min(bounds.height*.38,rows.reduce((h,r)=>h+r.height+9,16));
      notes.style.setProperty('--note-space',space+'px');
      const changed=sections?.fit(current,rows.length?space+1:0,firstVisible,lastVisible);
      const index=items[current]?.visibleIndex??current;
      const activeChanged=active!==index;
      if(activeChanged){
        items[active]?.b.removeAttribute('aria-current');active=index;
        items[index]?.b.setAttribute('aria-current','location');
      }
      if(!browsing&&(activeChanged||visibilityChanged||changed)&&items[index])sections.reveal(items[index].b);
      if(!rows.length){if(svg.childElementCount)svg.replaceChildren();return;}
      const margin=rectOf(notes);
      const start=margin.top-bounds.top+12;
      const placed=visibleNotes(rows,start,Math.max(bounds.height-14,...rows.map(r=>r.y)));
      const wires=document.createDocumentFragment();
      for(const row of placed){
        const b=cards.get(row.link.id),x2=margin.left-bounds.left+14;
        b.style.top=row.start-(margin.top-bounds.top)+'px';
        const y2=row.start+row.height/2-notes.scrollTop;
        if(!wide||y2<start-4||y2>bounds.height)continue;
        const bend=viewport.right-bounds.left-22;
        const dot=document.createElementNS(svg.namespaceURI,'circle');
        dot.setAttribute('cx',row.x);dot.setAttribute('cy',row.y);dot.setAttribute('r','2.3');
        dot.setAttribute('fill','var(--studio-accent)');wires.append(dot);
        const path=document.createElementNS(svg.namespaceURI,'path');
        path.setAttribute('d','M'+row.x+' '+row.y+' H'+Math.max(row.x,bend-8)+' C'+(bend+14)+' '+row.y+' '+(x2-16)+' '+y2+' '+x2+' '+y2);
        wires.append(path);
      }
      svg.replaceChildren(wires);
    }
    return {root,el,sync,jump,bookmark:guarded(bookmark)};
  }
  async function saveBookmark(root,scroller,id,range,excerpt,links,c){
    const link=bookmarkAt(root,scroller,id,range);
    if(!link)return toast('等正文载入后再添加书签');
    link.excerpt=compact(excerpt||range?.toString()||link.label,240);
    if(excerpt)link.label=compact(excerpt,80)||link.label;
    if(links.some(l=>l.type==='bookmark'&&!l.media&&l.source===link.source&&l.block===link.block&&l.offset===link.offset&&(link.quote||Math.abs(l.ratio-link.ratio)<.04)))return toast('这里已有书签');
    await save(link.source,link);
    toast(c.favorite?'已添加书签':'已添加书签并收藏卡片');
  }
  const compareBookmark=guarded(async(element,range,excerpt)=>{
    const root=element.closest('.compare-page [data-reader-root]');
    const id=element.closest('[data-source-card]')?.dataset.sourceCard;
    const c=getCard(id);
    if(!root||!c)return toast('请先加载来源卡片');
    const scroller=root.querySelector('.document-scroll')||root.closest('.compare-scroll');
    return saveBookmark(root,scroller,id,range,excerpt,entries.find(e=>e.id===id)?.links||[],c);
  });
  panes.push(mount($('detail'),false),mount($('floating-reader'),true));
  sync();
  return {sync,records:id=>index.get(id),visitRecord(id,key){
    const record=index.get(id)?.find(r=>r.type+':'+r.id===key);
    if(record)return visit({id},record);
  },bookmark:(element,range,excerpt)=>element.closest('.compare-page')?compareBookmark(element,range,excerpt):panes.find(p=>p.root.contains(element))?.bookmark(range,excerpt)};
}
