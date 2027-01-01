import {open,readdir,realpath} from 'node:fs/promises';
import {join,dirname} from 'node:path';

// Only client-reported per-turn facts. Never infer history from the current
// thread, model list, requested overrides or an agent spawned by this turn.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const validModel=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9._:/-]{0,119}$/i.test(s);
const validEffort=s=>typeof s==='string'&&/^(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/.test(s);
const MAX=2*1024*1024;
async function locate(home,id){
  // The local Codex rollout layout encodes the v7 creation date, not the
  // current day. Do not walk the rest of the user's session archive.
  if(!uuid.test(id)||id[14]!=='7')return;
  const t=new Date(parseInt(id.replaceAll('-','').slice(0,12),16));
  const root=await realpath(join(home,'sessions'));
  const dates=new Set([t.toISOString().slice(0,10),new Date(+t-t.getTimezoneOffset()*60000).toISOString().slice(0,10)]);
  for(const date of dates){
    const dir=join(root,...date.split('-'));
    if(await realpath(dir).catch(()=>null)!==dir)continue;
    const names=(await readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()&&f.name.startsWith('rollout-')&&f.name.endsWith('-'+id+'.jsonl'));
    if(names.length!==1)continue;
    const file=await realpath(join(dir,names[0].name));
    if(dirname(file)===dir)return file;
  }
}
export function parseExecution(rows,wanted){
  const facts=new Map(),conflict=new Set();
  for(const row of rows){
    if(!row.includes('"turn_context"')&&!row.includes('"model_rerouted"'))continue;
    let e;try{e=JSON.parse(row);}catch{continue;}
    const p=e?.payload,id=p?.turn_id;
    if(!wanted.has(id))continue;
    if(e.type==='event_msg'&&p.type==='model_rerouted'){conflict.add(id);continue;}
    if(e.type!=='turn_context')continue;
    if(!validModel(p.model)){conflict.add(id);continue;}
    const fact={model:p.model,effort:validEffort(p.effort)?p.effort:null};
    const old=facts.get(id);
    if(old&&(old.model!==fact.model||old.effort!==fact.effort))conflict.add(id);
    facts.set(id,fact);
  }
  for(const id of conflict)facts.delete(id);
  return facts;
}
async function readFacts(home,id,wanted,latest){
  const path=await locate(home,id);
  if(!path)return new Map();
  const fd=await open(path,'r');
  try{
    const {size}=await fd.stat();
    const head=Buffer.alloc(Math.min(size,262144));
    await fd.read(head,0,head.length,0);
    const first=head.indexOf(10);
    if(first<0)return new Map();
    const meta=JSON.parse(head.toString('utf8',0,first));
    if(meta.type!=='session_meta'||meta.payload?.id!==id)return new Map();
    // Look deeper only for a newly completed long turn. Skip large tool
    // outputs without decoding or retaining their contents.
    const floor=Math.max(first+1,size-(wanted.has(latest)?8:1)*MAX);
    const records=[];
    let end=size,carry=Buffer.alloc(0),terminated=false;
    while(end>floor){
      const start=Math.max(floor,end-MAX),chunk=Buffer.alloc(end-start);
      const {bytesRead}=await fd.read(chunk,0,chunk.length,start);
      if(bytesRead!==chunk.length)return new Map();
      let right=chunk.length;
      for(let i=chunk.lastIndexOf(10);i>=0;){
        const line=chunk.subarray(i+1,right);
        if(terminated&&carry&&line.length+carry.length<=262144){
          const row=carry.length?Buffer.concat([line,carry]):line;
          if(row.includes('"turn_context"')||row.includes('"model_rerouted"'))records.push(row.toString());
        }
        terminated=true;
        carry=Buffer.alloc(0);
        right=i;
        i=i?chunk.lastIndexOf(10,i-1):-1;
      }
      if(terminated)carry=carry&&right+carry.length<=262144?Buffer.concat([chunk.subarray(0,right),carry]):null;
      end=start;
      if(start===first+1&&carry)records.push(carry.toString());
      const facts=parseExecution(records,wanted);
      if(end===floor||facts.has(latest))return facts;
    }
    return new Map();
  }finally{await fd.close();}
}
// A native reroute supersedes the local turn context. Keep only a tombstone,
// never its reason or a guessed effort for the replacement model.
export function suppressRerouted(cache,id,turnId){
  if(!uuid.test(id)||!uuid.test(turnId))return;
  const key='turn-context-v1:'+id;
  const saved=cache.setting(key,{});
  saved[turnId]={rerouted:true};
  cache.setSetting(key,saved);
}
export async function annotateExecution(home,cache,id,summaries){
  if(!uuid.test(id)||!cache?.setting)return;
  const targets=summaries.filter(t=>t.status==='completed'&&t.answer&&uuid.test(t.id));
  if(!targets.length)return;
  const key='turn-context-v1:'+id;
  const saved=cache.setting(key,{});
  const missing=new Set();
  for(const t of targets){
    delete t.executionStamp;
    const f=saved[t.id];
    if(f?.rerouted)continue;
    if(validModel(f?.model))t.executionStamp={model:f.model,effort:validEffort(f.effort)?f.effort:null};
    else missing.add(t.id);
  }
  if(!missing.size)return;
  const facts=await readFacts(home,id,missing,targets.at(-1).id);
  if(!facts.size)return;
  const next=cache.setting(key,{});
  for(const t of targets){
    if(!facts.has(t.id)||next[t.id]?.rerouted)continue;
    if(!validModel(next[t.id]?.model))next[t.id]=facts.get(t.id);
    t.executionStamp=next[t.id];
  }
  cache.setSetting(key,next);
}
