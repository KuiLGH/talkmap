import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {readdir,lstat,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const hash=b=>createHash('sha256').update(b).digest('hex');
export async function recoverPublicRollout(threadId,roots){
  if(!/^[a-f0-9-]{36}$/i.test(threadId))throw Error('会话编号无效');let file;
  async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e;})){if(e.isSymbolicLink())continue;const path=join(dir,e.name);if(e.isDirectory())await walk(path);else if(e.isFile()&&e.name.endsWith('.jsonl')&&e.name.includes(threadId)){if(file)throw Error('存在多个原始会话日志，请先人工核对');file=path;}}}
  for(const root of roots)await walk(root);if(!file)throw Error('没有对应的原始会话日志');if((await lstat(file)).isSymbolicLink())throw Error('不读取链接日志');
  const before=hash(await readFile(file)),turns=new Map();let matched=false,ignoredMalformedRecords=0;
  const ensure=(id,stamp)=>{if(!id)throw Error('公开记录没有轮次编号');if(!turns.has(id))turns.set(id,{id,status:'inProgress',startedAt:Date.parse(stamp)/1000,items:[]});return turns.get(id);};
  const add=(turn,item)=>{const i=item.id&&turn.items.findIndex(v=>v.id===item.id);if(Number.isInteger(i)&&i>=0)turn.items[i]=item;else turn.items.push(item);};
  for await(const line of createInterface({input:createReadStream(file),crlfDelay:Infinity})){
    let entry;try{entry=JSON.parse(line);}catch{if(/"type"\s*:\s*"(?:UserMessage|AgentMessage|ImageView)"/.test(line))throw Error('公开消息损坏，不能声称完整恢复');ignoredMalformedRecords++;continue;}
    const p=entry.payload||{};if(entry.type==='session_meta'){if(p.id!==threadId)throw Error('日志会话编号不匹配');matched=true;}
    if(entry.type!=='event_msg')continue;
    if(p.type==='task_started')ensure(p.turn_id,entry.timestamp);
    if(p.type==='item_completed'&&['UserMessage','AgentMessage','ImageView'].includes(p.item?.type)){
      const turn=ensure(p.turn_id,entry.timestamp),i=p.item;
      if(i.type==='UserMessage')add(turn,{id:i.id,type:'userMessage',content:(i.content||[]).filter(c=>['text','image','localImage'].includes(c.type))});
      if(i.type==='AgentMessage')add(turn,{id:i.id,type:'agentMessage',phase:i.phase==='final_answer'||i.phase==='FinalAnswer'?'final_answer':'commentary',text:(i.content||[]).filter(c=>c.type==='Text'||c.type==='text').map(c=>c.text||'').join('')});
      if(i.type==='ImageView')add(turn,{id:i.id,type:'imageView',path:i.path});
    }
    if(p.type==='task_complete'){const turn=ensure(p.turn_id,entry.timestamp);turn.status='completed';turn.completedAt=Date.parse(entry.timestamp)/1000;if(p.last_agent_message&&!turn.items.some(i=>i.type==='agentMessage'&&i.text===p.last_agent_message))add(turn,{id:'public-final:'+p.turn_id,type:'agentMessage',phase:'final_answer',text:p.last_agent_message});}
    if(p.type==='turn_aborted')ensure(p.turn_id,entry.timestamp).status='interrupted';
  }
  if(!matched||!turns.size)throw Error('未能校验原始公开问答');if(hash(await readFile(file))!==before)throw Error('原会话正在写入，恢复未完成，请稍后重试');
  return {turns:[...turns.values()],ignoredMalformedRecords,sourceHash:before,source:'native-public-events'};
}
