import {createHash} from 'node:crypto'
import {defaults,terms} from './research-policy.mjs'
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const bytes=v=>Buffer.byteLength(JSON.stringify(v))
export const sensitive=s=>/我的笔记[：:]|以下是我选取的参考资料|【笔记|私人笔记|Files mentioned by the user:|<environment_context|<in-app-browser-context|<codex_delegation|【实验支路|<user_instructions|<system-reminder|<app-context|sk-[a-zA-Z0-9_-]{15,}|Bearer\s+\S+|-----BEGIN .*PRIVATE KEY|(?:api[_-]?key|password|密码|token|secret)\s*[:=]|[\\/]uploads[\\/]/i.test(s)

// Resolve marks against current public text. Never read a note, label or caption.
export function boost(view,row){
  if(!view)return 0
  const ranges=[]
  function add(scope,text,start,weight){
    if(typeof text!=='string'||!text.trim()||text.length>6000)return
    const body=row[scope]
    let a=start
    if(!Number.isInteger(a)||a<0||!body.startsWith(text,a)){
      a=body.indexOf(text)
      if(a<0||body.indexOf(text,a+1)>=0)return
    }
    ranges.push({scope,a,b:a+text.length,weight})
  }
  for(const m of view.annotations||[]){
    if(!['highlight','underline'].includes(m.kind)||!['question','answer'].includes(m.scope))continue
    add(m.scope,m.quote,m.start,defaults[m.kind])
  }
  for(const b of view.bookmarks||[]){
    const q=[b.excerpt,b.quote].find(v=>typeof v==='string'&&v.trim()&&(row.answer.includes(v)||row.question.includes(v)))
    if(!q)continue
    add(row.answer.includes(q)?'answer':'question',q,undefined,defaults.bookmark)
  }
  let last,sum=0
  for(const r of ranges.sort((a,b)=>a.scope.localeCompare(b.scope)||a.a-b.a)){
    if(last&&last.scope===r.scope&&r.a<last.b){
      last.b=Math.max(last.b,r.b)
      sum+=Math.max(0,r.weight-last.weight)
      last.weight=Math.max(last.weight,r.weight)
    }else{last=r;sum+=r.weight}
  }
  return 18*sum/(sum+3)
}
const common=new Set('综合 对比 比较 分支 支路 总结 分析 解释 介绍 下面 关于 相关 原理 讨论 实验 研究 方法 方案 继续 计算 问题 结论 结果 可以 跨支 多支 一下 the and that this what compare explain variable calculation result analysis project method research history please with from how why for'.split(' '))
function evidence(q){
  const names=[...q.matchAll(/[「“"]([^」”"\n]{2,80})[」”"]/g)].map(m=>m[1])
  const entities=new Set((q.match(/\b(?:[A-Z][a-zA-Z0-9_-]{2,}|[a-zA-Z]+\d+[a-zA-Z0-9_-]*)\b/g)||[]).map(w=>w.toLowerCase()))
  const words=[...terms(q)].filter(w=>!common.has(w)&&!/^(\d+|[a-z]{1,2})$/.test(w))
  return s=>{
    const set=terms(s)
    const hit=words.filter(w=>set.has(w))
    if(names.some(n=>s.includes(n)))return 4
    if(hit.some(w=>entities.has(w)))return 3
    return hit.length>=2?2:0
  }
}
export const specific=(q,s)=>evidence(q)(s)>0
// Only native sibling/child forks whose anchor is on this prefix are eligible.
// No stored summaries. Read the current tip, outside its inherited prefix.
export async function lateral({board,turns,id,rows,text,limit}){
  const source=board.nodes.find(n=>n.id===id)
  if(!source)return []
  const direct=new Set(rows.map(r=>r.id))
  const score=evidence(text)
  const candidates=[]
  for(const n of board.nodes){
    const a=n.branchAnchor
    if(!n.owned||!n.id||typeof n.id!=='string'||n.id===id||n.archived||n.hidden||n.mergeSources||n.contextMode||
       !n.parentId||a?.threadId!==n.parentId||!direct.has(a.turnId)||
       !(n.parentId===id||n.parentId===source.parentId&&source.branchAnchor?.turnId===a.turnId)||
       !Array.isArray(n.inheritedTurnIds)||n.inheritedTurnIds[0]!==a.turnId||!n.inheritedTurnIds.every(t=>direct.has(t)))continue
    const rank=score(String(n.title||'').slice(0,160))
    if(rank)candidates.push({n,rank})
  }
  const out=[],answers=new Set(rows.map(r=>r.answer.trim()))
  for(const {n} of candidates.sort((a,b)=>b.rank-a.rank||a.n.id.localeCompare(b.n.id)).slice(0,6)){
    const t=(await turns(n.id,undefined,1)).data[0]
    if(!t?.id||board.cardViews?.[n.id+':turn:'+t.id]?.hidden||t.status!=='completed'||direct.has(t.id)||n.inheritedTurnIds.includes(t.id)||
       t.items.some(i=>i.textTruncated))continue
    const users=t.items.filter(i=>i.type==='userMessage')
    const finals=t.items.filter(i=>i.type==='agentMessage'&&i.phase==='final_answer')
    if(users.length!==1||finals.length!==1||users[0].content.some(c=>c.type!=='text'))continue
    const question=users[0].content.map(c=>c.text).join('\n'),answer=finals[0].text
    if(typeof answer!=='string'||!answer.trim()||answer.length>limit||question.length>4000||
       answers.has(answer.trim())||sensitive(question+'\n'+answer)||!score(question)||!score(answer))continue
    const ref={thread:n.id,turn:t.id,parent:n.parentId,anchor:n.branchAnchor.turnId}
    const item={...ref,version:digest([ref,question,answer]),answer}
    if(bytes([...out,item])>limit)continue
    out.push(item);answers.add(answer.trim())
    if(out.length>=(limit>1024?4:1))break
  }
  return out
}
export function provenance(id,anchor,selected,related){
  return {thread:id,anchor,turns:selected.map(r=>r.id),version:digest([id,anchor,selected]),
    related:related.map(({answer,...ref})=>ref)}
}
