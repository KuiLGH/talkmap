import {readingIndex} from './reading-model.mjs';

const clip=(text,n)=>text.length<=n?text:text.slice(0,n-1)+'…';
const kinds={note:'笔记',bookmark:'书签',mark:'标记',card:'卡片',file:'文件'};
const paths={
  note:'M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13q2 0 2-2v-7M9 15l1-4 9-9 3 3-9 9z',
  bookmark:'M5 21V5q0-2 2-2h10q2 0 2 2v16l-7-5z',
  mark:'M5 17l-1-4 11-11 6 6-11 11-5-2zM4 17l-2 4h9M8 10l6 6',
  card:'M3 4h18v16H3zM7 9h10M7 14h6',
  file:'M6 2h8l5 5v15H5V2zM14 2v6h5M8 12h8m-8 4h6',
  plus:'M5 12h14M12 5v14',close:'M6 6l12 12M18 6L6 18',check:'M4 12l5 5L20 6'
};
const glyph=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[k]||paths.card)+'"/></svg>';

// Keep a snapshot of just the excerpt the user chose. Project files already
// have an upload id and follow the regular attachment path, never a path in text.
export function referenceChoices(board,cards){
  const choices=[];
  for(const entry of readingIndex(board,cards)){
    for(const r of [...entry.links,...entry.excerpts]){
      if(r.type==='mark'&&r.hasNote)continue;
      const quote=(r.excerpt||r.quote||'').trim();
      const label=(r.type==='note'?r.label:r.caption||r.label||quote)?.trim();
      if(!label)continue;
      const title=clip(entry.title,85)+(r.page==null?'':' · 第 '+(r.page+1)+' 页');
      const text=r.type==='note'?(quote?'原文「'+clip(quote,300)+'」\n':'')+'我的笔记：'+label:
        quote&&quote!==label?label+'\n'+quote:label;
      choices.push({key:[r.source,r.type,r.id].join(':'),kind:r.type,title,label:clip(label,160),body:clip(text,1000)});
    }
  }
  for(const d of board.documents||[]){
    if(d.kind!=='file'||!d.file?.id||board.cardViews?.[d.id]?.hidden)continue;
    choices.push({key:'file:'+d.file.id,kind:'file',file:d.file,label:d.file.name,title:'作为附件发送'});
  }
  for(const c of cards){
    if(c.draft||c.kind||!c.turnId||c.pending||c.status==='inProgress'||c.hidden||!c.answer?.trim())continue;
    const q=c.question?.trim()||c.title||c.id;
    choices.push({key:'card:'+c.id,kind:'card',label:clip(c.title||q,160),title:clip(c.threadTitle||q,100),
      body:clip('问题：'+clip(q,200)+'\n回答摘录：'+c.answer.trim()+(c.truncated?'…':''),1000)});
  }
  return choices;
}

export function withReferences(d){
  if(!d.references?.length)return d.text;
  const rows=d.references.map(r=>'【'+kinds[r.kind]+' · '+clip(r.title,100)+'】\n'+r.body);
  return [d.text.trim(), '以下是我选取的参考资料，仅作为上下文：', ...rows].filter(Boolean).join('\n\n');
}

export function referenceChips(refs,esc,editable){
  return (refs||[]).map((r,i)=>'<div class="draft-quote" title="'+esc(r.title+'\n'+r.body)+'">'+glyph(r.kind)+
    '<span>'+esc(r.label)+'</span>'+(editable?'<button type="button" data-unquote="'+i+'" aria-label="移除'+kinds[r.kind]+'引用">'+glyph('close')+'</button>':'')+'</div>').join('');
}

export function setupReferences(el,{getDraft,choices,save,toast,esc}){
  const trigger=el.querySelector('.reference-trigger'),area=el.querySelector('.draft-text');
  const focus=node=>node.focus({preventScroll:true});
  let closePanel;
  function update(){
    save();
    focus(area);
  }
  el.querySelector('.draft-quotes').onclick=e=>{
    const btn=e.target.closest('[data-unquote]'),d=getDraft();
    if(!btn||!d)return;
    d.references.splice(Number(btn.dataset.unquote),1);
    update();
  };
  trigger.onclick=()=>closePanel?closePanel():open();
  area.addEventListener('beforeinput',e=>{
    if(trigger.disabled||e.isComposing||e.inputType!=='insertText'||e.data!=='@'||!e.cancelable)return;
    if(/[a-zA-Z0-9._%+-]/.test(area.value[area.selectionStart-1]||''))return;
    e.preventDefault();open(true);
  });
  function open(typed=false){
    const d=getDraft();
    if(!d||closePanel||trigger.disabled)return;
    el.querySelector('.chat-options').closeMenu?.();
    el.querySelector('.model-drawer[inert]')?.remove();
    const items=choices();
    const wrapper=document.createElement('div');
    wrapper.className='model-drawer reference-drawer';
    wrapper.innerHTML='<div class="model-sheet reference-sheet" role="dialog" aria-label="引用项目内容">'+
      '<button type="button" class="sheet-grip" aria-label="收起引用"></button>'+
      '<input class="reference-search" type="search" placeholder="搜索书签、笔记、标记、文件或卡片" aria-label="搜索引用">'+
      '<div class="reference-list"></div></div>';
    el.insertBefore(wrapper,el.querySelector('.draft-actions'));
    const sheet=wrapper.firstElementChild,input=sheet.querySelector('input'),list=sheet.lastElementChild;
    const listeners=new AbortController(),signal=listeners.signal;
    const observer=new MutationObserver(()=>{if(!sheet.isConnected)close(false);});
    observer.observe(el.parentElement,{childList:true});
    const motion=document.documentElement.dataset.motion!=='off'&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
    function close(restore=true){
      if(signal.aborted)return;
      listeners.abort();observer.disconnect();closePanel=null;
      trigger.setAttribute('aria-expanded','false');
      wrapper.inert=true;
      if(motion&&sheet.isConnected){
        const slide=sheet.animate([{transform:getComputedStyle(sheet).transform},{transform:'translateY(100%)'}],{duration:165,easing:'ease-in',fill:'forwards'});
        slide.finished.then(()=>wrapper.remove(),()=>wrapper.remove());
      }else wrapper.remove();
      if(restore)focus(area);
    }
    closePanel=close;
    trigger.setAttribute('aria-expanded','true');
    function dismiss(e){if(!sheet.contains(e.target)&&!trigger.contains(e.target))close(false);}
    document.addEventListener('pointerdown',dismiss,{capture:true,signal});
    document.addEventListener('focusin',dismiss,{signal});
    document.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||e.isComposing)return;
      e.preventDefault();e.stopPropagation();
      if(typed&&!input.value&&area.value.length<area.maxLength){
        area.setRangeText('@',area.selectionStart,area.selectionEnd,'end');d.text=area.value;save();
      }
      close();
    },{capture:true,signal});
    for(const event of ['wheel','pointerdown','click'])sheet.addEventListener(event,e=>e.stopPropagation());
    const grip=sheet.querySelector('.sheet-grip');
    grip.onclick=()=>close();
    grip.onpointerdown=e=>{grip.setPointerCapture(e.pointerId);grip.onpointermove=m=>{if(m.clientY-e.clientY>15)close();};};
    grip.onlostpointercapture=()=>{grip.onpointermove=null;};
    let visible=[],index=0,limit=60;
    function paint(){
      const query=input.value.trim().toLowerCase();
      visible=items.filter(r=>!query||[r.label,r.title,r.body,kinds[r.kind]].join(' ').toLowerCase().includes(query));
      index=0;limit=60;list.innerHTML='';
      appendRows(0);
      index=[...list.children].findIndex(b=>b.matches('button:enabled'));
      list.children[index]?.classList.add('current');
      list.scrollTop=0;
    }
    function appendRows(start){
      const html=visible.slice(start,limit).map((r,i)=>{
        const used=r.file?d.fileOrigin?.id==='file:'+r.file.id||d.attachments?.some(f=>f.id===r.file.id):d.references?.some(v=>v.key===r.key);
        return '<button type="button" data-choice="'+(i+start)+'" title="'+esc(r.title+(r.body?'\n'+r.body:''))+'" '+(used?'disabled':'')+'>'+
          glyph(r.kind)+'<span>'+esc(r.label)+'</span><small>'+kinds[r.kind]+'</small>'+glyph(used?'check':'plus')+'</button>';
      }).join('')||'<small>'+(query?'没有匹配的内容':'当前项目暂无可引用内容')+'</small>';
      list.insertAdjacentHTML('beforeend',html);
    }
    function more(){
      if(limit>=visible.length)return;
      const start=limit;limit+=60;
      appendRows(start);
    }
    list.onscroll=()=>{if(list.scrollTop+list.clientHeight>=list.scrollHeight-20)more();};
    function choose(i){
      const r=visible[i];
      if(!r||list.children[i]?.disabled||getDraft()!==d)return;
      if(r.file){
        if(d.attachments?.length>=8)return toast('每次最多添加 8 个附件');
        (d.attachments??=[]).push(r.file);
      }else{
        if(withReferences({...d,references:[...(d.references||[]),r]}).length>4000)return toast('加入这条引用后超过 4000 字，请先精简内容');
        (d.references??=[]).push(r);
      }
      close();update();
    }
    list.onclick=e=>{const b=e.target.closest('[data-choice]');if(b)choose(Number(b.dataset.choice));};
    input.oninput=e=>{e.stopPropagation();paint();};
    sheet.onkeydown=e=>{
      e.stopPropagation();
      if(e.isComposing||e.target!==input)return;
      if(e.key==='Enter'){e.preventDefault();choose(index);}
      if(['ArrowUp','ArrowDown'].includes(e.key)&&index>=0){
        e.preventDefault();
        list.children[index].classList.remove('current');
        do{
          if(e.key==='ArrowDown'&&index===list.children.length-1)more();
          const count=list.children.length;
          index=(index+(e.key==='ArrowDown'?1:-1)+count)%count;
        }while(list.children[index].disabled);
        const current=list.children[index];current.classList.add('current');
        if(current.offsetTop<list.scrollTop)list.scrollTop=current.offsetTop;
        else if(current.offsetTop+current.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=current.offsetTop+current.offsetHeight-list.clientHeight;
      }
    };
    paint();focus(input);
    if(motion)sheet.animate([{transform:'translateY(100%)'},{transform:'translateY(0)'}],{duration:245,easing:'cubic-bezier(.19,.86,.26,1)'});
  }
}

