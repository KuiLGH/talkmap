import {summarizeTurn} from './turns.mjs';
import {questionText} from '../public/map-model.mjs';
import {frameContains,completeLayoutCards,planFrameLayout} from '../public/vendor/map-frames.mjs';

// Keep the pending and final card in the same region even if auto-fit ran
// between opening the draft and receiving the desktop's turn ID.
export function containSubmissionFrame(board,entry,key){
 const view=board.cardViews?.[key];if(!view)return;
 if(!Object.hasOwn(view,'frameId'))view.frameId=entry.frameId??null;
 const frame=board.frames?.find(f=>f.id===view.frameId&&!f.hidden);if(!frame)return;
 view.frameId=frame.id;const card={...view,id:key,threadId:entry.threadId,turnId:key.slice(key.indexOf(':turn:')+6),width:view.width||360,height:view.height||320};
 const changes=board.frames.filter(f=>!f.hidden&&(f.id===frame.id||frameContains(f,frame))).map(f=>{const x=Math.min(f.x,card.x-24),y=Math.min(f.y,card.y-60),right=Math.max(f.x+f.width,card.x+card.width+24),bottom=Math.max(f.y+f.height,card.y+card.height+24);return {...f,x,y,width:right-x,height:bottom-y};}).filter(f=>{const old=board.frames.find(v=>v.id===f.id);return ['x','y','width','height'].some(k=>f[k]!==old[k]);});
 if(!changes.length)return;const plan=planFrameLayout(board.frames,completeLayoutCards(board,[]),changes,[card]);for(const f of plan.frames)Object.assign(board.frames.find(v=>v.id===f.id),f);for(const c of plan.cards){board.cardViews[c.id]={...board.cardViews[c.id],x:c.x,y:c.y};}
}

// Keep a map-created answer where its draft was placed, including after restart.
export function applySubmissionPlacement(board,requestId,turnId){
  const entry=board.submissions?.[requestId];if(!entry||!turnId)return;
  const pendingKey=entry.threadId+':turn:pending:'+requestId,actualKey=entry.threadId+':turn:'+turnId;
  if(entry.supplement&&turnId===entry.previousTurnId){delete board.cardViews?.[pendingKey];return;}
  const pending=board.cardViews?.[pendingKey],position=entry.placement;
  if(position||pending){board.cardViews??={};board.cardViews[actualKey]={...position,...pending,...board.cardViews[actualKey]};delete board.cardViews[pendingKey];containSubmissionFrame(board,entry,actualKey);}
}

// Resolve positions before an overview exposes a newly observed native turn.
export function submissionTurnBindings(board,threadId,turns){
 const normalize=text=>questionText(text||'').replace(/\s+/g,' ').trim(),used=new Set(Object.values(board.submissions||{}).filter(s=>s.threadId===threadId&&s.turnId).map(s=>s.turnId)),out=[];
 const entries=Object.entries(board.submissions||{}).filter(([,s])=>s.threadId===threadId&&!s.turnId&&!s.supplement&&s.placement&&['sent','sending'].includes(s.phase)).sort((a,b)=>(a[1].sentAt||0)-(b[1].sentAt||0));
 for(const [key,s] of entries){const end=s.previousTurnId?turns.findIndex(t=>t.id===s.previousTurnId):-1,candidates=(end>=0?turns.slice(0,end):turns).slice().reverse(),text=normalize(s.text||s.question);if(!text)continue;const turn=candidates.find(t=>!used.has(t.id)&&t.id!==s.previousTurnId&&normalize(summarizeTurn(t).question)===text);if(turn){out.push([key,turn.id]);used.add(turn.id);}}return out;
}
