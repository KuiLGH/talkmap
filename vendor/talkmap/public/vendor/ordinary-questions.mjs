// AsyncUserInputQuestion is public display data, not an outstanding RPC.
export function publicQuestions(raw){
  if(!Array.isArray(raw)||raw.length>12)return [];
  const result=[],seen=new Set();
  for(const q of raw){
    if(q?.isSecret||q?.secret||typeof q?.title!=='string'||!q.title.trim()||q.title.length>1000)continue;
    const title=q.title.trim();
    if(seen.has(title))continue;
    seen.add(title);
    const options=Array.isArray(q.options)&&q.options.length<=16?
      [...new Set(q.options.filter(s=>typeof s==='string'&&s.trim()&&s.length<=800).map(s=>s.trim()))]:[];
    result.push({title,options});
  }
  return result;
}
export function ordinaryChoices(turn){
  if(turn.status!=='completed'||turn.error)return [];
  const items=turn.items||[],last=items.findLastIndex(i=>i.role==='user');
  return publicQuestions(items.slice(last+1).flatMap(i=>i.role==='assistant'&&!i.truncated?publicQuestions(i.questions):[]));
}
export function ownedRequest(a,c){
  return !!c?.threadId&&c.threadId===a.threadId&&(a.params?.turnId?a.params.turnId===c.turnId:c.latest);
}
