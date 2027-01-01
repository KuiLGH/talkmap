// Read-only projection. Never evaluate, submit or render protocol fields as markup.
const tag=/<send_user_message_question_reply\b/i;
const wrapped=/<send_user_message_question_reply\s*>([\s\S]*?)<\/send_user_message_question_reply\s*>/ig;
const fallback='这条选择记录无法完整显示，请在 Codex 中查看。';
function decode(body) {
  try {
    const value=JSON.parse(body);
    const rows=Array.isArray(value)?value:[value];
    if (!rows.length) return [{type:'notice',text:fallback}];
    return rows.map(r=>{
      const question=typeof r?.question==='string'?r.question.trim():'';
      const answers=Array.isArray(r?.answer)?r.answer:[r?.answer];
      if(!question||!answers.length||!answers.every(s=>typeof s==='string'&&s.trim()))
        return {type:'notice',text:fallback};
      const key=typeof r.questionItemId==='string'?r.questionItemId.trim():'';
      return {type:'choice',question,answer:answers.join('、'),key};
    });
  }catch{return [{type:'notice',text:fallback}];}
}
export function replyParts(text){
  if(!tag.test(text))return null;
  const parts=[];
  let last=0;
  for(const match of text.matchAll(wrapped)){
    const before=text.slice(last,match.index).trim();
    if(before)parts.push({type:'text',text:before});
    parts.push(...decode(match[1]));
    last=match.index+match[0].length;
  }
  const rest=text.slice(last).trim(),at=rest.search(tag);
  if(at<0){if(rest)parts.push({type:'text',text:rest});}
  else{
    if(at)parts.push({type:'text',text:rest.slice(0,at).trim()});
    parts.push({type:'notice',text:fallback});
  }
  return parts;
}
export function readableQuestion(text){
  return replyParts(text)?.map(p=>p.type==='choice'?p.question+' — '+p.answer:p.text).join('\n')??text;
}
