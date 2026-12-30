// The project owns the reading data. Page and fusion-member anchors stay on
// their original source so that splitting a card cannot invalidate a jump.
const pageKey=/^(.*):turn:page:(\d+)$/;
export function sourceKey(el,cardId){
  const page=el.closest('[data-document-page]');
  return page?cardId+':turn:page:'+page.dataset.documentPage:el.closest('[data-source-card]')?.dataset.sourceCard||cardId;
}
export function ownerIndex(views){
  const owners=new Map();
  for(const [id,v] of Object.entries(views)){
    for(const member of v.fusionMembers||[])owners.set(member.id+':turn:'+member.turnId,id);
  }
  return id=>owners.get(id)||pageKey.exec(id)?.[1]||id;
}
const validText=(s,max)=>typeof s==='string'&&s.length<=max;
const index=n=>Number.isInteger(n)&&n>=0&&n<=1e7;
export function applyReadingChange(board,key,change,bookmark,now=Date.now()){
  const views=board.cardViews??={},prior=views[key]||{};
  let collect=false;
  if(bookmark!==undefined){
    if(!bookmark||!validText(bookmark.id,36)||!/^[a-f0-9-]{36}$/i.test(bookmark.id))throw Error('书签编号无效');
    const {id,label,block,offset,ratio,quote,excerpt}=bookmark;
    if(bookmark.edit===true){
      if(!validText(label,120)||!label.trim()||!validText(bookmark.note,6000))throw Error('书签内容无效');
      if(!prior.bookmarks?.some(b=>b.id===id))throw Error('该书签已不存在');
      change.bookmarks=prior.bookmarks.map(b=>b.id===id?{...b,label:label.trim(),renamed:b.renamed||label.trim()!==b.label,note:bookmark.note.trim()}:b);
      collect=!!bookmark.note.trim();
    }else if(bookmark.rename===true){
      if(!validText(label,120)||!label.trim())throw Error('书签名称无效');
      if(!prior.bookmarks?.some(b=>b.id===id))throw Error('该书签已不存在');
      change.bookmarks=prior.bookmarks.map(b=>b.id===id?{...b,label:label.trim()}:b);
    }else{
      const next=(prior.bookmarks||[]).filter(b=>b.id!==id);
      if(bookmark.remove!==true){
        if(!validText(label,120)||!label.trim()||!validText(quote,96)||excerpt!=null&&!validText(excerpt,240)||!index(block)||!index(offset)||
          !Number.isFinite(ratio)||ratio<0||ratio>1)throw Error('书签位置无效');
        if(next.length>=100)throw Error('每张卡片或每页最多保存 100 个书签');
        const media=bookmark.media;
        if(media&&(!['img','table'].includes(media.tag)||!index(media.index)))throw Error('书签对象无效');
        next.push({...(media?{media:{tag:media.tag,index:media.index}}:{}),id,label,block,offset,ratio,quote,...(excerpt?{excerpt}:{}),createdAt:now});
        collect=true;
      }
      change.bookmarks=next;
    }
  }
  if(change.annotations){
    const old=new Map((prior.annotations||[]).map(a=>[a.id,a]));
    collect ||= change.annotations.some(a=>a.note.trim()&&a.note!==old.get(a.id)?.note);
  }
  if(change.favorite===true)change.savedAt=now;
  views[key]={...prior,...change};
  if(collect){
    const owner=ownerIndex(views)(key);
    views[owner]={...views[owner],favorite:true,savedAt:now};
  }
}

// Index all recorded turns, including older pages outside the current canvas projection.
export function readingIndex(board,cards){
  const views=board.cardViews||{},owner=ownerIndex(views),entries=new Map();
  const titles=new Map([...(board.nodes||[]),...(board.documents||[]),...cards].map(c=>[c.id,c.title]));
  const group=id=>{
    if(!entries.has(id)){
      const v=views[id]||{},thread=id.split(':turn:')[0];
      entries.set(id,{id,title:v.title||titles.get(id)||titles.get(thread)||'未命名卡片',
        favorite:!!v.favorite,time:v.savedAt||0,links:[],excerpts:[],hidden:!!v.hidden||!titles.has(thread)});
    }
    return entries.get(id);
  };
  for(const [key,v] of Object.entries(views)){
    if(!v.favorite&&!v.bookmarks?.length&&!v.annotations?.some(a=>a.kind!=='plain'||a.note?.trim()))continue;
    const entry=group(owner(key)),page=pageKey.exec(key);
    if(v.favorite&&views[entry.id]?.favorite!==false)entry.favorite=true;
    const base={source:key,page:page?Number(page[2]):null};
    for(const b of v.bookmarks||[]){
      entry.links.push({...base,...b,type:'bookmark'});
      if(b.note)entry.links.push({...base,...b,type:'note',bookmarkNote:true,label:b.note});
    }
    for(const a of v.annotations||[]){
      const hasNote=!!a.note?.trim();
      if(hasNote)entry.links.push({...base,id:a.id,label:a.note,quote:a.quote,start:a.start,type:'note'});
      if(a.kind!=='plain'||hasNote)entry.excerpts.push({...base,id:a.id,quote:a.quote,type:'mark',kind:a.kind,caption:a.caption,start:a.start,hasNote});
    }
  }
  return [...entries.values()].filter(e=>!e.hidden).sort((a,b)=>b.time-a.time||b.links.length-a.links.length);
}

export function visibleNotes(notes,top,bottom,gap=9){
  // Keep notes close to the original line without covering the index or each other.
  const placed=[];
  for(const note of notes.filter(n=>n.y>=0&&n.y<=bottom).sort((a,b)=>a.y-b.y)){
    const start=placed.length?placed.at(-1).end+gap:top;
    const y=Math.max(start,note.y-note.height/2);
    placed.push({...note,start:y,end:y+note.height});
  }
  let limit=bottom;
  for(let i=placed.length-1;i>=0;i--){
    const item=placed[i];
    item.end=Math.min(item.end,limit);
    item.start=item.end-item.height;
    limit=item.start-gap;
  }
  let limitTop=top;
  for(const item of placed){
    item.start=Math.max(item.start,limitTop);
    item.end=item.start+item.height;
    limitTop=item.end+gap;
  }
  return placed;
}

export function notePrompt(card,views,limit=3000){
  const sources=card.fusionMembers?.map(m=>m.id+':turn:'+m.turnId)||[card.id];
  const rows=[];
  for(const key of sources){
    const view=views?.[key];
    for(const a of [...(view?.annotations||[]),...(view?.bookmarks||[])]){
      if(!a.note?.trim())continue;
      const quote=(a.excerpt||a.quote||a.label||'').trim();
      rows.push('原文「'+(quote.length>240?quote.slice(0,239)+'…':quote)+'」\n我的笔记：'+a.note.trim());
    }
  }
  const body=rows.join('\n\n');
  return {text:body?body.slice(0,limit)+(body.length>limit?'…':'')+'\n\n':'',truncated:body.length>limit};
}

export function clearNoteChange(view,link){
  if(link.type==='bookmark'||link.bookmarkNote){
    const item=view.bookmarks?.find(v=>v.id===link.id);
    if(item?.note)return {bookmark:{id:item.id,edit:true,label:item.label,note:''}};
  }else if(view.annotations?.some(v=>v.id===link.id&&v.note)){
    return {annotations:view.annotations.map(v=>v.id===link.id?{...v,note:''}:v)};
  }
}
