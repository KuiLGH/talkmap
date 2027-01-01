import {questionText} from './map-model.mjs';
import {replyParts} from './vendor/question-replies.mjs';

const norm=s=>questionText(s||'').replace(/\s+/g,' ').trim();
const user=i=>i.role==='user';
const plain=i=>user(i)&&!replyParts(i.text||'');
const valid=i=>i&&['user','assistant'].includes(i.role)&&(i.text==null||typeof i.text==='string');
const rows=t=>Array.isArray(t?.items)?t.items.filter(valid):[];
const same=(a,b)=>a.role===b.role&&(a.id&&b.id?a.id===b.id:
  a.text===b.text&&JSON.stringify(a.images||[])===JSON.stringify(b.images||[]));

// Incoming order is authoritative. Keep older public items in gaps between
// shared anchors. Replayed IDs update in place, distinct IDs may repeat text.
function combine(before,incoming){
  const items=[],byId=new Map();
  for(const i of incoming){
    const id=i.id&&i.role+':'+i.id;
    if(id&&byId.has(id)){items[byId.get(id)]=i;continue;}
    if(id)byId.set(id,items.length);
    items.push(i);
  }
  if(!before.length)return items;
  const gaps=new Map(),out=[];
  let at=0,unmatched=[];
  for(const old of before){
    const found=old.id?byId.get(old.role+':'+old.id):undefined;
    if(found!==undefined&&found<at)continue;
    const index=found??items.findIndex((i,k)=>k>=at&&same(old,i));
    if(index<0){unmatched.push(old);continue;}
    gaps.set(index,unmatched);unmatched=[];at=index+1;
    if(items[index].truncated&&old.text?.startsWith(items[index].text))items[index]=old;
  }
  for(let k=0;k<=items.length;k++){
    if(k===at)out.push(...unmatched);
    if(k<items.length)out.push(...(gaps.get(k)||[]),items[k]);
  }
  return out;
}
function fallback(id,s){
  const files=(Array.isArray(s.publicAttachments)?s.publicAttachments:[]).filter(f=>/^\/api\/attachment\/[a-f0-9-]{36}$/i.test(f?.url||''));
  const text=typeof s.text==='string'&&s.text.trim()?s.text:questionText(typeof s.question==='string'?s.question:'')||(files.length?'请查看这些附件。':'');
  return {role:'user',text,files,images:files.filter(f=>f.isImage).map(f=>({url:f.url,alt:f.name})),supplementId:id};
}
export function historySequence(turns,threadId){
  const output=[],byTurn=new Map();
  for(const turn of turns||[]){
    if(!turn)continue;
    const scope=turn.threadId||turn.sourceCardId?.split(':turn:')[0]||threadId;
    if(!scope||!turn.id){output.push(turn);continue;}
    const key=JSON.stringify([scope,turn.id]);
    if(!byTurn.has(key)){byTurn.set(key,output.length);output.push(turn);continue;}
    const index=byTurn.get(key),old=output[index];
    output[index]={...old,...turn,items:combine(rows(old),rows(turn))};
  }
  return output;
}
function restore(turn,threadId,submissions){
  const entries=Object.entries(submissions||{}).filter(([,s])=>s&&s.phase==='sent'&&s.threadId===threadId&&turn.id&&threadId);
  const first=entries.find(([,s])=>!s.supplement&&s.turnId===turn.id);
  const updates=entries.filter(([,s])=>s.supplement&&(s.supplementOfTurnId??s.previousTurnId??s.sourceTurnId??s.turnId)===turn.id&&(!s.turnId||s.turnId===turn.id))
    .sort(([,a],[,b])=>(a.sentAt||a.createdAt||0)-(b.sentAt||b.createdAt||0));
  let items=[];
  const snapshots=updates.map(([,s])=>{
    const t=s.priorDetail;
    const part=(!t?.id||t.id===turn.id)&&(!t?.threadId||t.threadId===threadId)?rows(t):[];
    if(part.length)items=combine(items,part);
    return part;
  });
  items=combine(items,rows(turn));
  const original=first&&fallback(null,first[1]);
  if(original?.text&&!items.some(i=>plain(i)&&norm(i.text)===norm(original.text)))items.unshift(original);
  const firstPrompt=items.findIndex(plain);
  const extras=updates.map(([id,s])=>fallback(id,s));
  const onlyTail=!original&&firstPrompt>=0&&items.filter(plain).length===1&&
    extras.some(extra=>norm(extra.text)===norm(items[firstPrompt].text))&&
    !snapshots.some(part=>part.some(plain));
  let cursor=onlyTail?firstPrompt:firstPrompt+1;
  for(const [j,[id,s]] of updates.entries()){
    const extra=extras[j];
    if(!extra.text)continue;
    const boundary=snapshots[j].at(-1);
    if(boundary)cursor=Math.max(cursor,items.findIndex(i=>same(i,boundary))+1);
    const found=items.findIndex((i,k)=>k>=cursor&&plain(i)&&norm(i.text)===norm(extra.text));
    if(found>=0){
      items[found]={...items[found],supplementId:id};cursor=found+1;
    }else{
      // Old submissions may lack priorDetail. An observed later prompt is
      // still an upper bound. Never invent an answer for an absent event.
      const later=new Set(extras.slice(j+1).map(q=>norm(q.text)));
      const next=items.findIndex((i,k)=>k>=cursor&&plain(i)&&later.has(norm(i.text)));
      const pos=boundary?cursor:next>=0?next:items.length;
      items.splice(pos,0,extra);cursor=pos+1;
    }
  }
  return items;
}

export function detailTimeline(turn,threadId,submissions={},live=null){
  if(!turn||turn.threadId&&turn.threadId!==threadId)return [];
  const items=restore(turn,threadId,submissions),seen=new Set(),result=[];
  let prompts=0;
  const text=live?.text;
  if(text){
    const index=live.answerId?items.findIndex(i=>!user(i)&&i.id===live.answerId):-1;
    if(index>=0){
      if(text.startsWith(items[index].text||''))items[index]={...items[index],text};
    }else if(!items.some(i=>!user(i)&&i.text===text)){
      const last=items.at(-1);
      if(last&&!user(last)&&text.startsWith(last.text)&&(!live.answerId||!last.id))items[items.length-1]={...last,text};
      else items.push({role:'assistant',text,id:live.answerId,phase:'final_answer'});
    }
  }
  const simple=items.filter(user).length<=1&&!items.some(i=>user(i)&&replyParts(i.text||''));
  const final=simple&&items.some(i=>!user(i)&&i.phase==='final_answer'&&i.text);
  for(const item of items){
    if(!user(item)){
      if(final&&item.phase!=='final_answer'&&!item.images?.length)continue;
      if(item.text||item.images?.length||item.truncated)result.push({...item,kind:'answer'});
      continue;
    }
    let attached=false;
    for(const p of replyParts(item.text||'')||[{type:'text',text:item.text||''}]){
      if(p.type==='choice'){
        if(p.key&&seen.has(p.key))continue;
        if(p.key)seen.add(p.key);
        result.push({kind:'question',text:p.question},{kind:'choice',text:p.answer});
      }else if(p.type==='notice')result.push({kind:'notice',text:p.text});
      else if(norm(p.text)||item.images?.length||item.files?.length||item.truncated){
        const kind=prompts>0||item.supplementId?'followup':'prompt';
        prompts++;
        result.push({...item,text:p.text,...(attached?{images:[],files:[]}:{}),kind});
        attached=true;
      }
    }
  }
  return result;
}

// Only the active, explicitly identified desktop turn may inherit a native flag.
// Never manufacture a request ID from a status flag or a historical reply.
export function nativeWaitingFor(card,state,connected,requests=[]){
  if(!card?.threadId||!card.turnId||card.fusionMembers)return '';
  const pending=requests.filter(r=>r.threadId===card.threadId&&
    (r.params?.turnId?r.params.turnId===card.turnId:card.latest));
  if(pending.length)return pending.some(r=>r.method!=='item/tool/requestUserInput')?'等待确认':'等待回答';
  if(!connected||!card.latest||state?.readError||state?.status!=='active'||state.turnId!==card.turnId)return '';
  if(state.awaitingApproval)return '等待确认';
  return state.awaitingInput?'等待回答':'';
}
