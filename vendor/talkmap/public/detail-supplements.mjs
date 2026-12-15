import {questionText} from './map-model.mjs';

export function turnQuestionGroups(turn,threadId,submissions={}){
 const users=(turn.items||[]).filter(item=>item.role==='user'),used=new Set();
 const accepted=Object.entries(submissions).map(([id,s],order)=>({id,s,order})).filter(({s})=>s.supplement&&s.phase==='sent'&&s.threadId===threadId&&(s.supplementOfTurnId??s.previousTurnId??s.sourceTurnId)===turn.id).sort((a,b)=>(a.s.sentAt||a.s.createdAt||0)-(b.s.sentAt||b.s.createdAt||0)||a.order-b.order);
 const normalize=text=>questionText(text||'').replace(/\s+/g,' ').trim();
 const supplements=accepted.map(({id,s})=>{
  const files=(s.publicAttachments||[]).filter(f=>/^\/api\/attachment\/[a-f0-9-]{36}$/i.test(f.url||'')),text=s.text?.trim()?s.text:questionText(s.question||'')||(files.length?'请查看这些附件。':'');
  // Never consume the original prompt, including a deliberate identical follow-up.
  const match=users.findIndex((item,index)=>index>0&&!used.has(index)&&normalize(item.text)===normalize(text));if(match>=0)used.add(match);
  const native=match>=0?users[match]:null;
  return {...(native||{role:'user',text,files,images:files.filter(f=>f.isImage).map(f=>({url:f.url,alt:f.name}))}),supplementId:id,sentAt:s.sentAt||s.createdAt||null};
 });
 return {questions:users.filter((item,index)=>!used.has(index)),supplements};
}

// Keep public answers already visible before a running prompt was supplemented.
export function restoreSupplementHistory(turn,threadId,submissions={}){
 const records=Object.values(submissions).filter(s=>s.phase==='sent'&&s.supplement&&s.threadId===threadId&&(s.supplementOfTurnId??s.previousTurnId)===turn.id),items=[...(turn.items||[])];
 const prior=records.flatMap(s=>s.priorDetail?.items||[]);const restored=[];for(const item of prior){if(!item.text||items.some(i=>i.role===item.role&&i.text?.includes(item.text))||restored.some(i=>i.role===item.role&&i.text===item.text))continue;restored.push({...item,id:'preserved:'+item.id});}
 return {...turn,items:[...restored,...items]};
}
export function detailAnswers(turn,liveText,hasSupplements=false){const assistants=turn.items.filter(i=>i.role==='assistant'&&i.text),finals=assistants.filter(i=>i.phase==='final_answer');let answers=hasSupplements?assistants:(finals.length?finals:assistants.slice(-1));if(liveText&&!answers.some(i=>i.text===liveText)){if(answers.length&&liveText.startsWith(answers.at(-1).text))answers=[...answers.slice(0,-1),{...answers.at(-1),text:liveText}];else answers=[...answers,{text:liveText,role:'assistant'}];}return answers;}

export function detailAnswerGroups(turn,threadId,submissions,liveText){
 const questions=turnQuestionGroups(turn,threadId,submissions),supplements=new Map(questions.supplements.map(q=>[q.supplementId,[]])),used=new Set(),bound=new Map(),norm=text=>questionText(text||'').replace(/\s+/g,' ').trim();
 for(const q of questions.supplements){const index=turn.items.findIndex((item,i)=>i>turn.items.findIndex(v=>v.role==='user')&&!used.has(i)&&item.role==='user'&&norm(item.text)===norm(q.text));if(index>=0){used.add(index);bound.set(index,q.supplementId);}}
 const original=[],answers=detailAnswers(turn,liveText,questions.supplements.length>0);let last=null;const destinations=new Map();turn.items.forEach((item,i)=>{if(item.role==='user')last=bound.get(i)||null;else if(item.role==='assistant')destinations.set(item,last);});
 for(const answer of answers){const native=turn.items.find(i=>i===answer||i.role==='assistant'&&i.text===answer.text)||turn.items.find(i=>answer.id&&i.id===answer.id),key=native?destinations.get(native):last;(key&&supplements.has(key)?supplements.get(key):original).push(answer);}return {original,supplements};
}
