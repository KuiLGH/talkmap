import {cardOutline} from '../public/vendor/card-outline.mjs';
// Only public messages and bounded tool labels enter the map projection.
import {questionText} from '../public/map-model.mjs';
// Desktop follow-ups arrive as a delegation input rather than userMessage.
// Only its public input is displayed; never expose unrelated tool output.
export function normalizeTurn(turn,fallback=''){
  if((turn.items||[]).some(i=>i.type==='userMessage'))return turn;
  const forwarded=(turn.items||[]).find(i=>i.type==='functionCallOutput'&&i.name==='send_message_to_thread'&&i.namespace==='codex_app'&&typeof i.output==='string'&&i.output.trimStart().startsWith('<codex_delegation>'));
  const text=forwarded?.output.match(/<input>([\s\S]*)<\/input>\s*<\/codex_delegation>\s*$/)?.[1]?.trim()||fallback;
  return text?{...turn,items:[{type:'userMessage',id:'map-input:'+turn.id,content:[{type:'text',text}]},...(turn.items||[])]}:turn;
}
export function summarizeTurn(turn) {
  turn=normalizeTurn(turn);
  const items=turn.items||[];
  const user=items.filter(i=>i.type==='userMessage');
  const question=questionText(user.flatMap(i=>i.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'));
  const answers=items.filter(i=>i.type==='agentMessage'&&i.text);
  const final=answers.findLast(i=>i.phase==='final_answer')||answers.at(-1),answer=final?.text||'';
  const processes=items.filter(i=>['commandExecution','fileChange','mcpToolCall','dynamicToolCall','webSearch','imageGeneration','collabAgentToolCall'].includes(i.type)).map(i=>({type:i.type,name:String(i.tool||i.name||({commandExecution:'执行操作',fileChange:'文件修改',webSearch:'网页搜索',imageGeneration:'生成图片',collabAgentToolCall:'协作任务'}[i.type])||i.type).slice(0,100),status:i.status||'completed'}));
  const headingOffsets=[];
  return {id:turn.id,...(final?.id?{answerId:final.id}:{}),status:turn.status,startedAt:turn.startedAt??turn.createdAt,question:question.slice(0,4000),answer:answer.slice(0,2400),...(answer.length>2400?{outline:cardOutline(answer,headingOffsets),headingOffsets}:{}),truncated:answer.length>2400,error:turn.error?.message?.slice(0,2000)||null,hasUser:user.length>0,hasImage:user.some(i=>(i.content||[]).some(c=>['image','localImage'].includes(c.type))),toolCount:processes.length,processes:processes.slice(0,64)};
}
export function turnKey(threadId,turnId){return `${threadId}:turn:${turnId}`;}
