import {cardSize,questionText,CARD_WIDTH} from '../map-model.mjs';

export const draftId=d=>'draft:'+d.requestId;
export const submissionKind=d=>d.fileOrigin||d.kind==='merge'?'new':d.kind;
export const anchors=d=>d.sourceIds||(d.sourceId?[d.sourceId]:[]);

// An active turn stays on the canvas. Don't block access to approval and
// user-input prompts, merged history, or a previous answer in the same chat.
export function questionPending(c,state,approvals=[]){
  if(!c?.turnId||c.kind||c.fusionMembers||c.status==='failed'||c.status==='interrupted')return false;
  if(c.latest&&(state?.awaitingInput||state?.awaitingApproval||state?.status==='waiting'||approvals.some(a=>a.threadId===c.threadId)))return false;
  return c.status==='inProgress'||(state?.status==='active'&&(state.turnId||state.pendingId)===c.turnId);
}

// Keep the chosen model when restoring an editor with a retired effort.
function restoreOptions(options){
  return options?.thinking==='ultra'?{model:options.model}:options;
}

// The old project key held a single editor, sometimes with a suspended quote.
export function readDrafts(saved){
  const result=new Map();
  for(const first of Array.isArray(saved)?saved:[saved]){
    for(let item=first;item;item=item.suspended){
      const {suspended,...d}=item;
      if(d.newChatOptions)d.newChatOptions=restoreOptions(d.newChatOptions);
      d.requestId??=crypto.randomUUID();
      d.width??=CARD_WIDTH;d.height??=CARD_WIDTH;
      if(d.kind==='merge'&&!d.sourceIds&&d.sourceId&&!d.fusionOrigin)d.fusionOrigin={id:d.threadId,turnId:d.turnId};
      if(item!==first)Object.assign(d,nextDraftPosition(d,result.values()));
      result.set(draftId(d),d);
    }
  }
  return result;
}

export function nextDraftPosition(position,drafts){
  const {x}=position;let {y}=position;
  // Place sibling editors in the next open slot without moving any saved card.
  for(const d of [...drafts].sort((a,b)=>a.y-b.y)){
    if(x<d.x+d.width+16&&x+CARD_WIDTH+16>d.x&&y<d.y+d.height+20&&y+CARD_WIDTH+20>d.y)y=d.y+d.height+20;
  }
  return {x,y};
}

function routes(d){
  if(!d||!d.sourceId||d.fileOrigin||d.retryOf||d.failure||d.recoveryKey)return [];
  if(d.kind==='merge')return d.mergeSources||[];
  return ['branch','continue'].includes(d.kind)&&d.threadId&&d.turnId&&!d.turnId.startsWith('pending:')
    ?[{id:d.threadId,turnId:d.turnId}]:[];
}

export function draftDropTarget(source,cards,locked){
  if(!source?.draft||locked(source))return null;
  const from=routes(source);if(!from.length)return null;
  const ids=new Set(from.map(r=>r.id));
  let target=null,best=.55;
  for(const c of cards){
    if(!c.draft||c.id===source.id||locked(c))continue;
    const to=routes(c);if(!to.length||to.some(r=>ids.has(r.id)))continue;
    const w=Math.max(0,Math.min(source.x+source.width,c.x+c.width)-Math.max(source.x,c.x));
    const h=Math.max(0,Math.min(source.y+source.height,c.y+c.height)-Math.max(source.y,c.y));
    const overlap=w*h/Math.min(source.width*source.height,c.width*c.height);
    if(overlap>best){target=c;best=overlap;}
  }
  return target;
}

export function combineDrafts(source,target,title){
  const from=routes(source),to=routes(target),mergeSources=[...from,...to];
  if(!from.length||!to.length||new Set(mergeSources.map(r=>r.id)).size!==mergeSources.length)
    throw Error('请选择不同主路上尚未发送的追问');
  if(mergeSources.length>50)throw Error('合路最多支持 50 条聊天');
  const text=[source.text,target.text].filter(t=>t?.trim()).join('\n\n');
  const attachments=[...new Map([...(source.attachments||[]),...(target.attachments||[])].map(f=>[f.id,f])).values()];
  const references=[...new Map([...(source.references||[]),...(target.references||[])].map(r=>[r.key,r])).values()];
  if(text.length>4000)throw Error('合路后超过 4000 字，请先精简问题。两张草稿已保留');
  if(attachments.length>8)throw Error('合路后超过 8 个附件，请先减少附件。两张草稿已保留');
  const sourceIds=[...new Set([...anchors(source),...anchors(target)])];
  return {kind:'merge',requestId:crypto.randomUUID(),mergeSources,sourceIds,
    sourceTitles:sourceIds.map(id=>title(id)||'原问答'),sourceId:target.sourceId,
    threadId:target.threadId,turnId:target.turnId,frameId:target.frameId,
    x:target.x,y:target.y,width:target.width,height:target.height,text,attachments,...(references.length?{references}:{})};
}

// Resolve terminal answers by submission + turn, not by the thread's latest status.
// Do not treat a missing history page, a temporary read error or a stop as failure.
export function recoverAnswers({drafts,waiting,handled,board,cards,live,locked}){
  const byId=new Map(cards.map(c=>[c.id,c])),views=board.cardViews||{};
  const submissions=Object.entries(board.submissions||{}),restored=[],finished=[];
  const bound=new Set(submissions.filter(([,s])=>s.turnId).map(([,s])=>s.threadId+':turn:'+s.turnId));
  // A failed turn can arrive from Codex before its submission is bound,
  // or from a session without a saved local editor.
  for(const c of cards){
    if(c.status!=='failed'||!c.latest||c.pending||!c.turnId||c.kind||bound.has(c.id))continue;
    const unbound=submissions.find(([,s])=>s.threadId===c.threadId&&!s.turnId&&s.phase==='sent'&&
      s.previousTurnId!==c.turnId&&c.question&&questionText(s.text||s.question||'')===questionText(c.question));
    if(unbound)unbound[1]={...unbound[1],turnId:c.turnId};
    else submissions.push([c.id,{threadId:c.threadId,turnId:c.turnId,question:c.question}]);
  }
  const retryIds=new Set([...drafts.values()].map(d=>d.retryOf).filter(Boolean));
  const restoredKeys=new Set([...drafts.values()].map(d=>d.recoveryKey));
  for(const [key,s] of submissions){
    const snapshot=waiting[key];
    if(!s.threadId||locked(key)||restoredKeys.has(key)||snapshot&&snapshot.acceptedThread!==s.threadId)continue;
    const state=live[s.threadId],pending='pending:'+key;
    const turn=s.turnId||(!s.supplement&&state?.pendingId===pending&&!state.turnId?pending:null);
    const id=turn&&s.threadId+':turn:'+turn,c=byId.get(id),view=views[id];
    const rejected=s.phase==='created'&&s.error;
    const matching=!!turn&&(turn===state?.turnId||turn===pending&&state?.pendingId===pending);
    const failed=matching?state.status==='failed':c?.status==='failed';
    if(!rejected&&!failed){
      if(snapshot&&s.turnId&&['completed','interrupted'].includes(c?.status)&&!(matching&&state.status==='active'))finished.push(key);
      continue;
    }
    const supplement=s.supplement&&turn===s.previousTurnId;
    if(handled.has(key)||handled.has(id)||drafts.has('draft:'+key)||view?.hidden||view?.retried||!supplement&&retryIds.has(id))continue;
    // If the local snapshot was lost, recover only a current failed turn or a
    // rejected request. Don't reopen a backlog of historical errors on startup.
    if(!snapshot&&!rejected&&(!c?.latest||c.pending||supplement))continue;
    if(!board.nodes.some(n=>n.id===s.threadId))continue;
    const origin=rejected&&s.sourceThreadId?s.sourceThreadId+':turn:'+s.sourceTurnId:snapshot?.sourceId;
    const base=[supplement&&snapshot,view,c,s.placement,snapshot,byId.get(s.threadId)]
      .find(v=>Number.isFinite(v?.x)&&Number.isFinite(v?.y));
    if(!base)continue;
    const d={requestId:rejected?key:crypto.randomUUID(),recoveryKey:key,kind:rejected?s.kind||'continue':'continue',
      threadId:rejected?s.sourceThreadId||s.threadId:s.threadId,turnId:rejected?s.sourceTurnId:turn,sourceId:origin,
      frameId:view&&Object.hasOwn(view,'frameId')?view.frameId:s.frameId??snapshot?.frameId,
      x:base.x,y:base.y,...cardSize(c||view||snapshot),text:snapshot?.text??s.text??questionText(s.question||c?.question||''),
      ...(snapshot?.references?.length?{references:snapshot.references}:{}),
      attachments:snapshot?.attachments||s.publicAttachments||[],
      failure:s.error||c?.error||(matching&&state.error)||'回答失败，请编辑后重新发送。'};
    if(!rejected&&!supplement)d.retryOf=id;
    if(supplement)Object.assign(d,nextDraftPosition(d,drafts.values()));
    if(rejected&&s.ordinaryTurn)d.ordinaryTurn=s.ordinaryTurn;
    if(rejected&&s.annotationRef)d.annotationRef=s.annotationRef;
    if(rejected&&s.kind==='branch'&&s.newChatOptions)d.newChatOptions=restoreOptions(s.newChatOptions);
    if(!supplement&&s.kind==='continue'&&s.newChatOptions)d.continueOptions={...s.newChatOptions};
    if(d.retryOf)retryIds.add(id);
    drafts.set(draftId(d),d);restored.push(d);finished.push(key);
  }
  return {restored,finished};
}
