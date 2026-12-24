import {ownerIndex,readingIndex} from './reading-model.mjs';

export function setupFind({api,getBoard,getCards,getProject,open,release,toast}){
  const box=document.createElement('dialog');
  box.className='study-dialog';
  box.innerHTML='<strong>搜索当前项目</strong><input type="search" maxlength="160" aria-label="搜索卡片" placeholder="问题、回答、书签或笔记"><small role="status"></small><div class="study-results"></div><div class="study-actions"><button>关闭</button></div>';
  document.body.append(box);
  const input=box.querySelector('input'),list=box.querySelector('.study-results'),status=box.querySelector('small');
  let serial=0,scope,timer;
  box.querySelector('button').onclick=()=>box.close();
  box.onclose=()=>{clearTimeout(timer);serial++;list.replaceChildren();};
  document.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey)||e.altKey||e.key.toLowerCase()!=='f')return;
    if(!box.open&&document.querySelector('dialog[open]'))return;
    e.preventDefault();e.stopImmediatePropagation();
    show();
  },true);
  const trigger=document.getElementById('search');
  trigger.readOnly=true;
  trigger.onclick=()=>show();
  trigger.onkeydown=e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();show();}
    else if(e.key.length===1&&!e.ctrlKey&&!e.altKey&&!e.metaKey){e.preventDefault();show(e.key);}
  };
  function show(seed){
    if(scope!==getProject())input.value='';
    if(seed)input.value=seed;
    scope=getProject();
    if(!box.open)box.showModal();
    input.focus();if(!seed)input.select();input.oninput();
  }
  input.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter')list.firstElementChild?.click();
    if(e.key==='ArrowDown'){e.preventDefault();list.firstElementChild?.focus();}
  };
  input.oninput=()=>{
    clearTimeout(timer);
    const key=++serial,q=input.value.trim().toLowerCase();
    const valid=()=>box.open&&serial===key&&scope===getProject();
    list.replaceChildren();status.textContent='收藏优先 · Enter 打开 · Esc 关闭';
    if(!q)return;
    const board=getBoard(),cards=getCards(),views=board.cardViews||{},owner=ownerIndex(views);
    const results=new Map(),favorites=new Set(),titles=new Map();
    const entries=readingIndex(board,cards);
    for(const entry of entries)if(entry.favorite)favorites.add(entry.id);
    for(const c of cards)if(c.favorite)favorites.add(owner(c.id));
    function add(source,title,text){
      const id=owner(source);
      if(views[id]?.hidden||views[id]?.retried||results.has(id))return;
      const i=text.toLowerCase().indexOf(q);
      if(i<0)return;
      const b=document.createElement('button'),name=document.createElement('b'),excerpt=document.createElement('small'),hit=document.createElement('mark');
      name.textContent=(titles.get(id)||title||'问答').slice(0,85);
      hit.textContent=text.slice(i,i+q.length);
      excerpt.append(text.slice(Math.max(i-28,0),i),hit,text.slice(i+q.length,i+q.length+50));
      b.append(name,excerpt);
      if(favorites.has(id)){b.dataset.saved='';list.insertBefore(b,list.querySelector('button:not([data-saved])'));}else list.append(b);
      results.set(id,b);
      b.onclick=async()=>{
        if(!valid())return;
        const project=scope;
        box.close();
        try{
          const pane=await open(id,()=>!box.open&&project===getProject());
          if(!pane||box.open||project!==getProject())return;
          release();
          const root=pane.querySelector('[data-reader-root]');
          const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
          for(let n;n=walker.nextNode();){
            const at=n.data.toLowerCase().indexOf(q);
            if(at<0||!n.parentElement.getClientRects().length)continue;
            const range=new Range();range.setStart(n,at);range.setEnd(n,Math.min(n.length,at+q.length));
            const scroller=root.querySelector('.document-scroll')||root;
            scroller.scrollTop+=range.getBoundingClientRect().top-scroller.getBoundingClientRect().top-scroller.clientHeight*.4;
            const h=new Highlight(range);CSS.highlights.set('tm-match',h);
            setTimeout(()=>{if(CSS.highlights.get('tm-match')===h)CSS.highlights.delete('tm-match');},5000);
            break;
          }
        }catch(e){toast(e.message);}
      };
    }
    for(const c of cards)if(!c.draft&&!c.loading){
      titles.set(c.id,c.title);
      add(c.id,c.title,[c.title,c.question,c.answer,c.summary].join(' '));
    }
    for(const e of entries)add(e.id,e.title,[e.title,...e.links.flatMap(l=>[l.label,l.quote]),...e.excerpts.flatMap(l=>[l.caption,l.quote])].join(' '));
    const first=new Set([...favorites].map(id=>id.split(':turn:')[0]));
    const threads=[...board.nodes].sort((a,b)=>Number(first.has(b.id))-Number(first.has(a.id)));
    const progress=()=>results.size+' 张卡片 · 收藏优先';
    status.textContent=progress()+' · 正在查找历史回答…';
    timer=setTimeout(async()=>{
      let missed=0;
      for(const {id} of threads){
        const seen=new Set();let cursor=null;
        try{
          do{
            if(!valid())return;
            seen.add(cursor);
            const batch=await api('searchTurns',{id,query:q,cursor},scope);
            if(!valid())return;
            for(const t of batch.hits)add(id+':turn:'+t.id,t.title,t.snippet);
            cursor=batch.nextCursor;
            status.textContent=progress()+' · 正在查找历史回答…';
          }while(cursor&&!seen.has(cursor));
        }catch{missed++;}
      }
      if(valid())status.textContent=progress()+(missed?' · '+missed+' 个会话暂时无法读取':'');
    },400);
  };
}
