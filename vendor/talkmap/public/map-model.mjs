import {readableQuestion} from './vendor/question-replies.mjs';
export const DEFAULTS=Object.freeze({wheelBehavior:'pan',zoomSpeed:'standard',sendShortcut:'enter',readingSize:'standard',htmlMode:'full',outlineStyle:'tree',theme:'host',canvasBackground:'plain',motion:'light',highlightBrightness:1.2,accentVersion:2,topGlow:'#ffe88a',freeGlow:'#4386ed',autoFitFrames:'on',autoFocusDetail:'off'});
// Older versions persisted the entire defaults object on any settings change.
// Upgrade each previous default once and keep independently chosen colours.
export function resolvePreferences(saved){
  const prefs={...DEFAULTS,...saved};
  if(!['tree','focus','sections'].includes(prefs.outlineStyle))prefs.outlineStyle=DEFAULTS.outlineStyle;
  if(!saved?.accentVersion){
    if(prefs.topGlow==='#e5af22')prefs.topGlow=DEFAULTS.topGlow;
    if(prefs.freeGlow==='#d02670')prefs.freeGlow=DEFAULTS.freeGlow;
  }
  return prefs;
}
export function highlightBrightness(value){const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.min(2,n)):1.2;}
export const DEFAULT_PHRASES=['展开说明','举个例子','通俗解释','对比解释'];
export const CARD_WIDTH=360,CARD_HEIGHT=320,STEP_X=420,STEP_Y=362;
export const fusionKey=s=>s.id+':turn:'+s.turnId;
export function chronological(items){return items.map((item,index)=>({item,index})).sort((a,b)=>{
  const time=t=>{const v=t.startedAt??t.createdAt;if(typeof v==='number')return v<1e12?v*1000:v;return Date.parse(v)||0;};
  return time(a.item)-time(b.item)||(a.item.threadId===b.item.threadId?(a.item.nativeOrder??a.item.ordinal??a.index)-(b.item.nativeOrder??b.item.ordinal??b.index):a.index-b.index);
}).map(v=>v.item);}
export function fusionEndpoints(members=[]){const ordered=chronological(members.map(m=>({...m.snapshot,...m,threadId:m.id})));return ordered.length?[fusionKey(ordered[0]),fusionKey(ordered.at(-1))]:[];}
export function fusionIsLocked(view,board){
  const members=view?.fusionMembers||[];if(new Set(members.map(s=>s.id)).size<2)return false;
  const keys=new Set(members.map(fusionKey));return !!view.fusionLocked||(board?.nodes||[]).some(n=>n.mergeSources?.length>1&&n.mergeSources.every(s=>keys.has(fusionKey(s))));
}
export function fusionSources(c){return c.fusionMembers||[{id:c.threadId,turnId:c.turnId,pageCursor:c.pageCursor}];}
export function fusionGraph(cards,edges,views={}){
  const owners=new Map();for(const c of cards){const members=views[c.id]?.fusionMembers;if(members?.length>1){c.fusionMembers=members;for(const s of members)owners.set(fusionKey(s),c.id);}}
  const visible=cards.filter(c=>!owners.has(c.id)||owners.get(c.id)===c.id),byId=new Map(cards.map(c=>[c.id,c]));
  for(const c of visible)if(c.fusionMembers){c.fusionCards=chronological(c.fusionMembers.map(s=>byId.get(fusionKey(s))).filter(Boolean).map(v=>({...v})));c.answer=c.fusionCards.map(v=>'问题：'+v.question+'\n'+v.answer).join('\n\n');}
  const seen=new Set();return {cards:visible,edges:edges.map(e=>({...e,from:owners.get(e.from)||e.from,to:owners.get(e.to)||e.to})).filter(e=>{const key=e.from+'|'+e.to+'|'+e.kind;if(e.from===e.to||seen.has(key))return false;seen.add(key);return true;}),owners};
}
export function fusionDropTarget(source,cards){
  const ready=c=>c&&!c.draft&&!c.kind&&c.turnId&&!c.pending&&!c.loading&&!c.unavailable&&['completed','failed','interrupted'].includes(c.status);
  if(!ready(source))return null;let best=null,score=.55;
  for(const c of cards){if(c.id===source.id||!ready(c))continue;const w=Math.max(0,Math.min(source.x+source.width,c.x+c.width)-Math.max(source.x,c.x)),h=Math.max(0,Math.min(source.y+source.height,c.y+c.height)-Math.max(source.y,c.y));const ratio=w*h/Math.min(source.width*source.height,c.width*c.height);if(ratio>score){score=ratio;best=c;}}
  return best;
}
export function draftKeyAction(e){if(e.isComposing||e.keyCode===229||e.key!=='Enter')return null;return e.altKey?'newline':e.shiftKey?'newline':'send';}
export function cardSize(c={}){if(c.kind==='shortcut')return {width:156,height:156};return {width:Math.max(280,Math.min(1100,Number(c.width)||CARD_WIDTH)),height:Math.max(240,Math.min(1400,Number(c.height)||CARD_HEIGHT))};}
export function cameraAfterChrome(camera,before,after){return {...camera,x:camera.x+before.left-after.left,y:camera.y+before.top-after.top};}
export function readerDeckLayout(count,preferred,available){
  const limit=Math.max(1,Number(available)||1),minimum=Math.min(280,limit*.7),width=Math.min(limit,Math.max(Number(preferred)||420,minimum+count*34)),rails=Math.min(count*34,Math.max(0,width-minimum));
  return {width,rails,step:count?rails/count:34};
}
export function nearbyChildPosition(parent,cards=[],kind='continue'){
  let x=parent.x+cardSize(parent).width+48,y=parent.y+(kind==='branch'?48:0);
  // A small fan keeps new siblings nearby. The user decides their final layout.
  for(let step=0;step<4&&cards.some(c=>c.id!==parent.id&&!c.draft&&Math.abs(c.x-x)<64&&Math.abs(c.y-y)<64);step++){x+=20;y+=36;}
  return {x,y};
}
export function mergeLivePages(pages,live,submissions={}){const result={...pages};for(const [id,s] of Object.entries(live)){
  if(s.execution!=='desktop'&&s.status!=='active')continue;
  if(!s.turnId&&s.pendingId&&Object.entries(submissions).some(([key,entry])=>entry.threadId===id&&s.pendingId==='pending:'+key&&entry.turnId&&pages[id]?.turns?.some(t=>t.id===entry.turnId)))continue;
  const turnId=s.turnId||s.pendingId;if(!turnId)continue;
  const turns=(pages[id]?.turns||[]).filter(t=>!t.pending||t.id===turnId),old=turns.find(t=>t.id===turnId);
  const turn={...old,id:turnId,pending:!s.turnId,question:old?.question||s.question||'新的追问',answerId:s.answerId||old?.answerId,answer:s.text||old?.answer||'',status:s.status==='active'?'inProgress':s.status==='failed'?'failed':'completed',error:s.error,hasUser:true};
  result[id]={...pages[id],turns:old?turns.map(t=>t.id===turnId?turn:t):[...turns,turn]};
}return result;}
// Display-only removal of Codex attachment/UI envelopes. The original prompt is never changed.
export function questionText(text=''){return readableQuestion(text).replace(/<in-app-browser-context\b[^>]*>[\s\S]*?<\/in-app-browser-context>/g,'').replace(/<environment_context>[\s\S]*?<\/environment_context>/g,'').replace(/(?:^|\n)# Files mentioned by the user:[\s\S]*?(?=\n## My request:|$)/g,'').replace(/^## My request:\s*/gm,'').trim();}
export function descendants(id,edges){const found=new Set(),pending=[id];while(pending.length){const current=pending.pop();for(const e of edges)if(e.from===current&&!found.has(e.to)&&e.to!==id){found.add(e.to);pending.push(e.to);}}return found;}
export function visibleGraph(cards,edges,{focus=null,collapsed={}}={}){
  const scope=focus?new Set([focus,...descendants(focus,edges)]):null;
  const hidden=new Set();for(const id of Object.keys(collapsed))if(collapsed[id])for(const child of descendants(id,edges.filter(e=>e.kind!=='link')))hidden.add(child);
  const visible=cards.filter(c=>c.draft||( !scope||scope.has(c.id))&&!hidden.has(c.id));const ids=new Set(visible.map(c=>c.id));
  return {cards:visible,edges:edges.filter(e=>ids.has(e.from)&&ids.has(e.to)),hidden:cards.length-visible.length};
}
export function projectCards(threads,pages,views={},{layout=true}={}){
  const cards=[],edges=[],byThread=new Map();
  for(const [lane,n] of threads.entries()){
    const threadPosition=views[n.id]||{},baseX=threadPosition.x??n.x,baseY=threadPosition.y??n.y;
    const page=pages[n.id];const inherited=new Set(n.inheritedTurnIds||[]);
    const turns=(page?.turns||[]).filter(t=>(t.hasUser||t.hasImage)&&!inherited.has(t.id)&&!(t.status==='failed'&&views[n.id+':turn:'+t.id]?.retried));
    const own=[];
    for(const [index,t] of turns.entries()){
      const id=`${n.id}:turn:${t.id}`,saved=views[id]||{};
      const card={...t,id,turnId:t.id,threadId:n.id,threadTitle:n.title,title:questionText(t.question).replace(/\*\*/g,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1').slice(0,140)||'图片提问',ordinal:index+1,partial:!!page.nextCursor,owned:n.owned,parentId:n.parentId,latest:index===turns.length-1,x:saved.x??baseX+(t.layoutIndex??index)*STEP_X,y:saved.y??baseY,note:saved.note||'',pageCursor:t.pageCursor??null};
      // Deterministic collision avoidance only for positions without manual overrides.
      Object.assign(card,cardSize(saved));
      if(saved.title?.trim())card.title=saved.title;card.favorite=!!saved.favorite;
      if(layout&&saved.x===undefined)while(cards.some(c=>card.x<c.x+c.width+18&&card.x+card.width+18>c.x&&card.y<c.y+c.height+18&&card.y+card.height+18>c.y))card.y+=Math.max(STEP_Y,card.height+42);
      if(!saved.hidden)cards.push(card);own.push(card);
      if(index)edges.push({id:`next:${own[index-1].id}:${id}`,from:own[index-1].id,to:id,kind:'next'});
    }
    if(!turns.length){const id=n.id,saved=views[id]||{};const loading=!page||page.pending&&!page.turns;const card={...n,...cardSize(saved),threadId:n.id,threadTitle:n.title,turnId:null,latest:true,loading,answer:page?.error||(loading?'正在读取问答…':'写下第一个问题，开始这条思路。'),x:saved.x??n.x,y:saved.y??n.y,...(page?.error?{unavailable:true}:{})};if(!saved.hidden)cards.push(card);own.push(card);}
    byThread.set(n.id,own);
    for(const c of own){const saved=views[c.id]||{};if(saved.title?.trim())c.title=saved.title;c.favorite=!!saved.favorite;}
  }
  // Keep original turn routes even when their native history page is not loaded.
  const routes=Object.values(views).flatMap(v=>[...(v.fusionMembers||[]),...(v.splitMembers||[])]),known=new Set(cards.map(c=>c.id)),edgeKeys=new Set(edges.map(e=>e.from+'|'+e.to+'|'+e.kind));
  for(const member of routes.flatMap(m=>[m,...(m.parentRoute?[{route:m.parentRoute}]:[])])){const route=member.route||[member];for(const r of route){const n=threads.find(n=>n.id===r.id),saved=views[fusionKey(r)]||{};if(!n||!r.snapshot||known.has(fusionKey(r)))continue;const card={...r.snapshot,...cardSize(saved),id:fusionKey(r),turnId:r.turnId,threadId:r.id,threadTitle:n.title,title:saved.title||r.snapshot.question?.slice(0,140)||n.title,favorite:!!saved.favorite,pageCursor:r.pageCursor,x:saved.x??n.x+(byThread.get(n.id)?.length||0)*STEP_X,y:saved.y??n.y,restored:true};if(!saved.hidden){cards.push(card);known.add(card.id);}byThread.get(n.id)?.push(card);}for(let i=1;i<route.length;i++){const from=fusionKey(route[i-1]),to=fusionKey(route[i]),key=from+'|'+to+'|next';if(route[i-1].id===route[i].id&&!edgeKeys.has(key)){edges.push({id:'next:'+from+':'+to,from,to,kind:'next'});edgeKeys.add(key);}}}
  for(const [id,own] of byThread){if(own.some(c=>c.restored)){for(let i=cards.length-1;i>=0;i--)if(cards[i].threadId===id&&!cards[i].turnId)cards.splice(i,1);}byThread.set(id,chronological(own.filter(c=>c.turnId||!own.some(v=>v.restored))));}
  for(const n of threads){
    if(n.mergeSources?.length>1){
      const own=byThread.get(n.id)||[],first=own.find(c=>c.threadStart)||own[0];
      const anchor=n.mergeTurnId,exact=anchor&&own.find(c=>c.turnId===anchor);
      // A partial history must never redirect a merge onto a later follow-up.
      const child=exact||(!anchor||!first?.turnId||first.pending||views[n.id+':turn:'+anchor]?.retried?first:null);
      if(!child||(!anchor&&child.partial&&!child.threadStart&&!child.pending))continue;
      for(const source of n.mergeSources){
        const parent=byThread.get(source.id)?.find(c=>c.turnId===source.turnId);
        if(parent&&parent.id!==child.id)edges.push({id:'merge:'+n.id+':'+parent.id,from:parent.id,to:child.id,kind:'fork',merge:true});
      }
      continue;
    }
    if(!n.parentId)continue;const parent=byThread.get(n.parentId)||[],child=byThread.get(n.id)?.find(c=>c.threadStart)||byThread.get(n.id)?.[0];const source=parent.find(c=>c.turnId===n.branchAnchor?.turnId)||parent.at(-1);if(source&&child)edges.push({id:`fork:${n.id}`,from:source.id,to:child.id,kind:'fork'});
  }
  return {cards,edges,byThread};
}
export function zoomAt(camera,value,x,y){const zoom=Math.min(4,Math.max(Math.min(.2,camera.zoom),value));return {x:x-(x-camera.x)*zoom/camera.zoom,y:y-(y-camera.y)*zoom/camera.zoom,zoom};}
