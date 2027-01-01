import {setupCompare,floatIcon} from './compare.mjs';
import {readingWriter} from './vendor/reading-writes.mjs';
import {archivePreview} from './vendor/archive-motion.mjs';
import {desktopVersion} from './desktop-window.mjs';
import {setupWelcome} from './vendor/welcome.mjs';
import {cardOutline,markedOutline} from './vendor/card-outline.mjs';
import {setupFind} from './vendor/find.mjs';
import {referenceChoices,withReferences,referenceChips,setupReferences} from './vendor/draft-references.mjs';
import {notePrompt} from './vendor/reading-model.mjs';
import {setupReadingDesk} from './vendor/reading-desk.mjs';
import {setupStorage} from './storage-ui.mjs';
import {setupFloatingReader,returnedReaderStack} from './floating-reader.mjs';
import {showWebsitePreview} from './website-preview.mjs';
import {answerFileMarkup} from './vendor/answer-files.mjs';
import {localReference,webReference,referenceLabel} from './reference-links.mjs';
import {ordinaryChoices,ownedRequest} from './vendor/ordinary-questions.mjs';
import {detailTimeline,nativeWaitingFor,historySequence} from './detail-supplements.mjs';
import {FRAME_COLORS,frameHex,completeLayoutCards,setupFrames,cardInFrame,frameViewCamera,expandCardFrames,layoutWithAutoFit,planFrameLayout,pushFrameOutsiders,cardFrameStyle,frameAt,entryPath,bindFrameMembership} from './vendor/map-frames.mjs';
import {setupDocuments} from './documents-ui.mjs';
import {setupImageWindows} from './image-windows.mjs';
import {answerSignature,alreadyRead,resourceCards,projectResourceEdges,documentKind,fileCardMarkup} from './resources-model.mjs';
import {setupVisualPreviews} from './visual-previews.mjs';
import {setupReaderMotion,motionMode} from './reader-motion.mjs';
import {setupAnnotations} from './annotations.mjs';
import {setupUsageUI,renderChatOptions} from './execution-ui.mjs';
import {setupDetailRich} from './detail-rich.mjs';
import {setupTextBlocks} from './vendor/text-blocks.mjs';
import {thinkingMarkup} from './loading.mjs';
import {renderMarkdown as rich,renderCardPreview,attachmentHTML,safeImage} from './renderer.mjs';
import {DEFAULTS,resolvePreferences,highlightBrightness,DEFAULT_PHRASES,fusionGraph,fusionEndpoints,fusionIsLocked,fusionSources,fusionKey,chronological,fusionDropTarget,readerDeckLayout,cameraAfterChrome,nearbyChildPosition,descendants,visibleGraph,projectCards,zoomAt,questionText,cardSize,mergeLivePages,draftKeyAction,CARD_WIDTH,CARD_HEIGHT,STEP_X,STEP_Y} from './map-model.mjs';
import {setupAttachments,attachmentMarkup} from './attachments.mjs';
import {setupResizing} from './resizing.mjs';
import {draftId,submissionKind,questionPending,anchors,readDrafts,nextDraftPosition,draftDropTarget,combineDrafts,recoverAnswers} from './vendor/draft-workspace.mjs';
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(paths)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const icons={detail:icon('<path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7"/>'),native:icon('<path d="M14 3h7v7m0-7L11 13M10 5H4v15h15v-6"/>'),archive:icon('<path d="M4 4h16v5H4zM6 9v11h12V9M10 13h4"/>'),fork:icon('<circle cx="7" cy="5" r="2"/><circle cx="17" cy="7" r="2"/><circle cx="17" cy="19" r="2"/><path d="M7 7v3c0 5 4 9 8 9M7 8c3 0 6-1 8-1"/>'),send:icon('<path d="M12 20V4m-6 6 6-6 6 6"/>')};
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem('codex-talk-map:'+key))??fallback;}catch{return fallback;}};
const write=(key,value)=>{try{localStorage.setItem('codex-talk-map:'+key,JSON.stringify(value));}catch{toast('本机存储空间不足，草稿或偏好未保存');}};
const token=location.hash.slice(1)||sessionStorage.getItem('talk-map-token');
if(token){sessionStorage.setItem('talk-map-token',token);history.replaceState(null,'',location.pathname+location.search);}
let activeProject=new URLSearchParams(location.search).get('project')||localStorage.getItem('talk-map-project'),projects=[];
let board={nodes:[],edges:[],camera:{x:90,y:100,zoom:1}},camera={...board.camera},live={},approvals=[];
let desktopAvailable=false,archiveContext=null,browserSession=false;
let resizing=false,uploading=0,composerFiles=[],readerRestore=null,readerStack=[],annotationsUI=null,readerMotion=null,visualPreviews=null;
let pages={},allCards=[],allEdges=[],graph={cards:[],edges:[]},selected=null,selectedCard=null,focusThread=null;
let frameUI=null;
let fusionOwners=new Map(),frameDragPositions=new Map(),layoutSaving=false;
let historyTurns=null,historyCursor=null,detailMode='turn',detailRequest=0,historySignature='',lastActive=false;
let gesture=null,spaceDown=false,panTool=false,ignoreClick=false,refreshTask=null,cameraTimer,toastTimer,pollTimer,failures=0;
let drafts=new Map(),libraryData=[],libraryCursor=null,loadedProject=null,sending=false,overviewQueue=Promise.resolve();
const overviewQueued=new Set();
const stamp=id=>thread(id)?.resourceRevision||'';
let preferences=resolvePreferences(read('preferences',{})),phrases=read('phrases',DEFAULT_PHRASES);
if(!Array.isArray(phrases))phrases=[...DEFAULT_PHRASES];
async function api(action,params={},scope=activeProject){const r=await fetch('/api/'+action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify({...(scope?{projectId:scope}:{}),...params})});const data=await r.json();if(!r.ok){const error=new Error(data.error||'请求未完成');error.status=r.status;throw error;}return data;}
function toast(text,undo,label='撤销'){$('toast').replaceChildren(document.createTextNode(text));if(undo){const b=document.createElement('button');b.textContent=label;b.onclick=guarded(async()=>{await undo();if(b.isConnected)$('toast').hidden=true;});$('toast').append(b);}$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,undo?12000:4500);}
function guarded(fn){return async(...args)=>{try{return await fn(...args);}catch(e){toast(e.message);}};}
const imageResources=[];let documentUI,imageWindows,floatingReader,storageUI,readingDesk;
const thread=id=>board.nodes.find(n=>n.id===id)||board.documents?.find(n=>n.id===id)||imageResources.find(n=>n.id===id&&n.projectId===activeProject);
const card=id=>allCards.find(c=>c.id===id)||resourceCards((board.documents||[]).filter(d=>d.id===id).map(d=>({...d,canvas:true})),{...board.cardViews,[id]:{...board.cardViews?.[id],hidden:false}})[0]||imageResources.find(c=>c.id===id&&c.projectId===activeProject);
const layoutCards=()=>completeLayoutCards(board,allCards.filter(c=>!c.draft&&(!fusionOwners.has(c.id)||fusionOwners.get(c.id)===c.id)))
  .filter(c=>!isLifted(c.id));
let registering=false;
function rememberLayout(){
  if(registering||!board.frames?.some(f=>!f.hidden))return;
  const project=activeProject,missing=allCards.filter(c=>!c.draft&&!c.loading&&!c.pending&&!c.unavailable&&(c.kind||c.turnId)&&
    !Object.hasOwn(board.cardViews?.[c.id]||{},'frameId')).slice(0,3000);
  if(!missing.length)return;
  registering=true;
  api('registerCards',{cards:missing.map(({id,x,y})=>({id,x,y}))},project)
    .then(()=>{
      if(activeProject!==project)return;
      board.cardViews??={};
      for(const c of missing){
        const v=board.cardViews[c.id]??={};
        if(!Object.hasOwn(v,'frameId')){v.frameId=c.framePath.at(-1)??null;v.x??=c.x;v.y??=c.y;}
      }
    }).catch(e=>toast('保存卡片归属失败 · '+e.message)).finally(()=>{registering=false;});
}
const pendingReads=new Map();
const readKey=c=>activeProject+'|'+c.id;
function readValue(c){return pendingReads.get(readKey(c))||board.cardViews?.[c.id]?.readSignature;}
let lastBadge=-1;
function updateBadge(){
  const count=unreadCards().length;
  if(count===lastBadge)return;
  lastBadge=count;
  for(const el of document.querySelectorAll('#sidebar-toggle,#chrome-sidebar,#rail-expand')){
    el.classList.toggle('has-new-answer',count>0);
    el.title=count?count+' 张卡片有未读回答':'';
  }
  window.talkmapDesktop?.setUnread?.(count).catch(()=>{lastBadge=-1;});
}
const answerHashes=new WeakMap();
function signatureFor(c){
  if(!answerHashes.has(c))answerHashes.set(c,answerSignature(c));
  return answerHashes.get(c);
}
function cardUnread(c){
  return (c.fusionCards||[c]).some(item=>{
    const value=signatureFor(item);
    return !!value&&!alreadyRead(item,readValue(item));
  });
}
function unreadCards(){
  return allCards.filter(c=>!c.kind&&!c.draft&&(!fusionOwners.has(c.id)||fusionOwners.get(c.id)===c.id)&&cardUnread(c));
}
function unreadPages(){
  let more=false,loading=false;
  for(const {id} of board.nodes){
    const page=pages[id];
    if(!page||!page.pending&&page.stamp!==stamp(id)){
      queueOverview(id,!!page);loading=true;
    }
    loading ||= !!page?.pending;
    more ||= !!page?.nextCursor;
  }
  return {loading,more};
}
async function earlierUnread(){
  const project=activeProject;
  for(const {id} of board.nodes){
    if(activeProject!==project)break;
    if(pages[id]?.nextCursor)await loadOverview(id,{older:true,scope:project});
  }
}
const outgoing=new Map();
let handledFailures=new Set();
const inFlight=d=>!!d&&outgoing.has(d.requestId);
// Draft links and manual lifting are independent. A refresh may rebuild all
// links, but must not start or end the user's cross-frame drag mode.
const liftedCards=new Set(),draftSources=new Set(),liftHeight=10;
$('cards').style.setProperty('--source-lift',liftHeight+'px');
const isLifted=id=>liftedCards.has(id);
const liftIcon=up=>icon('<path d="M3 15l9 4 9-4M3 19l9 4 9-4'+
  (up?'M12 13V2m-4 4 4-4 4 4':'M12 2v11m-4-4 4 4 4-4')+'"/>');

function renderLift(el,c){
  const raised=isLifted(c.id);
  const host=el.querySelector('.glass-wait .wait-label')||el.querySelector('.card-foot');
  let button=el.querySelector('.lift-control');
  if(!button){
    button=document.createElement('button');
    button.type='button';button.className='lift-control';button.dataset.action='lift';
  }
  if(button.parentElement!==host){
    if(host.classList.contains('card-foot'))host.prepend(button);
    else host.append(button);
  }
  if(button.getAttribute('aria-pressed')!==String(raised)){
    button.setAttribute('aria-pressed',String(raised));
    button.title=raised?'放下卡片 · 按卡片中心重新确定所属框':'浮起卡片 · 可自由跨框拖动';
    button.setAttribute('aria-label',button.title);
    button.innerHTML=liftIcon(!raised)+(raised?'放下':'浮起');
  }
}
async function toggleLift(id){
  const c=card(id);
  if(!c||c.draft||layoutSaving||gesture||frameUI?.busy())return;
  if(!isLifted(id)){
    liftedCards.add(id);
    rebuild();
    return;
  }
  // Moving a frame while the card is raised can change the owner without
  // moving the card. Avoid a redundant layout write and undo step otherwise.
  const scope=activeProject;
  if(frameAt(c,board.frames)!==(c.framePath?.at(-1)??null)){
    layoutSaving=true;
    try{
      await api('layoutEdit',{geometry:[{id,x:c.x,y:c.y}],positions:[
        {id:c.threadId,turnId:c.turnId,x:c.x,y:c.y,reassign:true}
      ]},scope);
      await refreshTask;await refresh();
    }finally{layoutSaving=false;}
  }
  if(activeProject===scope)liftedCards.delete(id);
  rebuild();
}
function fusionTarget(c){
  if(draftSources.has(c.id)||isLifted(c.id))return null;
  return fusionDropTarget(c,graph.cards.filter(t=>!isLifted(t.id)&&!draftSources.has(t.id)));
}
const draftElement=id=>[...$('cards').children].find(el=>el.dataset.id===id);
function persistDraft(){if(activeProject&&loadedProject===activeProject)write('draft:'+activeProject,[...drafts.values()]);}
function rememberFailure(key){
  handledFailures.add(key);
  write('handled-failures:'+activeProject,[...handledFailures].slice(-1000));
}
function removeDraft(id,scope){
  if(scope===activeProject&&loadedProject===scope){
    drafts.delete(id);persistDraft();
  }else{
    const saved=readDrafts(read('draft:'+scope,null));
    saved.delete(id);write('draft:'+scope,[...saved.values()]);
  }
}
const recoveryKey=project=>'awaiting-answers:'+project;
function awaitAnswer(project,snapshot,result){
  const waiting=read(recoveryKey(project),{});
  waiting[snapshot.requestId]={...snapshot,acceptedThread:result.id,supplement:!!result.supplement};
  write(recoveryKey(project),waiting);
}
let activeWaiting={};
function recoverFailedDrafts(){
  activeWaiting={};
  if(!activeProject||loadedProject!==activeProject)return;
  const key=recoveryKey(activeProject),waiting=read(key,{});
  activeWaiting=waiting;
  const {restored,finished}=recoverAnswers({drafts,waiting,handled:handledFailures,board,cards:allCards,live,
    locked:requestId=>outgoing.has(requestId)||sending&&requestId===composerRequest?.requestId});
  if(restored.length){
    for(const d of restored)if(d.frameId===undefined)d.frameId=frameAt(d,board.frames);
    persistDraft();
    const retry=restored.find(d=>d.retryOf===selectedCard);
    if(retry)requestAnimationFrame(()=>{if(drafts.get(draftId(retry))===retry&&selectedCard===retry.retryOf)closeDetail(retry.retryOf);});
    toast(restored.length===1?'回答失败，已在原位恢复提问':'已在原位恢复 '+restored.length+' 张失败的提问');
  }
  if(finished.length){
    for(const id of finished)delete waiting[id];
    write(key,waiting);
  }
}
function visibleCanvas(){
  const vp=$('viewport').getBoundingClientRect(),deck=$('detail-deck').getBoundingClientRect();
  const right=deck.width?Math.min(vp.right,deck.left):vp.right;
  const floating=document.querySelector('#floating-reader:not([hidden]):not(.left-collapsed)')?.getBoundingClientRect();
  let start=vp.left,end=right;
  if(floating&&floating.left<end&&floating.right>start){
    const before=floating.left-start,after=end-floating.right;
    if(Math.max(before,after)>120){
      if(before>after)end=floating.left;else start=floating.right;
    }
  }
  const width=Math.max(100,end-start);
  return {vp,start,end,width};
}
// Creating an editor must never change the user's pan or zoom.
function revealDraft(d,offerLocate=false){
  if(!d)return;
  const id=draftId(d),node=draftElement(id),el=node?.querySelector('.draft-text');
  if(!el||drafts.get(id)!==d)return;
  const {vp,start,end}=visibleCanvas(),box=node.getBoundingClientRect();
  const focus=()=>{
    el.focus({preventScroll:true});
    el.setSelectionRange(el.value.length,el.value.length);
  };
  if(offerLocate&&(box.left<start||box.right>end||box.top<vp.top||box.bottom>vp.bottom)){
    toast('提问卡片超出当前视野',()=>{
      if(drafts.get(id)!==d||!el.isConnected)return;
      const {vp,start,width}=visibleCanvas();
      camera.x=start-vp.left+width/2-(d.x+d.width/2)*camera.zoom;
      camera.y=vp.height/2-(d.y+d.height/2)*camera.zoom;
      applyCamera();saveCamera();focus();
    },'定位');
  }
  const input=el.getBoundingClientRect();
  if(input.left>=start&&input.left<end&&input.top>=vp.top&&input.top<vp.bottom)focus();
}
function point(e){const r=$('viewport').getBoundingClientRect();return {x:(e.clientX-r.left-camera.x)/camera.zoom,y:(e.clientY-r.top-camera.y)/camera.zoom};}
function applyCamera(){
  const world=$('world');
  world.style.setProperty('--glow-scale',Math.max(1,1/camera.zoom));
  world.style.setProperty('--frame-title-size',Math.max(17,12/camera.zoom)+'px');world.style.setProperty('--frame-caption-height',Math.max(28,24/camera.zoom)+'px');world.style.transform=`translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})`;$('zoom-value').textContent=Math.round(camera.zoom*100)+'%';if(preferences.canvasBackground==='grid'){$('viewport').style.backgroundPosition=`${camera.x}px ${camera.y}px`;$('viewport').style.backgroundSize=`${96*camera.zoom}px ${96*camera.zoom}px`;}scheduleRegion(true);}
function saveCamera(){clearTimeout(cameraTimer);const scope=activeProject,value={...camera};cameraTimer=setTimeout(()=>api('camera',value,scope).catch(e=>toast(e.message)),350);}
function zoom(value,x=$('viewport').clientWidth/2,y=$('viewport').clientHeight/2){camera=zoomAt(camera,value,x,y);applyCamera();saveCamera();}
function locate(id){const c=card(id)||allCards.findLast(c=>c.threadId===id);if(!c)return;camera.x=$('viewport').clientWidth/2-(c.x+cardSize(c).width/2)*camera.zoom;camera.y=$('viewport').clientHeight/2-(c.y+cardSize(c).height/2)*camera.zoom;applyCamera();saveCamera();}
function locateUnread(id){
  const target=card(id);if(!target)return;
  if(!graph.cards.some(c=>c.id===id)){focusThread=null;frameUI?.clear();rebuild();}
  const center=()=>{
    const c=card(id);if(!c)return;
    const {vp,start,width}=visibleCanvas();
    camera.zoom=Math.max(.05,Math.min(Math.max(camera.zoom,.7),(width-28)/c.width,(vp.height-60)/c.height));
    camera.x=start-vp.left+width/2-(c.x+c.width/2)*camera.zoom;
    camera.y=vp.height/2-(c.y+c.height/2)*camera.zoom;
    applyCamera();saveCamera();
  };
  requestAnimationFrame(center);
}
function focusCardContext(c){if(preferences.autoFocusDetail!=='on'||!c||c.kind)return;const ids=new Set([c.id]);for(const e of allEdges)if(e.from===c.id||e.to===c.id){ids.add(e.from);ids.add(e.to);}const items=graph.cards.filter(v=>ids.has(v.id)),vp=$('viewport').getBoundingClientRect(),deck=$('detail-deck').getBoundingClientRect(),width=Math.max(180,Math.min(vp.width,deck.left-vp.left));const next=frameViewCamera(items,width,vp.height);if(!next)return;camera={...next,zoom:Math.min(1.1,next.zoom)};const bounds={left:Math.min(...items.map(v=>v.x)),right:Math.max(...items.map(v=>v.x+v.width)),top:Math.min(...items.map(v=>v.y)),bottom:Math.max(...items.map(v=>v.y+v.height))};camera.x=width/2-(bounds.left+bounds.right)/2*camera.zoom;camera.y=vp.height/2-(bounds.top+bounds.bottom)/2*camera.zoom;applyCamera();saveCamera();}
function renderTimeline(){const layer=$('timeline-ruler');layer.hidden=board.layoutMode!=='timeline';if(layer.hidden){layer.innerHTML='';return;}let last=-100;layer.innerHTML=[...graph.cards].filter(c=>c.startedAt).sort((a,b)=>a.x-b.x).map(c=>{const x=c.x*camera.zoom+camera.x;if(x<last+100||x<0||x>$('viewport').clientWidth)return '';last=x;const d=new Date(typeof c.startedAt==='number'&&c.startedAt<1e12?c.startedAt*1000:c.startedAt);return '<span style="left:'+x+'px">'+esc(d.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))+'</span>';}).join('');layer.title='时间刻度按卡片位置标注，长时间间隔已压缩';}
function fit(items=graph.cards){const next=frameViewCamera(items.filter(Boolean),$('viewport').clientWidth,$('viewport').clientHeight);if(!next)return;camera=next;applyCamera();saveCamera();}
function renderProjects(){const select=$('project-select'),signature=JSON.stringify(projects.map(p=>[p.id,p.name]));if(select.dataset.signature!==signature){select.innerHTML=projects.length?projects.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join(''):'<option value="">暂无本机项目</option>';select.dataset.signature=signature;}select.value=activeProject||'';select.disabled=!projects.length;const p=projects.find(p=>p.id===activeProject);$('project-heading').textContent=p?.name||'会话地图';$('board-heading').textContent=(p?.name||'项目')+' · 我的对话地图';$('project-path').textContent=p?.cwd||'';$('project-path').title=p?.cwd||'';const mode=$('layout-mode'),savedMode=board.layoutMode||'free';if(mode.dataset.project!==activeProject||mode.dataset.saved!==savedMode){mode.value=savedMode;mode.dataset.project=activeProject;mode.dataset.saved=savedMode;}}
function renderSidebar(){const query=$('search').value.toLowerCase();const html=board.nodes.filter(n=>(n.title+' '+n.note).toLowerCase().includes(query)).map(n=>`<div class="list-row ${focusThread===n.id?'selected':''}"><button class="thread-select" data-thread="${esc(n.id)}" title="${esc(n.title)}"><span class="tiny-dot ${n.parentId?'thread-branch':''}" aria-hidden="true"></span><span>${esc(n.title)}</span></button><button class="locate-thread icon-btn" data-locate="${esc(n.id)}" aria-label="定位 ${esc(n.title)}" title="定位">⌖</button></div>`).join('');if($('node-list').dataset.html!==html){$('node-list').innerHTML=html;$('node-list').dataset.html=html;}$('count').textContent=board.nodes.length;$('show-all').classList.toggle('active',!focusThread);readingDesk?.sync();updateBadge();}
// Keep the editor contents and request id recoverable until the desktop acknowledges this request.
function projectDraft(draft){
  if(inFlight(draft)){
    const key=draft.requestId,entry=board.submissions?.[key];
    if(entry?.threadId){
      const id=entry.threadId,turn=entry.turnId||'pending:'+key;
      if(entry.supplement&&entry.phase==='sent'||allCards.some(c=>c.threadId===id&&c.turnId===turn))return;
      if(draft.kind!=='continue'||draft.fileOrigin)allCards=allCards.filter(c=>c.id!==id||c.turnId);
    }
  }
  const title=draft.failure?(draft.retryOf?'回答失败 · 可重新提问':'发送未完成 · 可重新提问'):draft.kind==='merge'?'合路提问 · '+draft.mergeSources.length+' 条主路':
    draft.fileOrigin?'针对文件提问':draft.kind==='branch'?'新的分支':draft.kind==='continue'?'新的追问':'新的探索';
  allCards.push({...draft,...cardSize(inFlight(draft)?{}:draft),id:draftId(draft),draft:true,title});
}
function setCardColors(el,c){
  // The designated parent wins while an editor is extending a frame.
  const frame=c.draft&&c.frameId&&(board.frames||[]).find(f=>f.id===c.frameId&&!f.hidden);
  const region=cardFrameStyle(c,board.frames);
  el.style.setProperty('--reader-glow',frameHex(frame?.color)||region.color);
  el.style.setProperty('--question-surface',region.frameName?region.surface:'color-mix(in srgb,var(--reader-glow) 9%,var(--surface))');
}
const isThinking=c=>questionPending(c,live[c?.threadId],approvals);
function sourceTags(d){
  if(!d||d.retryOf)return '';
  const sources=d.fusionOrigin?card(d.sourceId)?.fusionCards:null;
  const ids=sources?.map(v=>v.id)||anchors(d);
  const count=Math.max(ids.length,d.sourceTitles?.length||0);
  const tags=[];
  for(let i=0;i<Math.min(count,2);i++){
    const source=sources?.[i]||card(ids[i]);
    const title=(source?.title||d.sourceTitles?.[i]||'原问答')+(d.fileOrigin?.label?' · '+d.fileOrigin.label:'');
    const color=source?cardFrameStyle(source,board.frames).color:'var(--reader-glow)';
    tags.push('<span style="--origin-color:'+esc(color)+'" title="'+esc(title)+'">'+esc(title)+'</span>');
  }
  if(count>2)tags.push('<small title="'+esc(ids.slice(2).map((id,i)=>card(id)?.title||d.sourceTitles?.[i+2]).join('\n'))+'">+'+(count-2)+'</small>');
  return tags.join('');
}
function paintContext(el,d,editable){
  const slot=el.querySelector('.draft-context');
  const html=sourceTags(d),quotes=referenceChips(d?.references,esc,editable);
  if(slot.dataset.tags!==html){slot.innerHTML=html;slot.dataset.tags=html;}
  const list=el.querySelector('.draft-quotes');
  if(list.dataset.quotes!==quotes){list.innerHTML=quotes;list.dataset.quotes=quotes;}
}
const pulseGrid=Array.from({length:16},(_,i)=>'<i style="animation-delay:-'+((i%4+Math.floor(i/4))*260)+'ms"></i>').join('');
let clockTimer;
function tickQuestions(){
  clockTimer=null;
  const clocks=$('cards').querySelectorAll('.glass-wait time');
  for(const clock of clocks){
    const elapsed=Math.max(0,Math.floor((Date.now()-Number(clock.dataset.start))/1000));
    const text=[Math.floor(elapsed/60),elapsed%60].map(n=>String(n).padStart(2,'0')).join(':');
    if(clock.textContent!==text)clock.textContent=text;
  }
  if(clocks.length&&!document.hidden)clockTimer=setTimeout(tickQuestions,1000);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!clockTimer)tickQuestions();});
function showQuestion(el,text,files,status,d,startedAt){
  let panel=el.querySelector('.glass-wait');
  if(!panel){
    panel=document.createElement('div');
    panel.className='glass-wait';
    panel.innerHTML='<div class="wait-label"><div class="wait-pixels" aria-hidden="true">'+pulseGrid+'</div><span role="status"></span><time aria-label="已用时间"></time></div><div class="wait-body"><div class="draft-context"></div><div class="attachment-list"></div><div class="draft-quotes"></div><p></p></div>';
    el.append(panel);
  }
  paintContext(panel,d,false);
  const clock=panel.querySelector('time');
  const start=Number(d?.startedAt||startedAt);
  clock.dataset.start=start>0?(start<1e11?start*1000:start):clock.dataset.start||Date.now();
  if(!clockTimer)tickQuestions();
  else if(!clock.textContent)clock.textContent='00:00';
  const question=questionText(text||'').trim()||'查看附件';
  if(panel.querySelector('p').textContent!==question)panel.querySelector('p').textContent=question;
  const label=panel.querySelector('.wait-label span');
  if(label.textContent!==status)label.textContent=status;
  const shelf=panel.querySelector('.attachment-list');
  if(shelf.dataset.files!==files.map(f=>f.id).join()){
    shelf.dataset.files=files.map(f=>f.id).join();
    shelf.innerHTML=attachmentMarkup(files,'waiting');
  }
}
function showOutgoing(el,c){
  const {snapshot}=outgoing.get(c.requestId);
  if(!el?.classList.contains('outgoing-card')){
    el?.remove();
    el=document.createElement('article');
    el.className='card outgoing-card';el.dataset.id=c.id;el.setAttribute('aria-busy','true');
    $('cards').append(el);
    showQuestion(el,snapshot.text,snapshot.attachments||[],'正在发送',snapshot);
  }
  setCardColors(el,c);
  el.style.left=c.x+'px';el.style.top=c.y+'px';
  el.style.width=CARD_WIDTH+'px';el.style.height=CARD_HEIGHT+'px';
}
function updateQuestionSurface(el,c){
  if(isThinking(c)){
    el.dataset.thinking='';el.setAttribute('aria-busy','true');
    const request=c.pending?c.turnId.slice(8):
      Object.keys(board.submissions||{}).find(key=>{
        const s=board.submissions[key];
        return s.threadId===c.threadId&&s.turnId===c.turnId&&!s.supplement;
      });
    const submission=board.submissions?.[request],state=live[c.threadId];
    const snapshot=request&&(outgoing.get(request)?.snapshot||activeWaiting[request]);
    showQuestion(el,snapshot?.text??submission?.text??c.question,submission?.publicAttachments||snapshot?.attachments||[],
      state?.text?'正在回复':'正在思考',snapshot,submission?.sentAt||state?.sentAt||c.startedAt);
    return;
  }
  if(!el.hasAttribute('data-thinking'))return;
  el.removeAttribute('data-thinking');el.removeAttribute('aria-busy');
  const sheet=el.querySelector('.glass-wait');
  if(!sheet)return;
  if(c.status!=='completed'||preferences.motion==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches){
    sheet.remove();return;
  }
  sheet.classList.remove('glass-wait');
  sheet.classList.add('glass-release');
  sheet.inert=true;
  const timing={duration:920,easing:'cubic-bezier(.26,.72,.24,1)'};
  const fade=sheet.animate([{opacity:1},{opacity:0,transform:'translateY(-6px) scale(1.015)'}],timing);
  fade.finished.catch(()=>{}).finally(()=>sheet.remove());
  el.animate([{borderRadius:'32px'},{}],timing);
  for(const child of el.querySelectorAll(':scope > :is(.card-head,.card-body,.card-foot,.main-followup)')){
    child.animate([{opacity:0,translate:'0 7px'},{opacity:1,translate:'0 0'}],{...timing,delay:130,fill:'backwards'});
  }
}
function rebuild(){if(archiveContext?.locked)return;if(resizing||gesture||layoutSaving||frameUI?.busy())return;const projection=projectCards(board.nodes,mergeLivePages(pages,live,board.submissions),board.cardViews);allCards=projection.cards;allEdges=projection.edges;document.documentElement.dataset.denseMap=String(projection.cards.length>120);for(const [requestId,entry] of Object.entries(board.submissions||{})){if(entry.phase==='created'&&entry.retryable&&!drafts.has('draft:'+requestId)){const c=allCards.findLast(c=>c.threadId===entry.threadId);if(c){c.retryRequestId=requestId;c.answer='上次发送未成功，问题已保留。点击重试发送，继续使用这条支路。\n\n'+(entry.text??entry.question??'');}}}
  allCards.push(...resourceCards(board.documents,board.cardViews));projectResourceEdges(board,allCards,allEdges);
  recoverFailedDrafts();
  for(const d of drafts.values())projectDraft(d);
  bindFrameMembership(board,allCards);
  rememberLayout();
  if(selected&&(selectedCard===selected||selectedCard?.includes(':turn:pending:'))&&!card(selectedCard)){const latest=allCards.findLast(c=>c.threadId===selected);if(latest){const prior=selectedCard;selectedCard=latest.id;readerStack=readerStack.map(r=>r.cardId===prior?{...r,cardId:latest.id}:r);queueMicrotask(()=>guarded(()=>loadHistory())());}}
  if(selected&&card(selectedCard)){const c=card(selectedCard),title=detailMode==='all'?c.threadTitle:c.title,kind=detailMode==='all'?'完整会话':(c.ordinal?'第 '+c.ordinal+' 轮 · ':'')+c.threadTitle;if($('detail-title').textContent!==title)$('detail-title').textContent=title;if($('detail-kind').textContent!==kind)$('detail-kind').textContent=kind;updateComposer();}
  const scope=focusThread?new Set([focusThread,...descendants(focusThread,board.nodes.flatMap(n=>
    n.mergeSources?.length?n.mergeSources.map(s=>({from:s.id,to:n.id})):n.parentId?[{from:n.parentId,to:n.id}]:[]))]):null;
  const fused=fusionGraph(allCards,allEdges,board.cardViews);fusionOwners=fused.owners;const parents=new Set(fused.edges.filter(e=>e.kind==='next').map(e=>e.from));for(const c of fused.cards)c.hasMain=parents.has(c.id);const frame=frameUI?.current();
  const replacing=new Map(),links=[];
  draftSources.clear();
  for(const id of liftedCards){
    if(id.includes(':turn:pending:')){
      const entry=board.submissions?.[id.split(':turn:pending:')[1]];
      if(entry?.turnId){
        liftedCards.delete(id);
        liftedCards.add(entry.threadId+':turn:'+entry.turnId);
      }
    }
    if(board.cardViews?.[id]?.hidden||board.cardViews?.[id]?.retried)liftedCards.delete(id);
  }
  for(const c of fused.cards.filter(c=>c.draft)){
    if(c.retryOf)replacing.set(c.retryOf,c.id);
    const entry=board.submissions?.[c.requestId];
    if(entry?.phase==='created'&&entry.kind==='branch')replacing.set(entry.threadId,c.id);
    for(const id of anchors(c)){
      const from=fusionOwners.get(id)||id;
      draftSources.add(from);
      links.push({id:from+'->'+c.id,from,to:c.id,kind:'draft'});
    }
  }
  const candidates=fused.cards.filter(c=>!replacing.has(c.id)&&(c.draft||draftSources.has(c.id)||isLifted(c.id)||
    ((!scope||scope.has(c.threadId)||c.fusionMembers?.some(m=>scope.has(m.id)))&&(!frame||cardInFrame(c,frame)))));
  const edges=replacing.size?fused.edges.map(e=>({...e,from:replacing.get(e.from)||e.from,to:replacing.get(e.to)||e.to})):fused.edges;
  for(const e of links)if(!edges.some(old=>old.from===e.from&&old.to===e.to))edges.push(e);
  graph=visibleGraph(candidates,edges);
  $('empty').hidden=board.nodes.length>0||!!board.documents?.length||drafts.size>0;$('scope-label').textContent=focusThread?'聚焦：'+(thread(focusThread)?.title||'会话'):graph.cards.filter(c=>!c.draft).length+' 张卡片';
  $('scope-all').setAttribute('aria-pressed',String(!focusThread));$('scope-focus').setAttribute('aria-pressed',String(!!focusThread));
  for(const node of $('cards').children){const target=graph.cards.find(c=>c.id===node.dataset.id);if(target&&!target.draft&&(parseFloat(node.style.left)!==target.x||parseFloat(node.style.top)!==target.y))node.classList.add('layout-yield');}renderSidebar();renderRegion();drawEdges();renderReaderDeck();frameUI?.render();frameUI?.scheduleFit();annotationsUI?.paint();
}
$('cards').addEventListener('transitionend',e=>{if(['left','top'].includes(e.propertyName)&&!gesture&&!frameUI?.busy())e.target.classList.remove('layout-yield');});
let regionFrame,layoutPending=false,shortPreview;
function scheduleRegion(cameraOnly=false){
  layoutPending ||= !cameraOnly;
  if(regionFrame)return;
  regionFrame=requestAnimationFrame(()=>{
    const layout=layoutPending;
    regionFrame=0;layoutPending=false;
    renderRegion(!layout);
    if(layout)drawEdges();
    frameUI?.layoutLabels();
  });
}
// Both layers share world coordinates. Only mirror the inline geometry of
// mounted cards that changed. Never measure layout or track the camera here.
const floatingActions=new Map();
function positionFollowup(node,button){
  const {left,top,width,height}=node.style;
  const x=parseFloat(left)+parseFloat(width)-1,y=parseFloat(top)+parseFloat(height)/2;
  const lifted=node.classList.contains('is-lifted');
  button.classList.toggle('is-lifted',lifted);
  button.classList.toggle('layout-yield',node.classList.contains('layout-yield'));
  if(button.style.left!==x+'px')button.style.left=x+'px';
  if(button.style.top!==y+'px')button.style.top=y+'px';
}
new MutationObserver(records=>{
  const dirty=new Set();
  for(const {target} of records)if(floatingActions.has(target))dirty.add(target);
  for(const node of dirty)positionFollowup(node,floatingActions.get(node));
}).observe($('cards'),{subtree:true,attributes:true,attributeFilter:['style','class']});
function renderRegion(cameraOnly=false,readingId=null){
  if(archiveContext?.locked)return;
  // Existing plain-text previews use a shorter excerpt below 55%.
  // Only that boundary needs a content refresh during camera movement.
  const reuse=cameraOnly===true&&shortPreview===(camera.zoom<.55);
  shortPreview=camera.zoom<.55;
  const margin=360,rect={left:(-camera.x-margin)/camera.zoom,top:(-camera.y-margin)/camera.zoom,right:($('viewport').clientWidth-camera.x+margin)/camera.zoom,bottom:($('viewport').clientHeight-camera.y+margin)/camera.zoom};
  const visible=[],pinned=[];
  for(const c of graph.cards){
    if(c.draft||c.id===selectedCard||c.id===gesture?.id){pinned.push(c);continue;}
    if(visible.length===320||c.x>rect.right||c.y>rect.bottom)continue;
    const size=cardSize(c);
    if(c.x+size.width>=rect.left&&c.y+size.height>=rect.top)visible.push(c);
  }
  // Keep the original stacking order when there is room. Never evict an
  // editor just because it is late in the graph.
  if(pinned.length){
    visible.length=Math.min(visible.length,Math.max(0,320-pinned.length));
    const kept=new Set([...visible,...pinned]);
    visible.length=0;
    for(const c of graph.cards)if(kept.has(c))visible.push(c);
  }
  // The usage overlay must never intercept the attachment or send controls.
  const bottom=$('viewport').clientHeight;
  $('canvas-usage').style.visibility=visible.some(c=>(c.draft||isThinking(c))&&
    c.x*camera.zoom+camera.x<145&&(c.x+c.width)*camera.zoom+camera.x>0&&
    c.y*camera.zoom+camera.y<bottom&&(c.y+c.height)*camera.zoom+camera.y>bottom-62)?'hidden':'';
  const existing=new Map([...$('cards').children].map(el=>[el.dataset.id,el]));
  // A pending turn gets its final ID asynchronously. Carry the visible sheet
  // over that handoff, including answers that finish in a single poll.
  const handoff=new Map();
  for(const [id,node] of existing){
    const request=id.startsWith('draft:')?id.slice(6):id.split(':turn:pending:')[1];
    if(!request||!node.querySelector('.glass-wait'))continue;
    const entry=board.submissions?.[request];
    if(entry?.turnId&&!entry.supplement)handoff.set(entry.threadId+':turn:'+entry.turnId,node);
  }
  for(const c of visible){let el=existing.get(c.id);existing.delete(c.id);
    if(readingId&&el&&c.id!==readingId)continue;
    if(c.draft){
      if(inFlight(c))showOutgoing(el,c);
      else if(drafts.has(c.id)){
        if(el?.classList.contains('outgoing-card')){el.remove();el=null;}
        renderDraft(el,c);
      }else el?.remove();
      continue;
    }
    if(c.kind==='shortcut'){renderTile(el,c);continue;}
    if(reuse&&el)continue;
    if(!el){el=document.createElement('article');el.dataset.id=c.id;el.tabIndex=0;el.innerHTML=`<div class="card-head"><h3 class="card-title-text" tabindex="0" role="button" aria-label="编辑卡片标题或笔记"></h3><button class="favorite-star" data-action="favorite" aria-label="收藏卡片" aria-pressed="false">☆</button></div><div class="card-body rich-text"></div><div class="card-foot"><button data-action="archive">${icons.archive}<span>归档</span></button></div>`;$('cards').append(el);}
    el.className='card'+(isLifted(c.id)?' is-lifted':'')+(el.classList.contains('layout-yield')?' layout-yield':'')+(c.fusionMembers?' fusion-card':'')+(['file','website'].includes(c.kind)?' file-card':c.kind==='image'?' image-card':'')+(selectedCard===c.id?' selected':(readerStack.some(r=>r.cardId===c.id)||floatingReader?.has(c.id))?' reader-open':'');el.style.left=c.x+'px';el.style.top=c.y+'px';el.style.width=c.width+'px';el.style.height=c.height+'px';if(!el.querySelector('.card-resize'))el.insertAdjacentHTML('beforeend','<button class="card-resize" aria-label="调整卡片大小" title="拖动调整大小；方向键微调，Home 恢复"></button>');setCardColors(el,c);el.querySelector('h3').textContent=c.title;let fusionLabel=el.querySelector('.fusion-count');if(c.fusionMembers&&!fusionLabel){fusionLabel=document.createElement('span');fusionLabel.className='fusion-count';el.querySelector('.card-foot').prepend(fusionLabel);}if(fusionLabel){fusionLabel.hidden=!c.fusionMembers;fusionLabel.textContent=c.fusionMembers?.length+' 轮融合'+(new Set(c.fusionMembers?.map(v=>v.id)).size>1?' · 跨主路':'');}let split=el.querySelector('[data-action=split]');if(c.fusionMembers&&!split){split=document.createElement('button');split.dataset.action='split';split.textContent='拆分';el.querySelector('.card-foot').prepend(split);}if(split)split.hidden=true;el.querySelector('h3').title='按住标题拖动 · 单击查看回答 · 双击编辑标题或笔记';const star=el.querySelector('[data-action="favorite"]');star.textContent=c.favorite?'★':'☆';star.setAttribute('aria-pressed',String(c.favorite));star.setAttribute('aria-label',c.favorite?'取消收藏':'收藏卡片');
    const unread=cardUnread(c);star.classList.toggle('is-unread',unread);if(unread){star.textContent='未看';star.removeAttribute('aria-pressed');star.setAttribute('aria-label','未看，打开这张卡片的回答');star.title='未看 · 点击阅读，阅读后恢复收藏星标';}else star.title=c.favorite?'取消收藏':'收藏卡片';

    if(handoff.has(c.id)&&!el.hasAttribute('data-thinking')){
      el.dataset.thinking='';
      el.append(handoff.get(c.id).querySelector('.glass-wait'));
    }
    updateQuestionSurface(el,c);
    renderLift(el,c);
    const active=live[c.threadId]?.status==='active'&&c.latest,state=live[c.threadId],incomplete=active||c.status==='inProgress';
    renderExecutionStamp(el,c);
    const hasMain=c.hasMain;
    let followup=floatingActions.get(el)||el.querySelector('[data-action="continue"]');
    if(!followup){
      followup=document.createElement('button');
      followup.type='button';followup.dataset.action='continue';followup.className='main-followup';
      followup.dataset.followId=c.id;
      followup.style.setProperty('--source-lift',liftHeight+'px');
      followup.onclick=guarded(()=>{
        if(!ignoreClick&&!archiveContext?.locked&&el.isConnected)chooseFollowup(c.id,followup);
      });
      floatingActions.set(el,followup);
      positionFollowup(el,followup);
      $('world').append(followup);
    }
    followup.hidden=c.kind==='website';followup.disabled=c.loading||c.unavailable||!desktopAvailable;
    const crossFusion=c.fusionMembers&&new Set(c.fusionMembers.map(v=>v.id)).size>1;
    const mode=crossFusion?'merge':incomplete?'supplement':hasMain&&c.kind!=='file'?'branch':'ask';
    if(followup.dataset.mode!==mode){
      followup.dataset.mode=mode;
      const paths={
        ask:'<path d="M9 18H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-4l-5 3zM9 11h6m-3-3v6"/>',
        branch:'<path d="M5 15h13M5 15c7 0 5-9 12-9h2m-3-3 3 3-3 3"/><circle cx="4" cy="15" r="2"/><circle cx="19" cy="15" r="2"/>',
        merge:'<path d="M4 5c7 0 5 7 11 7h5M4 19c7 0 5-7 11-7m1-4 4 4-4 4"/>',
        supplement:'<path d="M5 12h14m-7-7v14"/>'};
      followup.innerHTML=icon(paths[mode]);
    }
    followup.title=crossFusion?'合路追问':incomplete?'补充当前问题':c.kind==='file'?'围绕文件提问':hasMain?'支路追问':'追问 · 选择主路或支路';
    followup.setAttribute('aria-label',followup.title);
    if(mode==='ask'&&c.turnId&&c.kind!=='file')followup.setAttribute('aria-haspopup','true');
    else followup.removeAttribute('aria-haspopup');
    let retryButton=el.querySelector('[data-action="retry-submit"]');if(c.retryRequestId&&!retryButton){retryButton=document.createElement('button');retryButton.dataset.action='retry-submit';retryButton.textContent='重试发送';el.querySelector('.card-foot').prepend(retryButton);}if(retryButton){retryButton.hidden=!c.retryRequestId;retryButton.disabled=sending;}const text=state?.awaiting&&state.status==='waiting'&&c.latest?'等待客户端确认，请在 Codex 核对；地图会继续同步。':active?(state.text||c.answer||'正在思考…'):c.answer||c.error||(c.loading?'正在读取问答…':'暂无文字回答，点击卡片查看附件。');
    el.dataset.kind=c.parentId?'branch':'main';const body=el.querySelector('.card-body');body.classList.toggle('failed-answer',c.status==='failed'&&!c.answer&&!c.fusionMembers);const outline=(active?null:c.outline)??cardOutline(text);let content=outline||(incomplete&&(!c.answer||text==='正在思考…')&&!state?.text?'':(camera.zoom<.55?text.slice(0,180):text.slice(0,2400)));const marker=content.lastIndexOf('visualize');if(marker>content.lastIndexOf(''))content=content.slice(0,marker)+'图表 · 点击卡片查看';const needsInput=nativeWaitingFor(c,state,desktopAvailable,approvals);const supplements=c.latest?Object.values(board.submissions||{}).filter(s=>s.threadId===c.threadId&&s.phase==='sent'&&s.supplement&&!s.turnId).length:0;const records=readingDesk?.records(c.id);const signature=JSON.stringify([content,records,incomplete,needsInput,supplements,c.kind==='file'?[c.coverUrl,c.pageCount,c.summary]:null]),selection=window.getSelection();if(body.dataset.signature!==signature&&!(selection&&!selection.isCollapsed&&body.contains(selection.anchorNode))){body.innerHTML=['file','website'].includes(c.kind)?fileCardMarkup(c):(needsInput?'<p class="input-needed" role="status">' + esc(needsInput) + ' · 点击查看详情</p>':incomplete?thinkingMarkup(c.id,state?.text?'正在回复':'正在思考'):'')+(supplements?'<p class="supplement-status" role="status">已向原聊天补充 '+supplements+' 条问题 · 客户端已接收</p>':'')+(outline||records?.length?markedOutline(outline||'',text,records,esc,c.headingOffsets)+(outline?'':renderCardPreview(content)):renderCardPreview(content))+(c.truncated&&!outline?'<small class="muted">点击卡片阅读完整回答</small>':'');body.dataset.signature=signature;}
  }
  for(const el of existing.values())el.remove();$('region-status').textContent=`显示 ${visible.length} / ${graph.cards.length} 张卡片`;renderTimeline();
  for(const [node,button] of floatingActions){
    if(!node.isConnected||node.dataset.id!==button.dataset.followId){
      button.remove();floatingActions.delete(node);
    }
  }
  for(const c of visible.filter(c=>c.kind==='file'&&!c.coverUrl))queueDocumentInfo(c);
  for(const id of new Set(visible.filter(c=>!c.draft&&!c.kind).map(c=>c.threadId)))if(!pages[id]||pages[id].stamp!==stamp(id))queueOverview(id,!!pages[id]);
}
const effortLabels={none:'关闭',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最高',ultra:'极致',persistent:'持续'};
function renderExecutionStamp(el,c){
  const foot=el.querySelector('.card-foot');
  let node=foot.querySelector('.execution-stamp');
  const fact=c.executionStamp;
  if(!fact?.model||c.retryRequestId||c.pending||c.fusionMembers||c.status!=='completed'||!c.answer){node?.remove();return;}
  if(!node){
    node=document.createElement('span');node.className='execution-stamp';
    foot.querySelector('[data-action="archive"]').before(node);
  }
  const model=fact.model.replace(/^gpt-([0-9.]+)-astra$/i,'GPT-$1 Astra');
  const text=model+' · '+(effortLabels[fact.effort]||'强度未知');
  if(node.textContent!==text){
    const name=document.createElement('span');
    name.textContent=model;
    node.replaceChildren(name,text.slice(model.length));
    node.title='Codex 本轮执行记录 · '+text;
  }
}
const documentInfoPending=new Set();
function queueDocumentInfo(c){const key=activeProject+':'+c.id;if(documentInfoPending.has(key))return;documentInfoPending.add(key);const scope=activeProject;api('documentInfo',{id:c.id},scope).then(info=>{if(scope!==activeProject)return;const d=board.documents?.find(d=>d.id===c.id);if(d)Object.assign(d,{pageCount:info.count,format:info.format,summary:info.summary,coverUrl:info.coverUrl});rebuild();}).catch(e=>toast(e.message));}
function renderDraft(el,c){
  const origin=card(c.sourceId);
  if(!el){
    el=document.createElement('article');el.dataset.id=c.id;el.className='card draft-card';
    el.innerHTML=`
      <div class="card-head">
        <div class="card-title">${icon('<path d="M15 5 19 9M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 15l-1 5zM13 20h8"/>')}<h3></h3></div>
        <button type="button" data-action="discard-draft" aria-label="取消草稿" title="放弃草稿">${icon('<path d="m6 6 12 12M18 6 6 18"/>')}</button>
      </div>
      <div class="draft-content">
        <div class="draft-context"></div>
        <p class="draft-error error" role="status"></p>
        <div class="attachment-list"></div>
        <div class="draft-quotes"></div>
        <textarea class="field draft-text" maxlength="4000" rows="4" aria-label="草稿问题" title="可拖入文件或粘贴图片"></textarea>
      </div>
      <div class="draft-actions">
        <button type="button" data-attach="draft" class="round-action" aria-label="添加图片或文件" title="添加图片或文件 · 也可拖入或粘贴">${icon('<path d="m20.5 11.5-8.6 8.6a6 6 0 1 1-8.5-8.5l9.4-9.3a4 4 0 0 1 5.6 5.7l-9.3 9.3a2 2 0 0 1-2.8-2.9l8.4-8.3"/>')}</button>
        <button type="button" class="round-action reference-trigger" aria-haspopup="dialog" aria-expanded="false" aria-label="引用项目内容" title="引用书签、笔记、标记、文件或卡片">@</button>
        <button type="button" class="chat-options" aria-label="模型与思考强度"></button>
        <button type="button" data-action="send-draft" class="round-action send-action" aria-label="发送草稿">${icon('<path d="M12 20V4m-7 7 7-7 7 7"/>')}</button>
      </div>
      <button class="card-resize" aria-label="调整草稿卡片大小" title="拖动调整大小"></button>`;
    $('cards').append(el);
    el.querySelector('.draft-text').value=c.text||'';
    setupReferences(el,{
      getDraft:()=>drafts.get(c.id),choices:()=>referenceChoices(board,allCards),
      save:()=>{persistDraft();renderRegion();},toast,esc
    });
  }
  setCardColors(el,c);
  renderChatOptions(el,drafts.get(c.id),submissionKind(c),desktopAvailable,api,persistDraft);
  el.classList.toggle('retry-editor',!!c.failure);
  el.classList.toggle('merged-editor',c.kind==='merge');
  el.querySelector('.draft-error').textContent=c.failure||'';
  const send=el.querySelector('[data-action="send-draft"]');
  send.title=c.failure?'重新发送':c.kind==='merge'?'新建合路聊天并发送':'交给 Codex 客户端执行';
  send.setAttribute('aria-label',c.failure?'重新发送':'发送草稿');
  el.style.left=c.x+'px';el.style.top=c.y+'px';el.style.width=c.width+'px';el.style.height=c.height+'px';
  paintContext(el,drafts.get(c.id),true);
  el.querySelector('.reference-trigger').disabled=!!uploading;
  const list=el.querySelector('.attachment-list'),markup=attachmentMarkup(drafts.get(c.id).attachments||[],'draft');if(list.dataset.markup!==markup){list.innerHTML=markup;list.dataset.markup=markup;}el.querySelector('[data-attach]').disabled=!!uploading;el.querySelector('h3').textContent=c.title;const area=el.querySelector('.draft-text');area.placeholder=c.kind==='branch'?'输入这个分支的新问题':origin?'输入追问，@ 引用内容':'输入问题，@ 引用内容';area.disabled=false;
  el.querySelector('[data-action="send-draft"]').disabled=!!uploading||!desktopAvailable;el.querySelector('[data-action="discard-draft"]').disabled=!!uploading;
}
let edgeMarkup='';
function drawEdges(){if(archiveContext?.locked)return;const byId=new Map(graph.cards.map(c=>[c.id,c]));let markup=graph.edges.filter(e=>byId.has(e.from)&&byId.has(e.to)).map(e=>{const a=frameDragPositions.get(e.from)||byId.get(e.from),b=frameDragPositions.get(e.to)||byId.get(e.to);if(!a||!b)return '';const x=a.x+cardSize(a).width,y=a.y+cardSize(a).height/2-(isLifted(e.from)?liftHeight:0),tx=b.x,ty=b.y+cardSize(b).height/2-(isLifted(e.to)?liftHeight:0),d=Math.max(65,Math.abs(tx-x)*.5);return `<path class="edge-path ${e.merge||e.preview||e.kind==='draft'&&b.kind==='merge'?'route-merge':e.kind==='next'||e.kind==='draft'&&b.kind!=='branch'&&!b.fileOrigin?'route-main':e.kind==='fork'||e.kind==='file'||e.kind==='draft'&&(b.kind==='branch'||b.fileOrigin)?'route-branch':'link'} ${e.kind==='draft'||e.preview?'draft-edge':''} ${e.kind==='draft'||e.preview||e.from===selectedCard||e.to===selectedCard?'lit':''}" ${e.kind==='link'&&!e.preview?`data-edge="${esc(e.id)}"`:''} d="M${x},${y} C${x+d},${y} ${tx-d},${ty} ${tx},${ty}"><title>${e.merge?'合路追问':e.kind==='fork'?'从这一轮创建的分支':e.kind==='next'?'继续追问':e.kind==='draft'?'尚未发送的草稿':'手动关联 · 点击移除'}</title></path>`;}).join('');if(markup!==edgeMarkup){$('edges').innerHTML=markup;edgeMarkup=markup;}}

// A new answer and the viewport can request the same page in the same tick.
// Wait for that page before resolving the ID of the card to open.
const overviewLoads=new Map();
function loadOverview(id,options={}){
  const key=(options.scope??activeProject)+':'+id;
  const pending=overviewLoads.get(key);
  if(pending&&pending.pages===pages)return pending.task;
  const entry={pages};
  entry.task=readOverview(id,options).finally(()=>{if(overviewLoads.get(key)===entry)overviewLoads.delete(key);});
  overviewLoads.set(key,entry);
  return entry.task;
}
async function readOverview(id,{older=false,force=false,scope=activeProject}={}){
  if(!thread(id)||thread(id).kind||pages[id]?.pending||(!older&&!force&&pages[id]))return;
  const old=pages[id],revision=stamp(id);pages[id]={...old,pending:true};
  try{const r=await api('overview',{id,...(older?{cursor:old?.nextCursor}:{})},scope);if(scope!==activeProject||!thread(id))return;
    const changedBoard=r.board?.revision>board.revision;
    if(changedBoard)board=r.board;
    const known=new Map((old?.turns||[]).map(t=>[t.id,t.layoutIndex])),ranks=[...known.values()].filter(Number.isFinite);let rank=older?(ranks.length?Math.min(...ranks):0)-r.turns.length:(ranks.length?Math.max(...ranks)+1:0);
    r.turns=r.turns.map(t=>({...t,layoutIndex:known.has(t.id)?known.get(t.id):rank++}));
    let combined=r.turns,nextCursor=r.nextCursor;
    if(older)combined=[...r.turns.filter(t=>!old.turns.some(v=>v.id===t.id)),...old.turns];
    else if(r.nextCursor&&old?.turns?.length){const head=new Set(r.turns.map(t=>t.id)),boundary=old.turns.findIndex(t=>head.has(t.id));if(boundary>=0){combined=[...old.turns.slice(0,boundary),...r.turns];nextCursor=old.nextCursor;}}
    const active=live[id]?.status==='active';
    pages[id]={turns:combined,nextCursor,stamp:revision,readAt:Date.now(),active};
    // A 30 s refresh can return one unchanged page per visible thread.
    // Compare only this page, never the entire board or the textarea value.
    if(!older&&force&&editingNote()&&!changedBoard&&!old?.error&&old?.turns&&
       old.stamp===revision&&old.active===active&&old.nextCursor===nextCursor&&
       JSON.stringify(old.turns)===JSON.stringify(combined))return;
    rebuild();
  }catch(e){if(scope===activeProject&&thread(id)){pages[id]={...old,stamp:revision,error:e.message,pending:false};rebuild();toast('读取会话失败：'+e.message);}}
}
function queueOverview(id,force=false){const scope=activeProject,key=scope+':'+id;if(overviewQueued.has(key))return;overviewQueued.add(key);overviewQueue=overviewQueue.then(()=>scope===activeProject&&loadOverview(id,{force,scope})).catch(()=>{}).finally(()=>overviewQueued.delete(key));}
function editingNote(){
  return document.activeElement?.matches('.annotation-popup textarea, .study-dialog textarea, .card-title-editor, #note');
}
function mountedThreads(){
  const byId=new Map(allCards.map(c=>[c.id,c.threadId]));
  return new Set(Array.from($('cards').children,el=>byId.get(el.dataset.id)));
}
async function refresh(options){
  if(archiveContext?.locked)return;
  if(refreshTask)return refreshTask;
  refreshTask=readState(options).finally(()=>refreshTask=null);
  return refreshTask;
}
const writeReading=readingWriter(api);
async function refreshReading(project,source,previous){
  await refreshTask;
  if(project===activeProject)await refresh({reading:{source,previous}});
}
async function readState({background=false,reading}={}){const scope=activeProject;try{if(!browserSession){await api('session');browserSession=true;$('auth-hint').hidden=true;}const data=await api('state',{watchIds:[...new Set([selected,floatingReader?.card?.threadId,...mountedThreads()])].filter(id=>id&&board.nodes.some(n=>n.id===id)).slice(0,6)});if(scope!==activeProject||archiveContext?.locked)return;
    if(data.projectId!==activeProject&&loadedProject){compare.clear();saveComposer();persistDraft();selected=null;selectedCard=null;historyTurns=null;pages={};drafts=new Map();loadedProject=null;$('detail').hidden=true;}
    const previousSelected=selected,previousRevision=selected?stamp(selected):null;
    if(data.projectId===loadedProject&&data.board.revision<board.revision)data.board=board;
    // Keep polling and accept all changes. Only a stable reader can skip projection.
    const notePoll=background&&editingNote();
    const stable=(notePoll||reading)&&scope&&scope===loadedProject&&scope===data.projectId&&
      Number.isSafeInteger(board.revision)&&!drafts.size&&!layoutSaving&&!frameUI?.busy()&&
      !approvals.length&&!data.approvals.length&&desktopAvailable===!!data.desktop?.available&&
      !Object.values(data.live).some(s=>s.status==='active')&&
      JSON.stringify(live)===JSON.stringify(data.live);
    const unchanged=stable&&notePoll&&data.board.revision===board.revision;
    // One acknowledged reading write advances exactly one revision. Other writes,
    // merged cards and documents need the regular projection and ownership checks.
    const updated=stable&&reading?.previous===board&&data.board.revision===board.revision+1&&
      !fusionOwners.has(reading.source)&&graph.cards.find(c=>c.id===reading.source&&c.turnId&&!c.kind);
    activeProject=data.projectId;projects=data.projects;
    if(!unchanged){
      if(activeProject)localStorage.setItem('talk-map-project',activeProject);
      else localStorage.removeItem('talk-map-project');
    }
    board=data.board;live=data.live;approvals=data.approvals;desktopAvailable=!!data.desktop?.available&&!projects.find(p=>p.id===activeProject)?.localSnapshot;renderProjects();
    if(loadedProject!==activeProject){
      liftedCards.clear();
      camera={...board.camera};loadedProject=activeProject;
      drafts=readDrafts(read('draft:'+activeProject,null));
      handledFailures=new Set(read('handled-failures:'+activeProject,[]));
      if(drafts.size)persistDraft();
      applyCamera();
    }
    if(focusThread&&!thread(focusThread))focusThread=null;if(selected&&!thread(selected))closeDetail();
    let mounted;
    for(const n of board.nodes)if(pages[n.id]&&!pages[n.id].pending&&!pages[n.id].error&&(pages[n.id].stamp!==stamp(n.id)||pages[n.id].active&&live[n.id]?.status!=='active'||Date.now()-pages[n.id].readAt>30000)&&(mounted??=mountedThreads()).has(n.id))queueOverview(n.id,true);
    if(!gesture&&!resizing&&!unchanged){
      if(updated){
        updated.favorite=!!board.cardViews?.[updated.id]?.favorite;
        readingDesk?.sync();
        renderRegion(false,updated.id);
        renderReaderDeck();
        annotationsUI?.paint();
      }else rebuild();
    }
    $('connection').textContent=desktopAvailable?'Codex 客户端已连接':projects.find(p=>p.id===activeProject)?.localSnapshot?'早期测试问答 · 离线保留':data.connected?'离线阅读 · Codex 未连接':'本地后台连接已断开';$('reconnect-desktop').hidden=desktopAvailable;$('connection').classList.toggle('offline',!data.connected||!desktopAvailable);$('refresh-error').hidden=!data.sync?.error;if(data.sync?.error)$('refresh-error').textContent='客户端同步暂时失败，已保留上次画布：'+data.sync.error;
    const synchronized=data.sync?.projectsAt; $('resource-status').textContent=synchronized?'自动同步 · '+new Date(data.sync.chatsAt||synchronized).toLocaleTimeString('zh-CN',{hour12:false}):'等待客户端同步';$('resource-status').title='以 Codex 本机项目和聊天目录为准；页面打开时约每 2 秒同步';failures=0;
    if(selected&&selected===previousSelected&&previousRevision!==stamp(selected))await loadHistory();
    const active=live[selected]?.status==='active';if(selected){updateComposer();const completedHistory=!active&&historyTurns?.some(t=>t.id===live[selected]?.turnId&&t.status==='inProgress');if(lastActive&&!active||completedHistory){queueOverview(selected,true);await loadHistory();}else renderMessages();lastActive=active;renderApprovals();}floatingReader?.update();
  }catch(e){failures++;$('refresh-error').hidden=false;$('refresh-error').textContent='自动刷新失败：'+e.message+' · 点击重试';$('connection').textContent='连接暂不可用';$('connection').classList.add('offline');if(e.status===401){browserSession=false;$('auth-hint').hidden=false;}}}
let updateReadySent=false;
async function poll(){await refresh({background:true});
  if(!failures&&!updateReadySent&&window.talkmapDesktop?.updateReady){
    updateReadySent=true;
    window.talkmapDesktop.updateReady().then(message=>{if(message)toast(message);}).catch(()=>{updateReadySent=false;});
  }
  clearTimeout(pollTimer);if(!document.hidden||window.talkmapDesktop)pollTimer=setTimeout(poll,document.hidden?15000:Math.min(30000,1800*2**failures));}
async function switchProject(id){if(!id||id===activeProject)return;compare.clear();floatingReader?.close();imageWindows?.closeAll();if(gesture)await finishGesture(null,true);persistDraft();saveComposer();clearTimeout(cameraTimer);if(activeProject)await api('camera',camera);activeProject=id;readerStack=[];if($('messages').classList.contains('website-mode'))$('messages').replaceChildren();documentUI?.cancel();localStorage.setItem('talk-map-project',id);selected=null;selectedCard=null;focusThread=null;pages={};historyTurns=null;loadedProject=null;drafts=new Map();$('detail').hidden=true;$('search').value='';$('prompt').value='';document.querySelectorAll('dialog[open]').forEach(d=>d.close());board={nodes:[],edges:[],frames:[],camera:{x:90,y:100,zoom:1}};frameUI?.render();rebuild();if(refreshTask)await refreshTask;await refresh();}
function closeDetail(id=selectedCard,keepResource=false){annotationsUI?.hide();
  if(typeof id!=='string')id=selectedCard;const imageIndex=imageResources.findIndex(r=>r.id===id);if(imageIndex>=0&&!keepResource)imageResources.splice(imageIndex,1);
  if(id!==selectedCard){readerStack=readerStack.filter(r=>r.cardId!==id);renderReaderDeck();renderRegion();return;}
  saveComposer();documentUI?.cancel();$('messages').replaceChildren();readerStack=readerStack.filter(r=>r.cardId!==id&&thread(r.threadId));selected=null;selectedCard=null;historyTurns=null;readerRestore=null;$('detail').hidden=true;
  const next=readerStack.at(-1);renderReaderDeck();rebuild();if(next)guarded(()=>openDetail(next.cardId))();
}
function renderReaderDeck(){
  readerStack=readerStack.filter(r=>thread(r.threadId));for(const r of readerStack){const c=card(r.cardId);if(c){r.title=c.title;r.favorite=!!c.favorite;}}
  $('detail').classList.toggle('resource-detail',['file','website'].includes(card(selectedCard)?.kind));$('detail-title').draggable=['file','website'].includes(card(selectedCard)?.kind);$('detail-title').title=$('detail-title').draggable?'拖到画布添加资料卡片 · 单击修改标题':'拖动标题到左侧边缘 · 点击修改标题';
  $('detail').style.setProperty('--reader-context',cardFrameStyle(card(selectedCard)||{},board.frames,frameUI?.current()).surface);$('detail-favorite').hidden=!card(selectedCard)?.favorite;
  const deck=$('detail-deck'),rails=$('reader-rails'),background=readerStack.filter(r=>r.cardId!==selectedCard);deck.hidden=!readerStack.length;const available=innerWidth-(innerWidth>820?document.querySelector('.sidebar').getBoundingClientRect().width+60:35),layout=readerDeckLayout(background.length,Number.parseFloat(deck.style.getPropertyValue('--detail-width'))||420,available);deck.style.setProperty('--reader-deck-width',layout.width+'px');deck.style.setProperty('--reader-rail-width',layout.rails+'px');deck.style.setProperty('--reader-rail-step',layout.step+'px');
  const html=background.map((r,i)=>'<section class="drawer-back '+(['file','website'].includes(card(r.cardId)?.kind)?'resource-detail':'')+'" style="--reader-context:'+cardFrameStyle(card(r.cardId)||{},board.frames,frameUI?.current()).surface+';--reader-index:'+i+';margin-top:'+Math.min(24,(background.length-i)*6)+'px"><button class="drawer-close" data-close-reader="'+esc(r.cardId)+'" aria-label="关闭详情 '+esc(r.title)+'">×</button><button class="drawer-vertical-title" draggable="'+(['file','website'].includes(card(r.cardId)?.kind)?'true':'false')+'" data-select-reader="'+esc(r.cardId)+'" title="'+esc(r.title)+'" aria-label="查看详情 '+esc(r.title)+(r.favorite?'（已收藏）':'')+'">'+(r.favorite?'<span class="reader-favorite" aria-hidden="true">★</span>':'')+'<span>'+esc(r.title)+'</span></button></section>').join('');
  if(rails.innerHTML!==html)rails.innerHTML=html;
}
function saveComposer(){saveReaderPosition();if(selected){write('attachments-thread:'+selected,composerFiles);write('composer:'+activeProject+':'+selected,$('prompt').value);write('composer-thread:'+selected,$('prompt').value);}}
async function openDetail(id,mode='turn'){
  const tile=card(id);
  if(isThinking(tile))return;
  if(tile?.kind==='shortcut'){
    if(tile.resourceId)return openDetail(tile.resourceId);
    if(safeImage(tile.image))return showImage(draftElement(id)?.querySelector('img'));
    return toast('原资料暂不可用');
  }
  id=fusionOwners.get(id)||id;if(floatingReader?.has(id)){await floatingReader.focus(id);return;}mode='turn';annotationsUI?.hide();const c=card(id);if(!c||c.draft)return;if(frameUI?.current()&&!cardInFrame(c,frameUI.current()))frameUI.clear();
  const changed=selectedCard!==c.id,ghost=changed?readerMotion?.snapshot():null;saveComposer();readerStack=readerStack.filter(r=>r.cardId!==c.id);readerStack.push({cardId:c.id,threadId:c.threadId,title:c.title});selected=c.threadId;selectedCard=c.id;detailMode=mode;historyTurns=null;historyCursor=null;historySignature='';lastActive=false;readerRestore={key:readerKey(),top:read(readerKey(),0)};$('detail').hidden=false;renderReaderDeck();if(changed)readerMotion?.enter(ghost);$('detail-title').textContent=mode==='turn'?c.title:c.threadTitle;$('detail-kind').textContent=mode==='turn'?(c.ordinal?'第 '+c.ordinal+' 轮 · ':'')+c.threadTitle:'完整会话';$('prompt').value=read('composer-thread:'+selected,read('composer:'+activeProject+':'+selected,''));composerFiles=read('attachments-thread:'+selected,[]);renderComposerFiles();$('detail-turn').setAttribute('aria-pressed',String(mode==='turn'));$('detail-all').setAttribute('aria-pressed',String(mode==='all'));updateComposer();rebuild();renderMessages();await loadHistory();renderApprovals();focusCardContext(c);}
async function loadHistory(older=false){if(!selected)return;$('messages').classList.remove('website-mode');const resource=card(selectedCard);$('detail-native').closest('.detail-native-footer').hidden=resource?.kind==='image';$('detail-native').textContent=resource?.kind==='file'?'打开所在文件夹 ↗':resource?.kind==='website'?'在浏览器中打开 ↗':'在 Codex 中打开 ↗';$('detail-native').title=resource?.kind==='file'?(resource.sourcePath?'在文件管理器中定位原文件':'在文件管理器中定位导入的本机资料副本'):resource?.kind==='website'?'在浏览器中打开原网页':'在 Codex 打开聊天并查找当前问题';if(resource?.kind==='website'){documentUI?.cancel();showWebsite(resource);return;}if(resource?.kind==='file'){readerRestore=null;await documentUI.show(resource);return;}if(resource?.kind==='image'){documentUI?.cancel();$('messages').innerHTML='<div class="message assistant"><img class="docked-image" data-zoom-image alt="图片预览"></div>';const img=$('messages').querySelector('img');img.alt=resource.title;img.src=resource.url;restoreReaderPosition();return;}documentUI?.cancel();if(card(selectedCard)?.retryRequestId&&detailMode==='turn'){const c=card(selectedCard),entry=board.submissions[c.retryRequestId];historyTurns=[{id:'retry:'+c.retryRequestId,status:'failed',items:[{role:'user',text:entry.text??entry.question??''},{role:'assistant',text:'上次问题未能交给客户端，内容已保留。请点击下方重试，继续使用这条支路。'}]}];historyCursor=null;historySignature='';renderMessages();return;}if(card(selectedCard)?.pending){historyTurns=[];historySignature='';renderMessages();return;}const id=selected,scope=activeProject,c=card(selectedCard),request=++detailRequest;const one=detailMode==='turn'&&c?.turnId;try{const r=await api(c?.fusionMembers?'fusionHistory':'history',{id,...(one?{turnId:c.turnId,cursor:c.pageCursor}:older?{cursor:historyCursor}:{})},scope);if(scope!==activeProject||selected!==id||request!==detailRequest)return;historyTurns=older?[...r.turns,...historyTurns]:r.turns;historyCursor=r.nextCursor;historySignature='';renderMessages(older);}catch(e){if(request===detailRequest){$('messages').innerHTML=`<p class="error">${esc(e.message)}</p><button id="retry-history" class="secondary">重新加载</button>`;$('retry-history').onclick=guarded(()=>loadHistory());}}}
function renderMessages(preserve=false,pane=null){
  const view=pane||{selectedCard,selected,historyTurns,historyCursor,detailMode,historySignature,readerRestore};
  if(!view.selected||card(view.selectedCard)?.kind)return;const box=pane?.root||$('messages'),c=card(view.selectedCard),state=c?.fusionMembers?null:live[view.selected],one=view.detailMode==='turn';
  if(!view.historyTurns){if(!box.querySelector('#retry-history'))box.innerHTML='<div class="loading">正在读取聊天内容…</div>';return;}
  const selection=window.getSelection();if(box.contains(document.activeElement)&&document.activeElement.matches('input,textarea,[contenteditable="true"]')||selection&&!selection.isCollapsed&&box.contains(selection.anchorNode))return;
  const followups=[];
  const sourceThreads=new Set(c?.fusionMembers?.map(m=>m.id)||[c?.threadId]),supplementState=Object.entries(board.submissions||{}).filter(([,s])=>s.supplement&&s.phase==='sent'&&sourceThreads.has(s.threadId));const signature=JSON.stringify([view.historyTurns,state?.turnId,state?.answerId,state?.text,state?.status,state?.awaiting,state?.readError,view.selectedCard,view.detailMode,supplementState,desktopAvailable,c?.latest,nativeWaitingFor(c,state,desktopAvailable,approvals)]);if(signature===view.historySignature)return;view.historySignature=signature;if(!pane)historySignature=signature;
  const oldTop=box.scrollTop,nearEnd=box.scrollHeight-oldTop-box.clientHeight<120,priorSupplements=box.querySelectorAll('[data-supplement]').length;let questionsAdded=false;
  let source=historySequence(view.historyTurns,c.threadId);
  if((!one||c?.latest)&&(c?.pending||state?.turnId&&!source.some(t=>t.id===state.turnId)))source=[...source,{id:state.turnId||state.pendingId,status:state.status==='active'?'inProgress':'completed',items:[{role:'user',text:state.question||c?.question||'新的追问'}]}];
  let html=view.historyCursor?'<button id="older" class="secondary wide">加载更早的问答</button>':'';
  for(const turn of source){
    const current=turn.id===state?.turnId||c?.pending&&turn.id===state?.pendingId,active=current&&state?.status==='active';
    const stamp=turn.startedAt?new Date(turn.startedAt<1e12?turn.startedAt*1000:turn.startedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
    html+='<section class="turn-detail" data-source-card="'+esc(turn.sourceCardId||c.id)+'" data-turn="'+esc(turn.id)+'">'+(stamp?'<div class="turn-date">'+esc(stamp)+'</div>':'');
    const sourceCard=turn.sourceCardId||c.id;
    const sourceThread=turn.threadId||(sourceCard.includes(':turn:')?sourceCard.split(':turn:')[0]:c.threadId);
    const timeline=detailTimeline(turn,sourceThread,board.submissions,current?state:null);
    const clip='<small class="muted">内容较长，显示节选；完整内容请在 Codex 查看。</small>';
    let split=c.fusionMembers&&!fusionIsLocked(board.cardViews?.[c.id],board)&&fusionEndpoints(c.fusionMembers).includes(sourceCard);
    const splitHTML=()=>'<button class="split-turn secondary" data-split-source="'+esc(sourceCard)+'">拆出这张卡片</button>';
    for(const item of timeline){
      const literal='<span class="dialog-literal">'+esc(item.text||'')+'</span>';
      if(item.kind==='answer'){
        if(split){html+=splitHTML();split=false;}
        html+='<div class="message assistant" aria-label="Codex 的回答"><div class="rich-text">'+rich(item.text||'',{imageMap:item.imageMap||{},visualizationMap:item.visualizationMap||{}})+attachmentHTML(item.images)+(item.truncated?clip:'')+'</div>'+answerFileMarkup([item])+'</div>';
      }else if(item.kind==='question'||item.kind==='notice'){
        const label=item.kind==='question'?'Codex 提问':'问答记录';
        html+='<div class="message assistant dialog-question" aria-label="'+label+'"><small>'+label+'</small><div class="rich-text">'+literal+'</div></div>';
      }else{
        const label=item.kind==='choice'?'你的回答':item.kind==='followup'?'追加提问':'首次提问';
        const files=(item.files||[]).filter(f=>!f.isImage).map(f=>'<a class="message-file" href="'+esc(f.url)+'" download="'+esc(f.name)+'">▤ '+esc(f.name)+'</a>').join('');
        html+='<div class="message user'+(item.kind==='followup'?' supplement-question':'')+'"'+(item.supplementId?' data-supplement="'+esc(item.supplementId)+'"':'')+' aria-label="'+label+'"><div class="user-attachments">'+attachmentHTML(item.images)+files+'</div><div class="question-bubble" data-label="'+label+'"><div class="rich-text">'+(item.kind==='choice'?literal:rich(questionText(item.text||'')))+(item.truncated?clip:'')+'</div></div></div>';
      }
    }
    if(!c.fusionMembers&&c.latest&&c.turnId===turn.id&&sourceThread===c.threadId&&desktopAvailable&&
       state?.status!=='active'&&!state?.awaiting&&!state?.readError&&(!state?.turnId||current)&&!nativeWaitingFor(c,state,true,approvals)){
      for(const q of ordinaryChoices(turn)){
        if(!q.options.length)continue;
        html+='<div class="approval-card next-choice"><b>'+esc(q.title)+'</b><div>本轮已结束。选择后生成原聊天的下一轮草稿，核对后再发送。</div>';
        for(const value of q.options){
          const index=followups.push({turn:turn.id,text:q.title+'\n我的选择：'+value})-1;
          html+='<button type="button" class="secondary" data-next-option="'+index+'">'+esc(value)+'</button>';
        }
        html+='</div>';
      }
    }

    if(split)html+=splitHTML();
    if(active)html+=thinkingMarkup(view.selectedCard,state.text?'正在回复':'正在思考',state.sentAt||turn.startedAt);
    if(current&&state?.readError)html+='<p class="error">'+esc(state.readError)+'</p>';
    if(turn.error)html+='<p class="error">'+esc(turn.error)+'</p>';
    html+='</section>';

  }
  questionsAdded=(html.match(/data-supplement=/g)||[]).length>priorSupplements;box.innerHTML=html;
  for(const b of box.querySelectorAll('[data-next-option]'))b.onclick=guarded(()=>{
    const option=followups[Number(b.dataset.nextOption)],owner=card(c.id);
    // A comparison window is a snapshot. Check the current map again before drafting.
    const currentState=live[c.threadId];
    if(!option||!owner?.latest||owner.turnId!==option.turn||owner.threadId!==c.threadId||
       !desktopAvailable||owner.status!=='completed'||currentState?.status==='active'||currentState?.awaiting||
       currentState?.readError||currentState?.turnId&&currentState.turnId!==option.turn||
       nativeWaitingFor(owner,currentState,desktopAvailable,approvals))return toast('请刷新后核对原聊天');
    const prior=[...drafts.values()].find(d=>d.ordinaryTurn===option.turn&&d.threadId===owner.threadId);
    if(prior){toast('已有这轮的选择草稿，请在草稿中编辑');return revealDraft(prior,true);}
    const d=startDraft('continue',owner.id,option.text);if(!d)return;
    d.ordinaryTurn=option.turn;persistDraft();toast('已生成下一轮草稿，请核对后发送');
  });

  (pane?.rich||detailRich).hydrate();markCardRead(view.selectedCard,box);if(!pane)scheduleRead();annotationsUI?.paint();$('retry-detail')?.addEventListener('click',guarded(()=>retryBranch(card(view.selectedCard))));$('older')?.addEventListener('click',guarded(()=>loadHistory(true)));
  if(pane){box.scrollTop=pane.initialTop??oldTop;delete pane.initialTop;return;}
  if(view.readerRestore?.key===readerKey()){restoreReaderPosition();}else if(preserve||!nearEnd&&oldTop>0)box.scrollTop=oldTop;else if(nearEnd&&questionsAdded)box.scrollTop=box.scrollHeight;else if(view.detailMode==='all'&&view.selectedCard){const target=[...box.querySelectorAll('[data-turn]')].find(el=>el.dataset.turn===c?.turnId);if(target)box.scrollTop=target.offsetTop-box.offsetTop;else box.scrollTop=box.scrollHeight;}
}
function updateComposer(){if(!selected)return;const c=card(selectedCard),active=live[selected]?.status==='active',allowed=desktopAvailable&&c?.latest&&!nativeWaitingFor(c,live[selected],desktopAvailable,approvals);$('prompt').disabled=!allowed;$('send').disabled=!allowed||active||!!live[selected]?.awaiting||sending||!!uploading;$('attachment-status').textContent=uploading?'正在上传附件…':'可拖入文件或粘贴图片';$('stop').hidden=!active;$('stop').textContent=live[selected]?.execution==='desktop'?'停止回答':'停止回复';$('attach-detail').disabled=!allowed||sending||!!uploading;$('detail-fork').disabled=!c?.turnId||c?.status==='inProgress'||!desktopAvailable;$('compose-hint').textContent=!desktopAvailable?'独立引擎未登录；请在客户端菜单中连接。':nativeWaitingFor(c,live[selected],desktopAvailable,approvals)?'当前请求尚未处理，普通追问不能代替回答或审批。':allowed?'追问由 Codex 客户端执行，与原聊天共用上下文。':'从本轮创建分支，保留当时的上下文继续探索。';}
function renderApprovals(pane=null){
  const contextId=pane?.cardId||selectedCard,contextThread=card(contextId)?.threadId;
  const c=card(contextId),data=approvals.filter(a=>ownedRequest(a,c)),state=live[contextThread],nativeWaiting=nativeWaitingFor(c,state,desktopAvailable),box=pane?.root||$('approval'),signature=JSON.stringify([contextId,contextThread,data,nativeWaiting,state?.awaitingInput,state?.waitingQuestions]);if(box.dataset.signature===signature)return;box.dataset.signature=signature;box.hidden=!data.length&&!nativeWaiting;
  const publicInput=nativeWaiting&&!state.awaitingApproval?(state.waitingQuestions||[]).map(q=>'<p>'+esc(q.title)+'</p>'+(q.options.length?'<ul>'+q.options.map(o=>'<li>'+esc(o)+'</li>').join('')+'</ul>':'')).join(''):'';
  const question=q=>{
    const options=q.options?.length?'<select class="field" data-question="'+esc(q.id)+'"><option value="">请选择</option>'+q.options.map(o=>'<option value="'+esc(o.label)+'">'+esc(o.label)+(o.description?' — '+esc(o.description):'')+'</option>').join('')+'</select>':'';
    return '<label>'+esc(q.question)+options+'<textarea class="field" data-question="'+esc(q.id)+'" placeholder="'+(q.options?.length?'或输入补充内容':'输入你的回答')+'"></textarea></label>';
  };
  box.innerHTML=data.map(a=>{
    const input=a.method==='item/tool/requestUserInput',description=a.params.command||a.params.reason||a.params.reasoning;
    return '<div class="approval-card" data-key="'+esc(a.key)+'"><b>'+(input?'需要你的补充':'需要你的确认')+'</b>'+(description?'<pre>'+esc(description)+'</pre>':'')+(a.params.questions||[]).map(question).join('')+(input?'':'<button data-decision="decline">拒绝</button>')+'<button class="primary" data-decision="accept">'+(input?'提交回答':'允许这一次')+'</button></div>';
  }).join('')+(!data.length&&nativeWaiting?'<div class="approval-card" role="status"><b>'+esc(nativeWaiting)+'</b>'+publicInput+'<div>'+(state.awaitingApproval?'请在 Codex 查看操作内容并决定是否允许。':'原聊天正在等待输入，请在 Codex 回答当前问题。')+'</div><button class="primary" data-open-pending>打开 Codex 原会话 ↗</button></div>':'');
  box.querySelector('[data-open-pending]')?.addEventListener('click',guarded(()=>openNative(contextId)));
}
function startDraft(kind='new',sourceId=null,text='',position=null){
  const c=card(sourceId);
  if(kind==='continue'&&!c){toast('找不到当前聊天，请刷新地图后重试');return;}
  if(kind==='branch'&&!c?.turnId&&c?.kind!=='file'){toast('先完成第一轮问答，再创建分支');return;}
  const nearby=c?nearbyChildPosition(c,allCards,kind):{x:86,y:82};
  if(!c&&!position)while(allCards.some(n=>!n.draft&&Math.abs(n.x-nearby.x)<CARD_WIDTH+18&&Math.abs(n.y-nearby.y)<CARD_HEIGHT+18))nearby.y+=STEP_Y;
  const {x,y}=nextDraftPosition(position||nearby,drafts.values());
  const owner=c?cardFrameStyle(c,board.frames).frameId:position?frameAt({x,y,width:CARD_WIDTH,height:CARD_WIDTH},board.frames):frameUI?.current()?.id??null;
  let fusedSources=null;
  if(c?.fusionMembers){
    if(c.fusionCards.length!==c.fusionMembers.length){toast('正在读取融合来源，请稍后追问');for(const m of c.fusionMembers)queueOverview(m.id);return;}
    const latest=new Map();
    for(const v of chronological(c.fusionCards))latest.set(v.threadId,{id:v.threadId,turnId:v.turnId,pageCursor:v.pageCursor});
    fusedSources=[...latest.values()];if(fusedSources.length>1)kind='merge';
  }
  if(kind==='continue'&&!text&&c?.turnId&&!c.kind&&thread(c.threadId)?.contextMode!=='selected'){
    const notes=notePrompt(c,board.cardViews);
    text=notes.text;
    if(notes.truncated)toast('笔记较长，仅带入前 3000 字，发送前请核对');
  }
  const merged=fusedSources?.length>1?{mergeSources:fusedSources,sourceTitles:c.fusionCards.map(v=>v.title),fusionOrigin:{id:c.threadId,turnId:c.turnId}}:{};
  saveComposer();
  const draft={kind,frameId:owner,...(c?.kind==='file'?{fileOrigin:documentUI?.reference(c.id)||{id:c.id,page:read('document-page:'+activeProject+':'+c.id,0)}}:{}),
    ...merged,requestId:crypto.randomUUID(),sourceId,threadId:fusedSources?.length===1?fusedSources[0].id:c?.threadId,
    turnId:fusedSources?.length===1?fusedSources[0].turnId:c?.turnId,pageCursor:c?.pageCursor,text,width:CARD_WIDTH,height:CARD_WIDTH,x,y};
  const id=draftId(draft);
  drafts.set(id,draft);persistDraft();rebuild();
  requestAnimationFrame(()=>revealDraft(draft,true));
  return draft;
}

function mergeEditors(sourceId,targetId){
  const source=drafts.get(sourceId),target=drafts.get(targetId);
  let merged;
  try{merged=combineDrafts(source,target,id=>card(id)?.title);}
  catch(e){toast(e.message);return;}
  const id=draftId(merged);
  drafts.delete(sourceId);drafts.delete(targetId);drafts.set(id,merged);persistDraft();
  const initial=JSON.stringify(merged);
  toast('已合并为一张草稿，发送后新建合路聊天',()=>{
    if(drafts.get(id)!==merged||inFlight(merged)||uploading||JSON.stringify(merged)!==initial)return toast('草稿已变化，保留当前内容');
    drafts.delete(id);drafts.set(sourceId,source);drafts.set(targetId,target);persistDraft();rebuild();
  });
  requestAnimationFrame(()=>revealDraft(merged));
}
async function retryBranch(c){if(sending||!c?.retryRequestId)return;sending=true;renderRegion();try{const r=await api('retrySubmit',{requestId:c.retryRequestId});await refresh();await loadOverview(r.id,{force:true});const next=allCards.findLast(n=>n.threadId===r.id);if(next){await openDetail(next.id);locate(next.id);}toast('已重新交给 Codex 客户端执行');}finally{sending=false;renderRegion();}}
async function sendDraft(id){
  const draft=drafts.get(id);
  if(!draft||inFlight(draft))return;
  if(uploading){toast('请等待附件上传完成');return;}
  const submittedText=withReferences(draft);
  if(submittedText.length>4000){toast('问题和引用共 '+submittedText.length+' 字，最多 4000 字，请精简后发送');return;}
  if(!draft.text.trim()&&!draft.attachments?.length){toast('请先写下问题或添加附件');return;}
  draft.requestId??=crypto.randomUUID();
  delete draft.executionOptions;
  const reviseRejected=!!draft.failure;
  delete draft.failure;
  persistDraft();
  const snapshot={...draft,startedAt:Date.now()},scope=activeProject;
  outgoing.set(snapshot.requestId,{scope,snapshot});
  // Render before waiting even when an earlier frame update is still being written.
  const slot=card(id);
  if(slot)Object.assign(slot,cardSize(),{requestId:snapshot.requestId});
  renderRegion();drawEdges();
  let accepted=false,errorMessage='';
  try{
    const result=await api('submit',{
      kind:submissionKind(snapshot),
      ...(submissionKind(snapshot)==='branch'&&(snapshot.selective===true||snapshot.autoContext===true)?{selective:true,autoContext:snapshot.autoContext===true,crossContext:snapshot.crossContext===true}:{}),
      ...(submissionKind(snapshot)==='continue'&&snapshot.continueOptions?{continueOptions:snapshot.continueOptions}:{}),
      ...(snapshot.ordinaryTurn?{ordinaryTurn:snapshot.ordinaryTurn}:{}),
      ...(submissionKind(snapshot)!=='continue'&&snapshot.newChatOptions?{newChatOptions:snapshot.newChatOptions}:{}),
      ...(snapshot.fileOrigin?{fileOrigin:snapshot.fileOrigin}:{}),
      ...(snapshot.mergeSources?{mergeSources:snapshot.mergeSources,...(snapshot.fusionOrigin?{fusionOrigin:snapshot.fusionOrigin}:{})}:{}),
      id:snapshot.threadId,turnId:snapshot.turnId,text:submittedText,
      ...(snapshot.annotationRef?{annotationRef:snapshot.annotationRef}:{}),
      attachments:(snapshot.attachments||[]).map(f=>f.id),
      title:snapshot.kind==='continue'?undefined:snapshot.text.trim().slice(0,60),
      reviseRejected,requestId:snapshot.requestId,frameId:snapshot.frameId,x:snapshot.x,y:snapshot.y,...(snapshot.retryOf?{retryOf:snapshot.retryOf}:{})
    },scope);
    accepted=true;
    awaitAnswer(scope,snapshot,result);
    if(scope===activeProject&&result.contextMode)toast(result.contextMode==='selected'?'已创建独立新对话。可从原卡片再开完整支路':'已使用原生分支，完整继承');
    // A later read/expand failure must never restore a successfully submitted editor.
    removeDraft(id,scope);
    if(scope===activeProject&&snapshot.recoveryKey&&snapshot.recoveryKey!==snapshot.requestId)rememberFailure(snapshot.recoveryKey);
    if(scope!==activeProject)return;
    await refreshTask;
    if(scope!==activeProject)return;
    await refresh();
    if(scope!==activeProject)return;
    await loadOverview(result.id,{force:true,scope});
    if(scope!==activeProject)return;
    const entry=board.submissions?.[snapshot.requestId];
    const target=result.supplement?card(snapshot.sourceId):card(result.id+':turn:'+(entry?.turnId||'pending:'+snapshot.requestId));
    if(!result.contextMode&&target?.status!=='failed')toast(result.supplement?'已向原聊天补充问题，正在同步客户端':'已交给 Codex 客户端执行');
  }catch(e){
    errorMessage=accepted?'问题已发送，读取最新问答失败，请刷新地图':e.message;
    if(scope===activeProject)toast(errorMessage);
  }finally{
    if(!accepted){
      if(scope===activeProject&&drafts.get(id)===draft){
        draft.failure=errorMessage;persistDraft();
      }else{
        const saved=readDrafts(read('draft:'+scope,null));
        if(saved.has(id)){saved.get(id).failure=errorMessage;write('draft:'+scope,[...saved.values()]);}
      }
    }
    outgoing.delete(snapshot.requestId);
    rebuild();
    if(resizing||gesture||layoutSaving||frameUI?.busy())renderRegion();
    if(!accepted&&scope===activeProject&&!document.activeElement?.matches('textarea,input'))draftElement(id)?.querySelector('.draft-text')?.focus({preventScroll:true});
  }
}

let composerRequest=null;
async function send(){if(!selected||sending||uploading||!$('prompt').value.trim()&&!composerFiles.length)return;const id=selected,scope=activeProject,text=$('prompt').value;const attachmentIds=composerFiles.map(f=>f.id);if(!composerRequest||composerRequest.text!==text||composerRequest.id!==id||JSON.stringify(composerRequest.attachments)!==JSON.stringify(attachmentIds))composerRequest={id,text,attachments:attachmentIds,requestId:crypto.randomUUID()};sending=true;updateComposer();try{
    const source=card(selectedCard),position=source?nearbyChildPosition(source,allCards):{x:86,y:82};
    const frameId=source?cardFrameStyle(source,board.frames).frameId:null;
    const snapshot={kind:'continue',sourceId:selectedCard,threadId:id,turnId:source?.turnId,text,attachments:[...composerFiles],requestId:composerRequest.requestId,width:560,height:440,frameId,...position};
    const result=await api('submit',{kind:'continue',id,turnId:source?.turnId,text,attachments:attachmentIds,requestId:snapshot.requestId,frameId,...position},scope);
    awaitAnswer(scope,snapshot,result);
    if(scope!==activeProject)return;if(selected===id){$('prompt').value='';composerFiles=[];saveComposer();renderComposerFiles();}composerRequest=null;await loadOverview(id,{force:true});const target=allCards.findLast(c=>c.threadId===id);if(target&&!isThinking(target)&&selected===id){selectedCard=target.id;await loadHistory();}await refresh();}finally{sending=false;updateComposer();rebuild();}}

async function deleteCard(id){
  const c=card(id);
  if(!c||archiveContext)return;
  const scope=activeProject,resource=['file','website'].includes(c.kind);
  const context=archiveContext={locked:false};
  let preview,committed=false,submitted=false;
  try{
    const target={id:c.threadId,turnId:c.turnId};
    const plan=resource?{cardCount:1,threadIds:[c.threadId]}:await api('archivePlan',target,scope);
    if(activeProject!==scope||!card(id)||gesture||resizing)return;
    const threads=new Set(plan.threadIds);
    const ids=new Set(allCards.filter(a=>!a.draft&&threads.has(a.threadId)).map(a=>a.id));
    const count=plan.cardCount??ids.size;
    context.locked=true;
    preview=archivePreview({graph,ids,count,resource,chats:threads.size,view:visibleCanvas(),zoom:camera.zoom,
      quiet:preferences.motion==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches});
    if(!await preview.decision)return;
    submitted=true;
    const capture=preview.capture().catch(()=>null);
    const result=resource?await api('cardView',{id:c.threadId,hidden:true},scope):
      await api('archiveChat',{...target,threadIds:plan.threadIds,fingerprint:plan.fingerprint,confirmed:true},scope);
    committed=true;
    try{await preview.play(await capture);}catch(error){console.warn('归档动效已跳过',error);}
    context.undo=async()=>{
      if(resource)await api('cardView',{id:c.threadId,hidden:false},scope);
      else await api('restoreChat',{removalId:result.removalId},scope);
      if(activeProject===scope)await refresh();
    };
    context.count=count;
    if(activeProject===scope){
      readerStack=readerStack.filter(r=>!ids.has(r.cardId)&&!threads.has(r.threadId));
      if(ids.has(selectedCard)||threads.has(selected))closeDetail();
      else renderReaderDeck();
    }
  }finally{
    context.locked=false;
    try{
      if(submitted&&activeProject===scope){
        if(refreshTask)await refreshTask;
        await refresh();
      }
      if(!submitted&&preview&&activeProject===scope)rebuild();
      await preview?.restore();
    }finally{
      preview?.destroy();
      archiveContext=null;
      if(committed)toast('已归档 '+context.count+' 张卡片',context.undo);
    }
  }
}
async function openNative(id,root){
  const c=card(id);
  if(!c)return;
  const top=root?.getBoundingClientRect().top||0;
  const y=top+(root?.clientHeight||0)*.35;
  const sections=[...root?.querySelectorAll('.turn-detail[data-turn]')||[]];
  const visible=sections.findLast(s=>s.getBoundingClientRect().top<=y)||sections[0];
  const source=visible?.dataset.sourceCard?.split(':turn:')[0];
  const threadId=source||c.threadId;
  const bubbles=[...visible?.querySelectorAll('.message.user .question-bubble .rich-text')||[]];
  const bubble=bubbles.findLast(el=>el.getBoundingClientRect().top<=y)||bubbles[0];
  const question=(bubble?.innerText||c.question||'').split(/\r?\n/).map(s=>s.trim()).sort((a,b)=>b.length-a.length)[0].slice(0,160);
  if(!desktopAvailable&&!window.talkmapDesktop)return toast('请先连接 Codex');
  const result=await api('desktopOpen',{id:threadId,turnId:visible?.dataset.turn||c.turnId,question});
  if(question&&!result.located)toast('已打开聊天，未能自动定位。可在 Codex 按 Ctrl+F 查找',async()=>{
    await navigator.clipboard.writeText(question);toast('已复制问题片段');
  },'复制问题');
  else toast(result.located?'已定位到当前提问':'已打开 Codex 聊天');
}

function chooseFollowup(id,anchor){
  const c=card(id);if(!c)return;
  if(c.kind==='file'||!c.turnId||c.status==='inProgress'||(c.latest&&live[c.threadId]?.status==='active')||
     (c.fusionMembers&&new Set(c.fusionMembers.map(v=>v.id)).size>1))return startDraft('continue',id);
  if(c.hasMain)return startDraft('branch',id);
  const menu=document.createElement('div'),project=activeProject;
  menu.className='followup-picker';menu.popover='auto';
  menu.innerHTML='<button data-route="continue"><b>主路追问</b><small>继续当前对话</small></button><button data-route="branch"><b>支路追问</b><small>从这里另开对话</small></button>';
  document.body.append(menu);
  anchor.setAttribute('aria-expanded','true');
  const tidy=()=>{anchor.removeAttribute('aria-expanded');menu.remove();};
  menu.ontoggle=()=>{if(!menu.matches(':popover-open'))tidy();};
  menu.onclick=e=>{
    const route=e.target.closest('button')?.dataset.route;if(!route)return;
    menu.hidePopover();tidy();if(activeProject===project)startDraft(route,id);
  };
  menu.showPopover();
  const rect=anchor.getBoundingClientRect(),h=menu.offsetHeight;
  const x=rect.right+8+menu.offsetWidth<=innerWidth?rect.right+8:rect.left-menu.offsetWidth-8;
  menu.style.left=Math.max(8,x)+'px';
  menu.style.top=Math.max(8,Math.min(innerHeight-h-8,rect.top+(rect.height-h)/2))+'px';
  menu.querySelector('button').focus({preventScroll:true});
}
function renderLibrary(){const q=$('library-search').value.toLowerCase();$('library-list').innerHTML=libraryData.filter(n=>(n.title+' '+n.cwd).toLowerCase().includes(q)).map(n=>`<div class="library-row"><div><strong>${esc(n.title)}</strong><small>${esc(n.cwd)}</small></div><button class="secondary" data-import="${esc(n.id)}" ${thread(n.id)?'disabled':''}>${thread(n.id)?'已加入':'加入地图'}</button></div>`).join('')||'<p class="loading">没有找到匹配的聊天</p>';$('library-more').hidden=!libraryCursor;}
async function openLibrary(){const scope=activeProject;$('library').showModal();$('library-list').innerHTML='<p class="loading">正在读取当前项目的聊天…</p>';const r=await api('threads');if(scope!==activeProject)return;libraryData=r.data;libraryCursor=r.nextCursor;renderLibrary();}
function showVisualization(source,path){if(path||/^\/visual\/[a-f0-9]{48}$/.test(source||'')){$('visualization-dialog').showModal();visualPreviews.loadFrame($('visualization-preview'),{url:source||'',path:path||''});}}
$('visualization-dialog').addEventListener('close',()=>visualPreviews?.clearFrame($('visualization-preview')));
function showImage(source){imageWindows.open(source);}
const glowChoices=document.createElement('datalist');
glowChoices.id='glow-choices';
for(const hex of [DEFAULTS.topGlow,DEFAULTS.freeGlow,...Object.values(FRAME_COLORS)])glowChoices.append(new Option(hex,hex));
$('settings-dialog').append(glowChoices);
// Pick the more legible foreground for a custom highlighter in either theme.
function highlightInk(hex){
  const linear=hex.slice(1).match(/../g).map(channel=>{
    const value=parseInt(channel,16)/255;
    return value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
  });
  return .2126*linear[0]+.7152*linear[1]+.0722*linear[2]>.179?'#000000':'#ffffff';
}
function applyGlowColor(key,value){
  const color=/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():DEFAULTS[key];
  const style=document.documentElement.style;
  if(key==='topGlow'){
    style.setProperty('--top-glow',color);
    const ink=highlightInk(color);
    style.setProperty('--top-ink',ink);
    // Use a more legible shade of the same hue for small labels on pale backgrounds.
    style.setProperty('--accent-type',ink==='#000000'
      ?'light-dark(color-mix(in srgb,var(--top-glow) 51%,#171719),var(--top-glow))'
      :'light-dark(var(--top-glow),color-mix(in srgb,var(--top-glow) 48%,white))');
    style.setProperty('--top-halo',color);
  }else style.setProperty('--free-glow',color);
  $(key+'-value').textContent=color.toUpperCase();
}
for(const key of ['topGlow','freeGlow']){
  const input=document.querySelector('[data-pref="'+key+'"]');
  input.setAttribute('list',glowChoices.id);
  input.oninput=e=>applyGlowColor(key,e.target.value);
}
$('reset-glow').onclick=()=>{
  preferences.topGlow=DEFAULTS.topGlow;preferences.freeGlow=DEFAULTS.freeGlow;
  write('preferences',preferences);applyPreferences();
};
function applyHighlight(){applyGlowColor('topGlow',preferences.topGlow);applyGlowColor('freeGlow',preferences.freeGlow);const n=highlightBrightness(preferences.highlightBrightness);document.documentElement.style.setProperty('--highlight-strength',n);document.documentElement.style.setProperty('--highlight-mix',Math.min(95,n*55)+'%');const out=$('highlight-value');if(out)out.textContent=Math.round(n*100)+'%';}
function applyPreferences(){document.documentElement.dataset.htmlMode=preferences.htmlMode;applyHighlight();document.documentElement.dataset.outlineStyle=preferences.outlineStyle;document.documentElement.dataset.theme=preferences.theme;document.documentElement.dataset.canvasBackground=preferences.canvasBackground;document.documentElement.dataset.motion=preferences.motion;readerMotion?.clear();applyCamera();document.documentElement.dataset.readingSize=preferences.readingSize;document.querySelectorAll('[data-pref]').forEach(el=>el.value=preferences[el.dataset.pref]);$('send-shortcut').textContent=preferences.sendShortcut==='enter'?'Enter 发送 · Shift + Enter 换行':'Ctrl / ⌘ + Enter 发送';$('quick-phrases-setting').value=phrases.join('\n');}
function sendKey(e){return draftKeyAction(e)==='send';}
function setFocus(id){frameUI?.clear();focusThread=id;rebuild();}
frameUI=setupFrames({getGlowColors:()=>preferences,getBoard:()=>board,getProject:()=>activeProject,getCards:layoutCards,point,getZoom:()=>camera.zoom,getCamera:()=>camera,getAutoFit:()=>!drafts.size&&preferences.autoFitFrames!=='off',api,refresh,read,write,toast,isLayoutSaving:()=>layoutSaving,onSettled:()=>rebuild(),onPositions:cards=>{frameDragPositions=new Map(cards.map(c=>[c.id,c]));drawEdges();},onUndo:result=>{const draft=drafts.get("draft:"+result.clientUndo?.draftId);if(draft){draft.x=result.clientUndo.x;draft.y=result.clientUndo.y;persistDraft();}},onCarryCommit:cards=>{for(const moved of cards){const draft=drafts.get(moved.id);if(draft){draft.x=moved.x;draft.y=moved.y;persistDraft();}}},onFocus:frame=>{focusThread=null;rebuild();if(frame)fit([frame]);else fit([...graph.cards,...(board.frames||[]).filter(f=>!f.hidden)]);}});
$('project-select').onchange=guarded(e=>switchProject(e.target.value));
$('new-chat').onclick=guarded(async()=>{
  const button=$('new-chat'),label=button.querySelector('span'),previous=activeProject;
  if(!window.talkmapDesktop?.chooseProject)return toast('请在 TalkMap 桌面端新建项目');
  button.disabled=true;
  try{
    const status=await api('desktopStatus',{waitForStartup:true});
    if(status.offline)return toast('请退出离线模式，正常启动 TalkMap 后新建项目');
    if(!status.connected){$('reconnect-desktop').click();return;}
    const bridge=window.talkmapDesktop;
    label.textContent='等待 Codex 创建…';
    const {ids}=await api('desktopProjectList');
    const result=await bridge.createProject();
    let projectId;
    if(result==='timeout')return toast('创建等待已结束，请手动同步项目');
    if(result==='unsupported'){
      toast('此版本 Codex 未提供可用的创建菜单，改用文件夹选择');
      const cwd=await bridge.chooseProject();
      if(!cwd)return;
      label.textContent='正在同步项目…';
      ({projectId}=await api('desktopProjectAdd',{cwd}));
    }else{
      label.textContent='正在同步项目…';
      ({projectId}=await api('desktopProjectCreated',{ids}));
      if(!projectId)return toast('未检测到新项目，当前画布已保留');
    }
    if(previous!==activeProject&&activeProject!==projectId)return toast('已同步项目，请从项目列表切换');
    if(projectId===activeProject)await refresh();
    else await switchProject(projectId);
    await bridge.focusProject();
    toast('项目已打开，双击画布空白处即可提问');
  }finally{button.disabled=false;label.textContent='新建项目';}
});
async function syncNow(){if(refreshTask)await refreshTask;const result=await api('sync');await refresh();if(result.sync.mode!=='live')throw Error(result.sync.error||'客户端同步尚未完成，请检查桌面连接');for(const n of board.nodes)if(pages[n.id]?.error)queueOverview(n.id,true);toast('已与 Codex 客户端同步');}
$('toolbar-import').onclick=$('empty-import').onclick=$('import-chat').onclick=guarded(syncNow);
$('help').onclick=()=>$('help-dialog').showModal();$('settings').onclick=()=>{applyPreferences();$('settings-dialog').showModal();};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>$(b.dataset.close).close());
$('show-all').onclick=$('scope-all').onclick=()=>frameUI.focus(null);$('scope-focus').onclick=()=>{if(selected)setFocus(selected);else toast('先选择一张卡片或左侧会话');};
$('fit').onclick=$('fit-top').onclick=()=>frameUI.focus(frameUI.current()?.id||null);$('zoom-in').onclick=()=>zoom(camera.zoom*1.2);$('zoom-out').onclick=()=>zoom(camera.zoom/1.2);$('zoom-value').onclick=()=>zoom(1);
$('layout-reset').onclick=guarded(async()=>{if(drafts.size){toast('请先发送或取消草稿，再整理卡片');return;}if(layoutSaving||frameUI?.busy())return;layoutSaving=true;const button=$('layout-reset');button.disabled=true;try{const result=await api('layoutReset',{mode:$('layout-mode').value,autoFit:preferences.autoFitFrames!=='off',geometry:layoutCards().map(c=>({id:c.id,x:c.x,y:c.y}))});await refresh();await refresh();layoutSaving=false;rebuild();frameUI.focus(frameUI.current()?.id||null);toast(result.changed?'已应用排列方式，可按 Ctrl+Z 撤销':'已切换排列方式，保留当前卡片位置');}finally{button.disabled=false;layoutSaving=false;rebuild();}});
$('restore-cards').onclick=()=>{const list=$('restore-list');const native=(board.chatArchive||[]).filter(e=>e.archivedIds.length).map(e=>`<div class="library-row"><div><strong>${esc(e.title)}</strong><small>${e.archivedIds.length} 条 Codex 聊天 · 恢复后同步取消客户端归档</small></div><button class="secondary" data-restore-chat="${esc(e.removalId)}">恢复</button></div>`).join('');const legacy=Object.entries(board.cardViews||{}).filter(([,v])=>v.hidden).map(([key])=>{const [id,turnId]=key.split(':turn:');const title=pages[id]?.turns?.find(t=>t.id===turnId)?.question||thread(id)?.title||'问答卡片';return `<div class="library-row"><div><strong>${esc(title)}</strong><small>旧版收起的画布卡片</small></div><button class="secondary" data-restore-key="${esc(key)}">恢复</button></div>`;}).join('');list.innerHTML=native+legacy||'<p class="muted">没有在此地图归档的聊天。</p>';$('restore-dialog').showModal();};
$('restore-list').onclick=guarded(async e=>{const native=e.target.closest('[data-restore-chat]');if(native){native.disabled=true;try{await api('restoreChat',{removalId:native.dataset.restoreChat});await refresh();native.closest('.library-row').remove();toast('已在 Codex 恢复聊天');}catch(error){native.disabled=false;throw error;}return;}const b=e.target.closest('[data-restore-key]');if(!b)return;const [id,turnId]=b.dataset.restoreKey.split(':turn:');await api('cardView',{id,turnId,hidden:false});await refresh();b.closest('.library-row').remove();toast('已恢复到原位置');});
$('refresh-error').onclick=guarded(refresh);$('refresh-map').onclick=guarded(syncNow);
$('search').oninput=renderSidebar;$('library-search').oninput=renderLibrary;
$('library-more').onclick=guarded(async()=>{const r=await api('threads',{cursor:libraryCursor});libraryData.push(...r.data);libraryCursor=r.nextCursor;renderLibrary();});
$('library-list').onclick=guarded(async e=>{const b=e.target.closest('[data-import]');if(!b)return;b.disabled=true;await api('import',{id:b.dataset.import});await refresh();await loadOverview(b.dataset.import,{force:true});renderLibrary();toast('已加入地图');});
$('node-list').onclick=guarded(async e=>{const b=e.target.closest('[data-thread],[data-locate]');if(!b)return;if(b.dataset.locate){locate(b.dataset.locate);return;}setFocus(b.dataset.thread);const c=allCards.findLast(c=>c.threadId===b.dataset.thread);if(c)await openDetail(c.id,'all');});
$('close-detail').onclick=()=>closeDetail();$('reader-rails').onclick=guarded(async e=>{const close=e.target.closest('[data-close-reader]');if(close){closeDetail(close.dataset.closeReader);return;}const choose=e.target.closest('[data-select-reader]');if(choose)await openDetail(choose.dataset.selectReader);});$('detail-fork').onclick=()=>startDraft('branch',selectedCard);$('detail-delete').onclick=guarded(()=>deleteCard(selectedCard));
$('detail-turn').onclick=guarded(()=>openDetail(selectedCard,'turn'));$('detail-all').onclick=guarded(()=>openDetail(selectedCard,'all'));$('detail-locate').onclick=()=>locate(selectedCard);
$('load-earlier').onclick=guarded(async()=>{const ids=focusThread?[focusThread]:board.nodes.map(n=>n.id);for(const id of ids)if(pages[id]?.nextCursor)await loadOverview(id,{older:true});if(!ids.some(id=>pages[id]?.nextCursor))toast('已显示当前范围的全部问答');});
$('cards').onclick=guarded(async e=>{if(ignoreClick||e.target.closest('.card-title-editor,.card-resize,[data-attach],[data-remove-attachment],[data-preview-attachment]'))return;const el=e.target.closest('.card');if(!el)return;const id=el.dataset.id,action=e.target.closest('[data-action]')?.dataset.action,phrase=e.target.closest('[data-phrase]');
  const draft=drafts.get(id);
  const selection=window.getSelection();if(!action&&!phrase&&selection&&!selection.isCollapsed&&el.contains(selection.anchorNode))return;
  if(phrase){const area=el.querySelector('.draft-text'),p=phrase.dataset.phrase;area.setRangeText(p,area.selectionStart,area.selectionEnd,'end');draft.text=area.value;persistDraft();area.focus();return;}
  if(action==='lift'){await toggleLift(id);return;}
  if(action==='remove-tile'){await api('removeTile',{id});await refresh();return;}
  if(action==='discard-draft'&&draft){
    if(inFlight(draft))return;
    if(draft.recoveryKey)rememberFailure(draft.recoveryKey);
    if(draft.retryOf)rememberFailure(draft.retryOf);
    if(draft.failure)rememberFailure(draft.requestId);
    drafts.delete(id);el.remove();persistDraft();rebuild();return;
  }
  if(action==='send-draft'){await sendDraft(id);return;}
  if(draft)return;
  if(action==='split'){await api('splitFusion',{id:card(id).threadId,turnId:card(id).turnId});await refresh();if(selectedCard===id)await loadHistory();return;}if(action==='edit-phrases'){$('settings-dialog').showModal();return;}
  const record=e.target.closest('[data-record]');if(record)return readingDesk.visitRecord(id,record.dataset.record);
  if(action==='edit-phrases'){$('settings-dialog').showModal();return;}if(action==='favorite'){const c=card(id);if(cardUnread(c))await openDetail(id);else await toggleFavorite(c);return;}if(action==='retry-submit'){await retryBranch(card(id));return;}if(action==='continue')chooseFollowup(id,e.target.closest('button'));else if(action==='archive'){await deleteCard(id);}else if(action==='native'){if(desktopAvailable){e.preventDefault();await openNative(id);}return;}else if(e.target.closest('[data-zoom-visual]'))showVisualization(e.target.closest('[data-zoom-visual]').dataset.zoomVisual,e.target.closest('[data-zoom-visual]').dataset.visualPath);else if(e.target.closest('[data-zoom-image]')){e.preventDefault();showImage(e.target.closest('[data-zoom-image]'));}else if(!e.target.closest('.port,a,input,textarea'))await openDetail(id);
});
$('cards').oninput=e=>{const draft=drafts.get(e.target.closest('.card')?.dataset.id);if(!draft)return;if(e.target.matches('.draft-text'))draft.text=e.target.value;if(e.target.matches('.draft-title'))draft.name=e.target.value;persistDraft();};
$('cards').onkeydown=e=>{const id=e.target.closest('.card')?.dataset.id,draft=drafts.get(id);if(e.target.matches('.draft-text')&&draftKeyAction(e)==='newline'){e.preventDefault();e.target.setRangeText('\n',e.target.selectionStart,e.target.selectionEnd,'end');draft.text=e.target.value;persistDraft();return;}if(e.key==='F2'&&e.target.closest('.card:not(.draft-card)')){e.preventDefault();editCardTitle(e.target.closest('.card'));return;}if(e.target.matches('.draft-text')&&sendKey(e)){e.preventDefault();guarded(()=>sendDraft(id))();}else if(e.key==='Enter'&&e.target.matches('.card:not(.draft-card)'))guarded(()=>openDetail(e.target.dataset.id))();};
$('cards').ondblclick=e=>{if(e.target.closest('.card-title-text')){e.stopPropagation();editCardTitle(e.target.closest('.card'));}};
document.addEventListener('click',guarded(async e=>{if(!e.target.closest('[data-reader-root]'))return;const split=e.target.closest('[data-split-source]');if(split){const c=card(selectedCard),[id,turnId]=split.dataset.splitSource.split(':turn:');await api('splitFusion',{id:c.threadId,turnId:c.turnId,member:{id,turnId}});await refresh();await refresh();await loadOverview(id,{force:true});await openDetail(id+':turn:'+turnId);return;}if(e.target.closest('[data-copy-latex],.mermaid-preview'))return;const visual=e.target.closest('[data-zoom-visual]');if(visual){showVisualization(visual.dataset.zoomVisual,visual.dataset.visualPath);return;}const image=e.target.closest('[data-zoom-image]');if(image){e.preventDefault();showImage(image);return;}const fork=e.target.closest('[data-fork-turn]');if(fork){const c=allCards.find(c=>c.threadId===selected&&c.turnId===fork.dataset.forkTurn);if(!c){toast('请先在画布中加载更早问答，再从对应卡片分支');return;}startDraft('branch',c.id);}}));
let noteTimer;$('messages').oninput=e=>{if(e.target.id!=='note')return;const id=selected,scope=activeProject,value=e.target.value;if(thread(id))thread(id).note=value;clearTimeout(noteTimer);noteTimer=setTimeout(()=>api('note',{id,note:value},scope).catch(err=>toast('笔记保存失败：'+err.message)),450);};
$('prompt').oninput=saveComposer;$('prompt').onkeydown=e=>{if(sendKey(e)){e.preventDefault();guarded(send)();}};$('send').onclick=guarded(send);$('stop').onclick=guarded(async()=>{const r=await api('stop',{id:selected});toast(r.native?'已提交停止请求':'已请求停止');});
$('rename').onclick=guarded(async()=>{const title=window.prompt('修改会话在地图中的名称',thread(selected).title);if(!title?.trim())return;await api('rename',{id:selected,title});await refresh();});
$('detail-native').onclick=guarded(async()=>{const c=card(selectedCard);if(c?.kind==='file'){await api('resourceReveal',{id:c.id});return;}if(c?.kind==='website'){window.open(c.url,'_blank','noopener,noreferrer');return;}await openNative(selectedCard,$('messages'));});
async function handleApproval(e){const b=e.target.closest('[data-decision]');if(!b||b.disabled)return;const a=b.closest('[data-key]'),answers={};a.querySelectorAll('[data-question]').forEach(input=>{if(input.value.trim())answers[input.dataset.question]={answers:[input.value]};});if(b.dataset.decision==='accept'&&a.querySelector('[data-question]')&&[...a.querySelectorAll('[data-question]')].some(input=>!answers[input.dataset.question])){toast('请回答每个问题后提交');return;}const buttons=a.querySelectorAll('[data-decision]');for(const button of buttons)button.disabled=true;try{await api('answer',{key:a.dataset.key,decision:b.dataset.decision,...(Object.keys(answers).length?{answers}:{})});await refresh();}finally{for(const button of buttons)button.disabled=false;}}
$('approval').onclick=guarded(handleApproval);
$('add-project').onclick=guarded(syncNow);$('project-form').onsubmit=async e=>{e.preventDefault();e.submitter.disabled=true;try{const r=await api('projectAdd',{name:$('project-name').value,cwd:$('project-cwd').value});$('project-dialog').close();await switchProject(r.projectId);}catch(err){$('project-error').textContent=err.message;}finally{e.submitter.disabled=false;}};
$('export').onclick=()=>{const blob=new Blob([JSON.stringify({project:projects.find(p=>p.id===activeProject),board},null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=(projects.find(p=>p.id===activeProject)?.name||'项目')+'-会话地图.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
document.querySelectorAll('[data-pref]').forEach(el=>el.onchange=()=>{preferences[el.dataset.pref]=el.value;write('preferences',preferences);applyPreferences();if(el.dataset.pref==='htmlMode')window.dispatchEvent(new Event('preview-mode'));if(el.dataset.pref==='autoFitFrames')frameUI?.scheduleFit(true);});
$('quick-phrases-setting').onchange=e=>{phrases=[...new Set(e.target.value.split('\n').map(p=>p.trim().slice(0,16)).filter(Boolean))].slice(0,12);write('phrases',phrases);applyPreferences();renderRegion();};
document.querySelector('[data-pref=highlightBrightness]').oninput=e=>{preferences.highlightBrightness=highlightBrightness(e.target.value);write('preferences',preferences);applyHighlight();};
$('reset-settings').onclick=()=>{preferences={...DEFAULTS};phrases=[...DEFAULT_PHRASES];write('preferences',preferences);write('phrases',phrases);applyPreferences();renderRegion();toast('已恢复默认偏好，地图和草稿保留');};
$('edges').onclick=guarded(async e=>{const p=e.target.closest('[data-edge]');if(p){await api('disconnect',{id:p.dataset.edge});await refresh();}});
$('viewport').addEventListener('pointerdown',e=>{if(layoutSaving||e.target.closest('.outgoing-card'))return;if(![0,1].includes(e.button)||e.target.closest('button:not(.port),input,textarea,select,a,.zoom-tools'))return;const el=e.target.closest('.card'),c=card(el?.dataset.id),start=point(e);
  if(e.button===1||spaceDown||panTool)gesture={type:'pan',x:camera.x,y:camera.y};else if(e.target.closest('.port'))return;else if(e.target.closest('.card-head,.card-grip,.resource-tile,.glass-wait .wait-label'))gesture={type:'card',free:c.draft||isLifted(c.id),id:c.id,x:c.x,y:c.y,layoutFrames:(board.frames||[]).map(f=>({...f})),layoutCards:layoutCards().map(v=>({...v}))};else if(!el&&!e.target.closest('.edge-path'))gesture={type:'pan',x:camera.x,y:camera.y};else return;
  if(gesture.type==='card'&&!gesture.free)frameUI?.beginPush(gesture.id);Object.assign(gesture,{start,screen:{x:e.clientX,y:e.clientY},pointerId:e.pointerId,moved:false});if(gesture.type!=='card')$('viewport').setPointerCapture(e.pointerId);e.preventDefault();
});
$('viewport').addEventListener('pointermove',e=>{if(!gesture)return;const g=gesture,dx=e.clientX-g.screen.x,dy=e.clientY-g.screen.y;if(!g.moved&&Math.hypot(dx,dy)<5)return;if(!g.moved&&g.type==='card')$('viewport').setPointerCapture(g.pointerId);g.moved=true;$('viewport').classList.add('dragging');if(g.type==='pan'){camera.x=g.x+dx;camera.y=g.y+dy;applyCamera();}else if(g.type==='card'){const c=card(g.id);if(!c)return;c.x=g.x+dx/camera.zoom;c.y=g.y+dy/camera.zoom;const el=[...$('cards').children].find(el=>el.dataset.id===c.id);if(el){el.classList.remove('layout-yield');el.style.left=c.x+'px';el.style.top=c.y+'px';}if(g.free){
      const target=c.draft&&!uploading?draftDropTarget(c,graph.cards,inFlight):null;
      g.targetId=target?.id;
      for(const el of $('cards').children){
        el.classList.toggle('fusion-target',el.dataset.id===g.targetId);
        if(el.dataset.id===g.targetId)el.dataset.fusionLabel='松开合路追问';
        if(el.dataset.id===c.id)el.classList.add('dragging-editor');
      }
      drawEdges();return;
    }frameUI?.preview(expandCardFrames(g.layoutFrames||[],{...c,framePath:entryPath(c,g.layoutFrames)},c),c.id);const target=fusionTarget(c);g.targetId=target?.id;for(const el of $('cards').children){el.classList.toggle('fusion-target',el.dataset.id===g.targetId);if(el.dataset.id===g.targetId)el.dataset.fusionLabel=new Set([...fusionSources(c),...fusionSources(target)].map(v=>v.id)).size>1?'松开跨主路融合':'松开融合';}drawEdges();}});
async function finishGesture(e,cancel=false){if(!gesture)return;const g=gesture;gesture=null;for(const el of $('cards').children)el.classList.remove('merge-target','fusion-target','dragging-editor');$('viewport').classList.remove('dragging');if($('viewport').hasPointerCapture(g.pointerId))$('viewport').releasePointerCapture(g.pointerId);ignoreClick=g.moved||g.type==='port';setTimeout(()=>ignoreClick=false,120);
  if(g.type==='card'&&g.moved)layoutSaving=true;try{if(cancel){frameUI?.endPush(true);if(g.type==='pan'){camera.x=g.x;camera.y=g.y;applyCamera();}else if(g.type==='card'){const c=card(g.id);if(c){c.x=g.x;c.y=g.y;}}rebuild();return;}
  if(g.type==='pan'&&g.moved)saveCamera();if(g.type==='card'&&g.moved){const c=card(g.id),target=g.free?null:fusionTarget(c);if(target){frameUI?.endPush(true);c.x=g.x;c.y=g.y;const result=await api('fuseCards',{target:{id:target.threadId,turnId:target.turnId,pageCursor:target.pageCursor},source:{id:c.threadId,turnId:c.turnId,pageCursor:c.pageCursor}});const ids=new Set([...fusionSources(c),...fusionSources(target)].map(fusionKey));readerStack=readerStack.filter(r=>!ids.has(r.cardId));await refresh();await openDetail(result.id);toast(new Set([...fusionSources(c),...fusionSources(target)].map(v=>v.id)).size>1?'已跨主路融合；发送追问或支路问题前可拆分':'已融合；卡片底部可拆分');return;}if(c.draft){
      const draft=drafts.get(c.id);if(!draft||inFlight(draft))return;
      const drop=!uploading&&draftDropTarget(c,graph.cards,inFlight);
      if(drop){mergeEditors(c.id,drop.id);return;}
      draft.x=c.x;draft.y=c.y;draft.frameId=frameAt(c,g.layoutFrames);persistDraft();
    }
    else if(g.free){
      await api('layoutEdit',{geometry:[{id:c.id,x:g.x,y:g.y}],positions:[{id:c.threadId,turnId:c.turnId,x:c.x,y:c.y,reassign:true}]});
      await refreshTask;await refresh();
    }else{
      const path=entryPath(c,g.layoutFrames),entering=path.at(-1)!==c.framePath?.at(-1);
      const moved={...c,framePath:path},base=g.layoutCards.map(v=>v.id===c.id?{...v,framePath:path}:v);
      const changes=expandCardFrames(g.layoutFrames,moved,moved);
      const plan=layoutWithAutoFit(g.layoutFrames,base,changes,[moved],preferences.autoFitFrames!=='off');
      const positions=plan.cards.map(v=>({id:v.threadId,turnId:v.turnId,x:v.x,y:v.y,...(entering&&v.id===c.id?{reassign:true}:{})}));
      await api('layoutEdit',{frames:plan.frames,positions,geometry:[{id:c.id,x:g.x,y:g.y}]});
      await refreshTask;await refresh();
    }}
  rebuild();}finally{layoutSaving=false;frameUI?.endPush();rebuild();}}
$('viewport').addEventListener('pointerup',guarded(finishGesture));$('viewport').addEventListener('pointercancel',guarded(e=>finishGesture(e,true)));window.addEventListener('blur',()=>{spaceDown=false;guarded(()=>finishGesture(null,true))();});
$('viewport').addEventListener('dblclick',e=>{if(!e.target.closest('.card,button,.edge-path,.canvas-frame'))startDraft('new',null,'',point(e));});
$('viewport').addEventListener('wheel',e=>{if(e.target.closest('.card-body,.draft-content,.glass-wait')&&!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const factor=e.deltaMode===1?16:e.deltaMode===2?$('viewport').clientHeight:1,dx=e.deltaX*factor,dy=e.deltaY*factor;if(e.ctrlKey||e.metaKey||preferences.wheelBehavior==='zoom'){const r=$('viewport').getBoundingClientRect(),speed={slow:.6,standard:1,fast:1.6}[preferences.zoomSpeed]||1;zoom(camera.zoom*Math.exp(-dy*.0015*speed),e.clientX-r.left,e.clientY-r.top);}else{camera.x-=e.shiftKey?dy:dx;camera.y-=e.shiftKey?dx:dy;applyCamera();saveCamera();}},{passive:false});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(document.querySelector('dialog[open],.model-drawer:not([inert])'))return;if(gesture){e.preventDefault();guarded(()=>finishGesture(null,true))();return;}if(!document.activeElement.matches('input,textarea')&&selected)closeDetail();return;}if(e.isComposing||e.ctrlKey||e.metaKey||e.altKey||document.activeElement.matches('input,textarea,[contenteditable="true"]')||document.querySelector('dialog[open]'))return;
  const key=e.key.toLowerCase();if(key===' '){spaceDown=true;e.preventDefault();}else if(key==='v'){panTool=false;$('viewport').classList.remove('pan-tool');}else if(key==='h'){panTool=true;$('viewport').classList.add('pan-tool');}else if(key==='+'||key==='=')zoom(camera.zoom*1.2);else if(key==='-')zoom(camera.zoom/1.2);else if(key==='0')zoom(1);else if(e.shiftKey&&e.code==='Digit1')fit();else if(e.shiftKey&&e.code==='Digit2'&&selectedCard)fit([card(selectedCard)]);else if(key==='f'&&selectedCard)locate(selectedCard);else if(key==='?')$('help-dialog').showModal();});
document.addEventListener('keyup',e=>{if(e.code==='Space')spaceDown=false;});
document.addEventListener('visibilitychange',()=>{clearTimeout(pollTimer);if(!document.hidden)poll();else if(window.talkmapDesktop)pollTimer=setTimeout(poll,15000);});
$('reconnect-desktop').onclick=guarded(async()=>{const button=$('reconnect-desktop');button.disabled=true;button.textContent='正在连接…';try{const result=await api('connectDesktop',{launch:true});if(!result.available)throw Error(result.reason||'Codex 尚未准备好，请稍后重试');await refresh();toast('已连接 Codex 客户端');}finally{button.disabled=false;button.textContent='启动 / 重连 Codex';}});
async function toggleFavorite(c){
  if(!c)return;
  const favorite=!c.favorite;
  await api('cardView',{id:c.threadId,turnId:c.turnId,favorite});
  await refreshTask;await refresh();
  toast(favorite?'已加入左栏收藏':'已取消收藏，书签和笔记仍保留在详情中');
}
function editCardTitle(el){if(!el||el.querySelector('.card-title-editor'))return;const detail=el.id==='detail',c=card(detail?selectedCard:el.dataset.id),scope=activeProject,title=detail?$('detail-title'):el.querySelector('h3');if(!c||c.draft)return;const editor=document.createElement('textarea');editor.className='card-title-editor'+(detail?' detail-title-editor':'');editor.maxLength=6000;editor.setAttribute('aria-label','卡片标题或笔记');editor.setAttribute('title','Enter 保存 · Alt + Enter 换行 · Esc 取消');editor.value=c.title;title.hidden=true;title.before(editor);editor.focus();editor.select();let finished=false;
  const finish=async(cancel=false)=>{if(finished)return;finished=true;const value=editor.value;editor.remove();title.hidden=false;if(cancel||value===c.title)return;board.cardViews??={};const previous=board.cardViews[c.id]?.title;board.cardViews[c.id]={...board.cardViews[c.id],title:value};rebuild();try{if(c.kind==='image'){c.title=value;renderReaderDeck();return;}await api('cardView',{id:c.threadId,turnId:c.turnId,title:value},scope);if(activeProject===scope){board.cardViews[c.id]={...board.cardViews[c.id],title:value};rebuild();}}catch(e){if(activeProject===scope&&board.cardViews[c.id]?.title===value){board.cardViews[c.id].title=previous;rebuild();}toast('标题未保存：'+e.message);}};
  editor.addEventListener('blur',()=>finish());editor.addEventListener('keydown',e=>{e.stopPropagation();if(e.isComposing||e.keyCode===229)return;if(e.key==='Escape'){e.preventDefault();finish(true);}else if(e.key==='Enter'&&!e.altKey&&!e.shiftKey){e.preventDefault();finish();}});
}

$('detail-title').addEventListener('click',()=>{if(!referenceDragging)editCardTitle($('detail'));});
$('detail-title').addEventListener('keydown',e=>{if(['Enter','F2',' '].includes(e.key)){e.preventDefault();e.stopPropagation();editCardTitle($('detail'));}});

function readerKey(){const c=card(selectedCard);return 'reader-scroll:'+activeProject+':'+selectedCard+(c?.kind==='file'?':page:'+read('document-page:'+activeProject+':'+c.id,0):'');}
function saveReaderPosition(){if(card(selectedCard)?.kind==='file'){documentUI?.save();return;}if(selectedCard&&!$('detail').hidden)write(readerKey(),readerRestore?.key===readerKey()?readerRestore.top:$('messages').scrollTop);}
function restoreReaderPosition(){if(card(selectedCard)?.kind==='file')return;const state=readerRestore;if(!state)return;const box=$('messages');requestAnimationFrame(()=>{if(readerRestore!==state||readerKey()!==state.key)return;box.scrollTop=state.top;});for(const img of box.querySelectorAll('img'))if(!img.complete)img.addEventListener('load',()=>{if(readerRestore===state&&readerKey()===state.key)box.scrollTop=state.top;},{once:true});}
$('messages').addEventListener('scroll',()=>{if(!readerRestore)saveReaderPosition();});
for(const event of ['wheel','pointerdown','touchstart','keydown'])$('messages').addEventListener(event,()=>{readerRestore=null;},{passive:true});

function renderComposerFiles(){const box=$('composer-attachments'),html=attachmentMarkup(composerFiles,'detail');if(box.innerHTML!==html)box.innerHTML=html;}
async function saveCardSize(c){const scope=activeProject;if(c.draft){const draft=drafts.get(c.id);if(draft){draft.width=c.width;draft.height=c.height;persistDraft();}rebuild();return;}
  board.cardViews??={};board.cardViews[c.id]={...board.cardViews[c.id],width:c.width,height:c.height};renderRegion();drawEdges();
  await api('cardView',{id:c.threadId,turnId:c.turnId,width:c.width,height:c.height},scope);if(scope===activeProject)rebuild();
}
annotationsUI=setupAnnotations({onBookmark:(el,range,excerpt)=>readingDesk?.bookmark(el,range,excerpt),getContext:root=>{const selectedSource=card(root?.closest('#floating-reader')?floatingReader.id:selectedCard),c=card(root?.closest('[data-source-card]')?.dataset.sourceCard)||selectedSource;if(c?.kind==='file'){const page=Number(root?.closest('[data-document-page]')?.dataset.documentPage??read('document-page:'+activeProject+':'+c.id,0)),turnId='page:'+page,key=c.id+':turn:'+turnId;return {key:activeProject+':'+key,projectId:activeProject,cardId:key,threadId:c.id,turnId,annotations:board.cardViews?.[key]?.annotations||[]};}if(!c?.turnId)return null;return {key:activeProject+':'+c.id,projectId:activeProject,cardId:c.id,threadId:c.threadId,turnId:c.turnId,annotations:board.cardViews?.[c.id]?.annotations||[]};},save:async(context,records)=>{const written=records.some(a=>a.note.trim()&&a.note!==context.annotations.find(v=>v.id===a.id)?.note);
  const owner=fusionOwners.get(context.cardId)||(thread(context.threadId)?.kind==='file'?context.threadId:context.cardId);
  const collect=written&&!card(owner)?.favorite,previous=board;
  const result=await writeReading(context.projectId,context.cardId,{id:context.threadId,turnId:context.turnId,annotations:records},context.annotations);
  context.annotations=records;
  if(activeProject===context.projectId){
    if(collect&&!result.reading){const c=card(owner);if(c)await api('cardView',{id:c.threadId,turnId:c.turnId,favorite:true},context.projectId);}
    await refreshReading(context.projectId,context.cardId,result.reading?previous:null);
    if(written)toast(collect?'笔记已保存，卡片已收藏':'笔记已保存');
  }
},onError:message=>toast(message)});
setupResizing({getCard:card,getZoom:()=>camera.zoom,saveCard:saveCardSize,onChange:()=>{renderReaderDeck();scheduleRegion();},onGesture:value=>{resizing=value;},readWidth:()=>read('detail-width',420),saveWidth:value=>write('detail-width',value),onError:message=>toast(message)});
setupAttachments({token,getContext:(kind,target)=>{
  if(!activeProject)return null;const scope=activeProject;
  if(kind==='draft'){
    const id=target?.closest('.draft-card')?.dataset.id,value=drafts.get(id);
    if(!value)return null;
    value.attachments??=[];
    return {projectId:scope,files:value.attachments,locked:inFlight(value),save:()=>{
      if(activeProject===scope&&drafts.get(id)===value){persistDraft();renderRegion();return;}
      const saved=readDrafts(read('draft:'+scope,null));
      if(saved.has(id)){saved.get(id).attachments=value.attachments;write('draft:'+scope,[...saved.values()]);}
    }};
  }
  if(!selected)return null;const id=selected,files=composerFiles;return {projectId:scope,files,locked:sending,save:()=>{write('attachments-thread:'+id,files);if(activeProject===scope&&selected===id){renderComposerFiles();updateComposer();}}};
},onBusy:value=>{uploading=value;updateComposer();renderRegion();},onError:message=>toast(message),onPreview:showImage});
new ResizeObserver(()=>{renderReaderDeck();scheduleRegion();}).observe($('viewport'));

let chromeAnimations=[];
function setChromeState(change,{initial=false}={}){
  const desktopShell=document.body.classList.contains('desktop-shell'),before=$('viewport').getBoundingClientRect(),oldControl=!desktopShell&&document.body.classList.contains('topbar-collapsed')?$('chrome-restore'):document.querySelector('.breadcrumbs .chrome-controls'),oldRect=oldControl?.getBoundingClientRect(),activeId=document.activeElement?.id;
  for(const animation of chromeAnimations)animation.cancel();chromeAnimations=[];
  if(change.sidebar!==undefined)document.body.classList.toggle('sidebar-collapsed',change.sidebar);
  if(change.topbar!==undefined)document.body.classList.toggle('topbar-collapsed',change.topbar);
  const sidebarOpen=!document.body.classList.contains('sidebar-collapsed'),topbarOpen=!document.body.classList.contains('topbar-collapsed');$('chrome-restore').hidden=desktopShell||topbarOpen;
  for(const id of ['sidebar-toggle','chrome-sidebar']){const button=$(id),label=sidebarOpen?'隐藏项目栏':'展开项目栏';button.setAttribute('aria-expanded',String(sidebarOpen));button.setAttribute('aria-label',label);button.dataset.tip=label;button.classList.toggle('is-open',sidebarOpen);}
  for(const id of ['hide-topbar','show-topbar']){const button=$(id),label=desktopShell?(topbarOpen?'收起视角工具栏':'展开视角工具栏'):(topbarOpen?'收起顶部工具栏':'展开顶部工具栏');button.setAttribute('aria-expanded',String(topbarOpen));button.setAttribute('aria-label',label);button.dataset.tip=label;button.classList.toggle('is-open',topbarOpen);}
  if(!initial){if(change.sidebar!==undefined)write('sidebar-collapsed',change.sidebar);if(change.topbar!==undefined)write('topbar-collapsed',change.topbar);const after=$('viewport').getBoundingClientRect();camera=cameraAfterChrome(camera,before,after);applyCamera();saveCamera();
    const mode=motionMode(preferences.motion,matchMedia('(prefers-reduced-motion: reduce)').matches,graph.cards.length),control=desktopShell||topbarOpen?document.querySelector('.breadcrumbs .chrome-controls'):$('chrome-restore');
    const animate=(el,frames)=>{if(!el||!mode.duration||document.hidden)return;const animation=el.animate(frames,{duration:Math.min(220,mode.duration),easing:'cubic-bezier(.22,1,.36,1)'});chromeAnimations.push(animation);animation.finished.catch(()=>{}).finally(()=>{animation.cancel();chromeAnimations=chromeAnimations.filter(a=>a!==animation);});};
    if(control&&oldRect){const next=control.getBoundingClientRect();animate(control,[{transform:'translate('+(oldRect.left-next.left)+'px,'+(oldRect.top-next.top)+'px)',opacity:.8},{transform:'translate(0,0)',opacity:1}]);}
    if(change.sidebar===false)animate(document.querySelector('.sidebar'),[{transform:'translateX(-8px)',opacity:.55},{transform:'translateX(0)',opacity:1}]);
    if(change.topbar===false)animate($('workspace-header'),[{opacity:.55},{opacity:1}]);
    if(!desktopShell&&activeId==='hide-topbar'&&!topbarOpen)$('show-topbar').focus({preventScroll:true});else if(activeId==='show-topbar'&&topbarOpen)$('hide-topbar').focus({preventScroll:true});
  }
  renderReaderDeck();scheduleRegion();
}
function toggleSidebar(value){setChromeState({sidebar:value});}
function toggleTopbar(value){setChromeState({topbar:value});}
$('sidebar-toggle').onclick=()=>toggleSidebar(!document.body.classList.contains('sidebar-collapsed'));
function setupSidebarResize(){
  const sidebar=$('project-sidebar'),handle=document.createElement('div');
  handle.id='sidebar-resize';handle.setAttribute('role','separator');handle.tabIndex=0;
  handle.setAttribute('aria-label','调整项目栏宽度');handle.setAttribute('aria-orientation','vertical');
  handle.title='拖动调整侧栏宽度，双击恢复默认';sidebar.append(handle);
  let drag=null,preferred=read('sidebar-size',null);
  function resize(value){
    const max=Math.max(200,Math.min(620,Math.floor(innerWidth*.45)));
    const width=Math.min(max,Math.max(200,Math.round(value||238)));
    sidebar.style.width=value?width+'px':'';
    for(const [attr,n] of [['min',200],['max',max],['now',value?width:sidebar.offsetWidth]])handle.setAttribute('aria-value'+attr,n);
    return width;
  }
  function save(value){preferred=value;resize(value);write('sidebar-size',value);}
  handle.onpointerdown=e=>{
    if(e.button!==0)return;
    e.preventDefault();handle.setPointerCapture(e.pointerId);drag={x:e.clientX,width:sidebar.offsetWidth,id:e.pointerId};
  };
  handle.onpointermove=e=>{if(drag?.id===e.pointerId)resize(drag.width+e.clientX-drag.x);};
  handle.onpointerup=e=>{if(drag?.id===e.pointerId)save(sidebar.offsetWidth);};
  handle.onlostpointercapture=()=>{drag=null;resize(preferred);};
  handle.ondblclick=()=>save(null);
  handle.onkeydown=e=>{
    if(!['Home','ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();save(e.key==='Home'?null:resize(sidebar.offsetWidth+(e.key==='ArrowLeft'?-16:16)));
  };
  resize(preferred);window.addEventListener('resize',()=>resize(preferred));
}
setupSidebarResize();
$('rail-expand').onclick=()=>toggleSidebar(false);readerMotion=setupReaderMotion({getMode:()=>preferences.motion,getCardCount:()=>graph.cards.length});setupUsageUI({api});
// In the desktop window bar this button remains visible in both states.
$('hide-topbar').onclick=()=>toggleTopbar(!document.body.classList.contains('topbar-collapsed'));$('show-topbar').onclick=()=>toggleTopbar(false);$('chrome-sidebar').onclick=()=>toggleSidebar(!document.body.classList.contains('sidebar-collapsed'));
setChromeState({sidebar:read('sidebar-collapsed',false),topbar:read('topbar-collapsed',false)},{initial:true});

visualPreviews=setupVisualPreviews({api});
const detailRich=setupDetailRich({root:$('messages'),onCopy:toast,onLayout:restoreReaderPosition});
let readTimer;const acknowledged=new Set();
function scheduleRead(){clearTimeout(readTimer);const c=card(selectedCard);if(!c?.latest||c.status!=='completed'||document.hidden)return;const key=activeProject+':'+c.id;if(acknowledged.has(key))return;const scope=activeProject,id=c.id;
  readTimer=setTimeout(async()=>{if(document.hidden||activeProject!==scope||selectedCard!==id||$('detail').hidden||!$('messages').querySelector('.message.assistant'))return;try{const result=await api('markRead',{id:c.threadId,turnId:c.turnId},scope);if(result.read)acknowledged.add(key);}catch{/* Native connection can retry on the next visible read. */}},900);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleRead();});
$('messages').addEventListener('scroll',scheduleRead,{passive:true});
documentUI=setupDocuments({api,getProject:()=>activeProject,getCard:card,getSelected:()=>selectedCard,root:$('messages'),read,write,onPage:(id,page)=>write('document-page:'+activeProject+':'+id,page),onError:toast,hydrate:()=>{detailRich.hydrate();annotationsUI?.paint();}});
floatingReader=setupFloatingReader({api,getProject:()=>activeProject,getCard:card,getSurface:c=>cardFrameStyle(c,board.frames,frameUI?.current()).surface,onChange:()=>{renderReaderDeck();renderRegion();},read,write,renderNative:renderMessages,onAnnotations:()=>annotationsUI?.paint(),onApprovals:(c,root)=>renderApprovals({cardId:c.id,root}),onAnswer:guarded(handleApproval),onError:toast,onDock:floatDetail,onReturn:async c=>{const top=readerStack.at(-1);readerStack=returnedReaderStack(readerStack,c.id).map(r=>({...r,threadId:card(r.cardId)?.threadId,title:card(r.cardId)?.title}));if(!top)await openDetail(c.id);else renderReaderDeck();rebuild();},onNative:async (c,root)=>{if(c.kind==='file')await api('resourceReveal',{id:c.id});else if(c.kind==='website')window.open(c.url,'_blank','noopener,noreferrer');else await openNative(c.id,root);}});

const compare=setupCompare({
  getCard:card,locate,notify:toast,detail:()=>card(selectedCard),dock:guarded(floatDetail),
  openSource:guarded(id=>openDetail(id)),
  hydrate:root=>setupDetailRich({root,onCopy:toast}).hydrate()
});
function compareResource(c){
  const origin=c.textBlock?.sources?.[0];
  const key=origin?JSON.stringify([origin.cardId,origin.turnId,'文本',origin.index]):
    c.kind==='image'?'image:'+c.url:'detail:'+c.id;
  return compare.spawn(key,origin?.cardId||c.id,c.title,(root,scroll,head,signal)=>{
    if(c.kind==='image'){
      const image=document.createElement('img');image.src=c.url;image.alt=c.title;
      root.append(image);
    }else{
      root.dataset.readerRoot='';root.dataset.sourceCard=c.id;
      root.classList.add('messages');
      const rich=setupDetailRich({root,onCopy:toast});
      const docs=setupDocuments({api,getProject:()=>activeProject,getSelected:()=>c.id,
        root,read,write,signal,onPage:()=>{},onError:toast,hydrate:()=>rich.hydrate()});
      docs.show(c);
    }
  });
}
const compareParked=document.createElement('button');
compareParked.title='浮出对照';compareParked.setAttribute('aria-label','浮出对照');
compareParked.innerHTML=floatIcon;compareParked.className='compare-parked';
compareParked.onclick=()=>{
  if(floatingReader.card&&compareResource(floatingReader.card))
    $('floating-reader').querySelector('[data-floating-collapse]').click();
};
$('floating-reader').querySelector('[data-floating-collapse]').before(compareParked);
async function floatDetail(id){
  if(id!==selectedCard)return;
  const c=card(id);
  if(!c)return;
  const turns=historyTurns,top=$('messages').scrollTop;
  if(['image','file'].includes(c.kind)){
    if(compareResource(c)){closeDetail(id,true);compare.useFreeSpace();}
    return;
  }
  // Live questions keep their approval controls.
  if(c.kind||!turns||c.pending||c.status==='inProgress'||live[c.threadId]?.status==='active'||
     nativeWaitingFor(c,live[c.threadId],desktopAvailable,approvals)){
    saveComposer();closeDetail(id,true);
    await floatingReader.show(c,{turns,top});rebuild();return;
  }
  const opened=compare.spawn('detail:'+id,id,c.title,(root,scroll,head)=>{
    root.dataset.readerRoot='';root.classList.add('messages');
    const rich=setupDetailRich({root,onCopy:toast});
    const pane={root,rich,selected:c.threadId,selectedCard:id,historyTurns:turns,historyCursor:null,detailMode,historySignature:''};
    renderMessages(true,pane);
    root.querySelectorAll('[data-split-source]').forEach(b=>b.remove());
    scroll.scrollTop=top;
    const returnButton=document.createElement('button');
    returnButton.title='移回右侧';returnButton.textContent='→';
    returnButton.onclick=guarded(async()=>{await openDetail(id);if(selectedCard===id)head.lastChild.click();});
    head.insertBefore(returnButton,head.lastChild);
  });
  if(opened){closeDetail(id,true);compare.useFreeSpace();}
}
floatingReader.setTextDocuments(()=>board.documents||[]);
setupTextBlocks({project:()=>activeProject,api,refresh:readState,open:openDetail,lookup:card,notify:toast});
const floatButton=document.createElement('button');floatButton.className='icon-btn';floatButton.title='拖动标题到左侧边缘，或点击移到左侧浮窗';floatButton.setAttribute('aria-label','移到左侧浮窗');floatButton.dataset.moveLeft='';floatButton.innerHTML=floatIcon;floatButton.onclick=guarded(()=>floatDetail(selectedCard));$('detail').querySelector('.detail-head').append(floatButton);

async function openReadingRecord(id,stillRequested){
  const project=activeProject,threadId=id.split(':turn:')[0],seen=new Set();
  while(stillRequested()&&!card(id)&&project===activeProject&&thread(threadId)){
    const page=pages[threadId];
    if(page?.pending){await overviewQueue;await new Promise(resolve=>setTimeout(resolve,60));continue;}
    if(page&&!page.nextCursor||seen.has(page?.nextCursor))break;
    seen.add(page?.nextCursor);
    await loadOverview(threadId,{older:!!page,scope:project});
  }
  if(project!==activeProject)return;
  if(!stillRequested())return;
  if(!card(id))throw Error('这张卡片暂时无法读取，请检查对应会话是否已归档');
  if(selectedCard!==id||floatingReader.has(id))await openDetail(id);
  if(project!==activeProject)return;
  return floatingReader.id===id?$('floating-reader'):selectedCard===id?$('detail'):null;
}
readingDesk=setupReadingDesk({
  locateUnread,unreadCards,unreadPages,earlierUnread,
  getProject:()=>activeProject,getBoard:()=>board,getCards:()=>allCards,getCard:card,
  getLocation:c=>{
    const view=board.cardViews?.[c.id];
    const style=allCards.includes(c)?cardFrameStyle(c,board.frames):view?cardFrameStyle(bindFrameMembership(board,[{...view,id:c.id}])[0],board.frames):null;
    if(style?.frameName)return {frameId:style.frameId,name:style.frameName,color:style.color};
    return {name:projects.find(p=>p.id===activeProject)?.name||'当前项目',color:''};
  },
  current:left=>left?floatingReader.id:selectedCard,getDocument:left=>left?floatingReader.documents:documentUI,
  open:openReadingRecord,releaseScroll:left=>{if(!left)readerRestore=null;},toast,toggle:toggleFavorite,
  save:async(source,bookmark,annotations)=>{
    const project=activeProject,previous=board,at=source.indexOf(':turn:');
    if(at<1)throw Error('这张卡片暂时无法添加书签');
    const result=await writeReading(project,source,{id:source.slice(0,at),turnId:source.slice(at+6),bookmark,annotations},previous.cardViews?.[source]?.annotations);
    if(!result.reading)throw Error('请从托盘退出并重新打开 Talk Map 后再保存书签');
    await refreshReading(project,source,previous);
  }
});
setupFind({api,getBoard:()=>board,getCards:()=>allCards,getProject:()=>activeProject,
  open:openReadingRecord,release:()=>{readerRestore=null;},toast});
storageUI=setupStorage({api,getClientStats:()=>{const bytes=JSON.stringify({board,pages,historyTurns,live}).length*2+($('messages').innerHTML.length*2)+(floatingReader?.stats().bytes||0);const estimates=Object.fromEntries(projects.map(p=>[p.id,{bytes:JSON.stringify(p).length*2}]));estimates[activeProject]??={bytes:0};estimates[activeProject].bytes+=bytes;return {projects:estimates};},onLimit:()=>{},onError:toast,onDelete:async projectId=>{if(projectId===activeProject){compare.clear();floatingReader?.close();documentUI?.cancel();readerStack=[];selected=null;selectedCard=null;historyTurns=null;pages={};drafts=new Map();focusThread=null;write('draft:'+activeProject,null);write(recoveryKey(activeProject),{});write('handled-failures:'+activeProject,[]);$('detail').hidden=true;renderReaderDeck();}await refresh();}});$('storage-settings').onclick=()=>storageUI.open();
imageWindows=setupImageWindows({safeImage,onDock:(url,title,park)=>{
  let resource=imageResources.find(item=>item.projectId===activeProject&&item.url===url);
  if(!resource){
    const id='image:'+crypto.randomUUID();
    resource={id,projectId:activeProject,kind:'image',threadId:id,title,threadTitle:title,url};
    imageResources.push(resource);
  }
  if(park){
    if(readerStack.some(r=>r.cardId===resource.id))closeDetail(resource.id,true);
    floatingReader.park(resource);toast('图片已移至顶栏');
  }
  else {
    if(floatingReader.has(resource.id))floatingReader.unpark(resource.id);
    guarded(()=>openDetail(resource.id))();
  }
}});
$('document-import').onclick=()=>$('document-picker').click();
let importingDocuments=false,referenceDragging=false,openingReference=false;
function showWebsite(c){showWebsitePreview($('messages'),c);}
document.addEventListener('click',guarded(async e=>{if(!e.target.closest('[data-reader-root]'))return;const a=e.target.closest('a');if(a?.hasAttribute('download')&&/\.(?:xlsx|html?)$/i.test(a.download)&&/^\/api\/attachment\/[a-f0-9-]{36}$/.test(a.getAttribute('href'))){
  e.preventDefault();const scope=activeProject;
  const result=await api('documentAdd',{uploadId:a.getAttribute('href').split('/').pop(),readerOnly:true},scope);
  if(scope===activeProject){await refresh();if(scope===activeProject)await openDetail(result.id);}
  return;
}if(!a||a.hasAttribute('download')||a.classList.contains('website-open')||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;const value=a.dataset.resourceReference||a.getAttribute('href');if(!localReference(value)&&!webReference(value))return;e.preventDefault();e.stopPropagation();if(openingReference)return;const scope=activeProject;openingReference=true;try{toast('正在打开 '+(a.textContent||referenceLabel(value)));const r=await api('referenceOpen',{value,title:a.dataset.resourceTitle||a.textContent},scope);if(scope!==activeProject)return;if(r.kind==='directory'&&r.opened){toast('已打开文件夹');return;}await refresh();if(scope===activeProject)await openDetail(r.id);}finally{openingReference=false;}}));
$('detail-deck').addEventListener('dragstart',e=>{const title=e.target.closest('#detail-title,[data-select-reader]'),id=title?.dataset.selectReader||selectedCard,c=title&&card(id);if(!c){if(title)e.preventDefault();return;}referenceDragging=true;e.dataTransfer.effectAllowed='copyMove';e.dataTransfer.setData('application/x-talk-map-detail',JSON.stringify({projectId:activeProject,id:c.id}));if(!['file','website'].includes(c.kind))return;e.dataTransfer.setData('application/x-talk-map-resource',JSON.stringify({projectId:activeProject,id:c.id}));});
$('detail-deck').addEventListener('dragend',()=>{setTimeout(()=>{referenceDragging=false;},0);});
$('viewport').addEventListener('dragover',e=>{if(![...e.dataTransfer.types].includes('application/x-talk-map-resource'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';});
$('viewport').addEventListener('drop',guarded(async e=>{const raw=e.dataTransfer.getData('application/x-talk-map-resource');if(!raw)return;e.preventDefault();e.stopPropagation();const data=JSON.parse(raw),scope=activeProject;if(data.projectId!==scope||!thread(data.id))throw Error('请在资料所属项目内添加卡片');if(data.tile)return placeTile(data.id,scope,point(e));await api('resourcePlace',{id:data.id,...point(e)},scope);if(scope!==activeProject)return;await refresh();toast('资料卡片已加入画布；重复拖入会复用已有卡片');}));
async function importDocuments(files,position=null){if(importingDocuments){toast('资料正在导入，请稍候');return;}if(!activeProject)return;if(files.length>8)throw Error('每次最多导入 8 份资料');const scope=activeProject;importingDocuments=true;$('document-import').disabled=true;$('document-import').textContent='正在导入…';try{let last;for(const [index,file] of files.entries()){if(file.size>20*1024*1024)throw Error('单个文件最多 20 MB');toast('正在导入 '+file.name);const response=await fetch('/api/upload?projectId='+encodeURIComponent(scope)+'&name='+encodeURIComponent(file.name),{method:'POST',credentials:'same-origin',headers:{...(token?{Authorization:'Bearer '+token}:{})},body:file});const data=await response.json();if(!response.ok)throw Error(data.error);const at=position||{x:(80-camera.x)/camera.zoom,y:(80-camera.y)/camera.zoom};const result=await api('documentAdd',{uploadId:data.id,x:at.x+index*52,y:at.y+index*40},scope);last=result.id;if(scope!==activeProject)continue;await refresh();await openDetail(result.id);}if(scope===activeProject&&last){locate(last);toast('资料已加入画布，可从任意标注继续追问');}}finally{importingDocuments=false;$('document-import').disabled=false;$('document-import').innerHTML='<span aria-hidden="true">▤</span> 导入资料';}}
$('document-picker').onchange=guarded(async e=>{const files=[...e.target.files];e.target.value='';await importDocuments(files);});
$('viewport').addEventListener('dragover',e=>{if(e.target.closest('.draft-card,.composer')||![...e.dataTransfer.types].includes('Files'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';$('viewport').classList.add('document-drop-active');});
$('viewport').addEventListener('dragleave',e=>{if(!$('viewport').contains(e.relatedTarget))$('viewport').classList.remove('document-drop-active');});
$('viewport').addEventListener('drop',guarded(async e=>{$('viewport').classList.remove('document-drop-active');if(e.target.closest('.draft-card,.composer')||!e.dataTransfer.files.length)return;e.preventDefault();e.stopPropagation();await importDocuments([...e.dataTransfer.files],point(e));}));

function markCardRead(id=selectedCard,box=$('messages')){
  if(document.hidden||box.closest('.detail')?.hidden||box.closest('.left-collapsed')||!box.querySelector('.message.assistant'))return;
  const current=card(id);
  if(!current||!box.querySelector('.turn-detail'))return;
  for(const c of current.fusionCards||[current])markOneCardRead(c);
}
function markOneCardRead(c){
  const signature=signatureFor(c);if(!signature||alreadyRead(c,readValue(c)))return;
  const scope=activeProject,key=readKey(c);pendingReads.set(key,signature);
  renderRegion();renderSidebar();
  api('cardView',{id:c.threadId,turnId:c.turnId,readSignature:signature},scope).then(async()=>{
    await refreshTask;
    if(activeProject===scope){
      board.cardViews??={};(board.cardViews[c.id]??={}).readSignature=signature;
    }
  }).catch(e=>toast(e.message)).finally(()=>{
    if(pendingReads.get(key)===signature)pendingReads.delete(key);
    if(activeProject===scope){renderRegion();renderSidebar();}
  });
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return;markCardRead();
  if(floatingReader?.id)markCardRead(floatingReader.id,$('floating-reader').querySelector('[data-reader-root]'));
});
const accountPanel=$('account-panel');accountPanel.open=read('account-panel-open',false);accountPanel.addEventListener('toggle',()=>write('account-panel-open',accountPanel.open));
document.addEventListener('click',e=>{for(const menu of document.querySelectorAll('.workspace-menu[open],#account-panel[open]'))if(!menu.contains(e.target)||e.target.closest('.workspace-menu button'))menu.open=false;});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;const open=document.querySelector('.workspace-menu[open],#account-panel[open]');if(open){open.open=false;e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
applyPreferences();
if(window.talkmapDesktop){
  setupWelcome({version:desktopVersion,read,write});
  import('./desktop-ui.mjs').then(ui=>ui.firstConnection()).catch(()=>{});
}
await poll();


window.addEventListener('desktop-project',guarded(async e=>{if(e.detail.projectId===activeProject)await refresh();else await switchProject(e.detail.projectId);}));

function renderTile(el,c){
  if(!el){
    el=document.createElement('article');el.dataset.id=c.id;el.tabIndex=0;el.className='card resource-tile';
    el.innerHTML='<div class="tile-art"></div><span></span><button data-action="remove-tile" title="移除方块，保留原资料" aria-label="移除资料方块">×</button>';
    $('cards').append(el);
  }
  const source=c.resourceId&&thread(c.resourceId),title=board.cardViews?.[c.resourceId]?.title||source?.title||c.title;
  const url=safeImage(c.image||(source?.file?.isImage?source.file.url:null));
  const label=source?.kind==='website'?'WEB':documentKind(source||c).label;
  Object.assign(el.style,{left:c.x+'px',top:c.y+'px'});
  setCardColors(el,c);
  el.title=title+' · 点击打开，拖动移动';
  el.querySelector('span').textContent=title;
  const art=el.querySelector('.tile-art');
  if(art.dataset.key!==(url||label)){
    art.dataset.key=url||label;
    if(url){
      const img=document.createElement('img');img.alt=title;img.draggable=false;img.referrerPolicy='no-referrer';img.src=url;art.replaceChildren(img);
    }else art.textContent=label;
  }
}
async function uploadResource(scope,name,blob){
  if(blob.size>20*1024*1024)throw Error('单份资料最多 20 MB');
  const res=await fetch('/api/upload?projectId='+encodeURIComponent(scope)+'&name='+encodeURIComponent(name),{
    method:'POST',credentials:'same-origin',headers:token?{Authorization:'Bearer '+token}:{},body:blob
  });
  const data=await res.json();
  if(!res.ok)throw Error(data.error||'保存资料失败');
  return data.id;
}
async function placeTile(id,scope,position){
  const c=thread(id);
  if(!floatingReader.has(id)||!['file','image','website'].includes(c?.kind))return;
  let image=c.kind==='image'?safeImage(c.url):null;
  if(image?.startsWith('data:')){
    const [header,body]=image.split(',');
    const ext=header.split('/')[1].split(';')[0];
    const bytes=Uint8Array.from(atob(body),ch=>ch.charCodeAt(0));
    image='/api/attachment/'+await uploadResource(scope,'图片.'+ext,new Blob([bytes]));
  }
  await api('resourceTile',{id,image,title:c.title,...position},scope);
  if(scope===activeProject){await refresh();toast('已添加资料方块 · 点击 × 只移除方块');}
}
document.addEventListener('click',guarded(async e=>{
  const button=e.target.closest('[data-park-table]');
  if(!button||button.disabled)return;
  const scope=activeProject,table=button.parentElement.querySelector('table');
  button.disabled=true;
  try{
    const name=(table.rows[0]?.cells[0]?.textContent.trim().slice(0,32)||'表格')+' · 表格.html';
    // Snapshot cell values only. Never execute markup or event handlers from the answer.
    const rows=[...table.rows].map(r=>'<tr>'+[...r.cells].map(c=>{
      const tag=c.tagName==='TH'?'th':'td';
      return '<'+tag+' colspan="'+c.colSpan+'" rowspan="'+c.rowSpan+'">'+esc(c.innerText)+'</'+tag+'>';
    }).join('')+'</tr>').join('');
    const html='<!doctype html><meta charset="utf-8"><style>body{margin:16px;font:15px/1.7 system-ui;color:#203737}table{width:100%;border-collapse:collapse}th,td{padding:10px;text-align:left;border:1px solid #dce5e3;white-space:pre-wrap}th{background:#eff5f4}</style><table>'+rows+'</table>';
    const uploadId=await uploadResource(scope,name,new Blob([html]));
    const result=await api('documentAdd',{uploadId,readerOnly:true},scope);
    if(scope!==activeProject)return;
    await refresh();
    if(scope===activeProject){floatingReader.park(card(result.id));toast('表格已移至顶栏，可拖到画布');}
  }finally{button.disabled=false;}
}));
