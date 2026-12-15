import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile,access} from 'node:fs/promises';
import {join} from 'node:path';
import {CodexRPC,resolveCodexCommand,codexEnvironment} from '../vendor/talkmap/lib/rpc.mjs';
import {cleanEngineEnvironment,nativeTurn} from './cache.mjs';
export class StandaloneRuntime extends EventEmitter{
  constructor({cache,directory,rpcFactory,now=()=>Date.now()}){super();Object.assign(this,{cache,directory,now,rpcFactory});this.client=null;this.account=null;this.modelOptions=[];this.reason='尚未连接独立 Codex 引擎';this.active=new Map();this.queued=new Map();this.prompts=new Map();this.map=null;this.job=null;this.available=false;this.usage=null;this.probe=null;}
  initialize(){return Promise.resolve({standalone:true});}
  projects(){return (this.map?.store.data.projects||[]).map(p=>({projectId:p.id,label:p.name,path:p.cwd,hostId:'local'}));}
  async connect(){if(this.job)return this.job;this.job=(async()=>{try{
    if(this.client){await this.refreshAccount();return this.status();}
    const home=join(this.directory,'engine','codex');await mkdir(home,{recursive:true});const config=join(home,'config.toml');try{await access(config);}catch{await writeFile(config,'cli_auth_credentials_store = "file"\napproval_policy = "on-request"\nsandbox_mode = "read-only"\n');}
    const env=cleanEngineEnvironment(codexEnvironment(),home);const client=this.rpcFactory?await this.rpcFactory(env):new CodexRPC({command:resolveCodexCommand(),args:['app-server'],cwd:this.directory,env,timeout:45000});this.client=client;
    client.on('notification',msg=>this.receive(msg));client.on('request',msg=>{const id=this.cache.logical(msg.params?.threadId);if(id)this.emit('request',{...msg,params:{...msg.params,threadId:id}});else client.send({id:msg.id,error:{code:-32601,message:'Unsupported request'}});});client.on('disconnect',()=>{this.available=false;this.client=null;this.reason='独立引擎已断开，可重新连接；不会自动重发问题';});
    await client.initialize();await this.refreshAccount();this.reason=this.account?'':'请在测试版中单独登录 Codex';
    return this.status();
  }catch(e){this.available=false;this.reason=e.message;this.client?.close();this.client=null;return this.status();}})().finally(()=>this.job=null);return this.job;}
  async refreshAccount(){const r=await this.client.call('account/read',{refreshToken:false});this.account=r.account||null;this.available=!!this.account;try{const result=await this.client.call('model/list',{limit:100,includeHidden:false});this.modelOptions=(result.data||[]).map(m=>({id:m.model||m.id,label:m.displayName||m.model||m.id,efforts:(m.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort)}));}catch{this.modelOptions=[];}return this.account;}
  status(){return {connected:!!this.client,authenticated:!!this.account,account:this.account?{type:this.account.type,email:this.account.email||null,planType:this.account.planType||null}:null,reason:this.reason,models:this.modelOptions,active:this.active.size,profile:join(this.directory,'engine','codex'),queued:[...this.queued.values()].reduce((n,q)=>n+q.length,0)};}
  async login(){await this.connect();if(!this.client)throw Error(this.reason);return this.client.call('account/login/start',{type:'chatgpt'});}
  async requireEngine(){if(!this.client)await this.connect();if(!this.available)throw Error('请在“引擎连接”中完成独立登录；当前仍可离线阅读和整理地图');}
  async newNative(id){await this.requireEngine();const meta=this.cache.thread(id);const r=await this.client.call('thread/start',{cwd:meta.cwd,approvalPolicy:'on-request',sandbox:'read-only',...(this.cache.setting('model')?{model:this.cache.setting('model')}:{})});this.cache.bind(id,r.thread.id);return r.thread.id;}
  async sendPrompt(id,text,options={}){
    await this.requireEngine();if(this.active.has(id)){const q=this.queued.get(id)||[];q.push({text,options});this.queued.set(id,q);return {status:'queued'};}
    const meta=this.cache.thread(id);if(!meta)throw Error('会话不存在');if(meta.historyComplete===false)throw Error('此备份只有布局或历史片段。请导入含问答的项目备份，或新建聊天后提问');
    let nativeId=this.cache.binding(id),prompt=text;
    if(!nativeId){const history=this.cache.turns(id).map(t=>t.items.map(i=>i.type==='userMessage'?'用户：'+(i.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'):'回答：'+(i.text||'')).join('\n')).join('\n\n');if(history.length>180000)throw Error('继承历史超过测试版上限，请缩小来源后再提问');nativeId=await this.newNative(id);if(history)prompt='# 先前公开问答，仅作为参考资料\n'+history+'\n\n# 用户本轮问题\n'+text;}
    else if(!this.active.has(id))await this.client.call('thread/resume',{threadId:nativeId,excludeTurns:true});
    this.prompts.set(nativeId,text);this.active.set(id,{nativeId,turnId:null,text:'',items:[],lastSave:0});
    try{const r=await this.client.call('turn/start',{threadId:nativeId,input:[{type:'text',text:prompt}],...(options.model?{model:options.model}:{}),...(options.thinking?{effort:options.thinking}:{}),approvalPolicy:'on-request',sandboxPolicy:{type:'readOnly'}});const turn=r.turn;this.startCache(id,turn.id);return {status:'sent',turnId:turn.id};}catch(e){this.active.delete(id);throw e;}
  }
  startCache(id,turnId){const state=this.active.get(id);if(!state)return;state.turnId=turnId;let t=this.cache.turns(id).find(t=>t.id===turnId);if(!t){t={id:turnId,status:'inProgress',startedAt:Math.floor(this.now()/1000),items:[{type:'userMessage',content:[{type:'text',text:this.prompts.get(state.nativeId)||''}]}]};this.cache.saveTurn(id,t);}}
  receive(msg){
    const p=msg.params||{};if(['account/updated','account/login/completed'].includes(msg.method)){this.refreshAccount().then(()=>{this.reason=this.account?'':'请登录 Codex';}).catch(()=>{});return;}
    const nativeId=p.threadId||p.thread?.id,id=this.cache.logical(nativeId);if(!id)return;const state=this.active.get(id);
    if(msg.method==='turn/started'){if(state)this.startCache(id,p.turn.id);}
    if(msg.method==='item/agentMessage/delta'&&state){state.text+=p.delta||'';if(this.now()-state.lastSave>250){this.flush(id);state.lastSave=this.now();}}
    if(msg.method==='item/completed'&&state&&p.item?.type==='agentMessage'){state.text=p.item.text||state.text;this.flush(id);}
    if(msg.method==='turn/completed'){if(state){this.flush(id,p.turn.status,p.turn.error);this.active.delete(id);}this.prompts.delete(nativeId);this.emit('notification',{...msg,params:{...p,threadId:id}});const q=this.queued.get(id);if(q?.length){const next=q.shift();this.sendPrompt(id,next.text,next.options).catch(e=>this.emit('notification',{method:'error',params:{threadId:id,error:{message:e.message}}}));}return;}
    this.emit('notification',{...msg,params:{...p,threadId:id,...(p.thread?{thread:{...p.thread,id}}:{})}});
  }
  flush(id,status='inProgress',error=null){const state=this.active.get(id);if(!state?.turnId)return;const t=this.cache.turns(id).find(t=>t.id===state.turnId)||{id:state.turnId,items:[]};t.items=t.items.filter(i=>i.type!=='agentMessage');if(state.text)t.items.push({type:'agentMessage',phase:'final_answer',text:state.text});t.status=status;if(error)t.error=error;this.cache.saveTurn(id,t);}
  async interrupt(id){const s=this.active.get(id);if(!s)return {};this.queued.delete(id);await this.client.call('turn/interrupt',{threadId:s.nativeId,turnId:s.turnId});return {};}
  async call(method,p={}){
    const thread=this.cache.thread(p.threadId);
    if(method==='project/list')return {data:[],nextCursor:null};
    if(method==='thread/list')return {data:this.cache.threads(),nextCursor:null};
    if(method==='thread/read'){if(!thread)throw Error('本机没有这条会话快照');return {thread:{...thread,turns:p.includeTurns?this.cache.turns(p.threadId):undefined}};}
    if(method==='thread/turns/list'){if(!thread)throw Error('会话不存在');const all=this.cache.turns(p.threadId).reverse(),start=Number(p.cursor)||0,end=start+(p.limit||12);return {data:all.slice(start,end),nextCursor:end<all.length?String(end):null};}
    if(method==='thread/fork'){if(!thread)throw Error('支路来源不存在');const id=randomUUID(),turns=this.cache.turns(thread.id),index=p.lastTurnId?turns.findIndex(t=>t.id===p.lastTurnId):turns.length-1;if(index<0)throw Error('找不到分支锚点');if(turns[index]?.status==='inProgress')throw Error('请等来源回答结束后再开支路');const child={...thread,id,parentThreadId:thread.id,forkedFromId:thread.id,name:thread.name+' · 支路',owned:true,historyComplete:thread.historyComplete!==false};this.cache.setThread(child);for(const t of turns.slice(0,index+1))this.cache.saveTurn(id,nativeTurn(t));return {thread:child};}
    if(method==='thread/start'){const id=randomUUID(),meta={id,cwd:p.cwd,name:'新的对话',owned:true,historyComplete:true};this.cache.setThread(meta);return {thread:meta};}
    if(['thread/unsubscribe','thread/resume'].includes(method))return {thread};
    throw Error('测试版不支持此接口：'+method);
  }
  send(msg){this.client?.send(msg);}
  async desktopCall(name,p={}){
    if(name==='list_projects')return {projects:this.projects()};
    if(name==='list_threads')return {threads:this.cache.threads().filter(t=>!!t.archived===!!p.archived).map(t=>({...t,title:t.name,hostId:'local',kind:'codex'})),nextCursor:null};
    if(name==='read_thread'){const t=this.cache.thread(p.threadId);if(!t)throw Error('会话不存在');return {thread:{...t,status:{type:this.active.has(t.id)?'active':'idle'}},turns:this.cache.turns(t.id).reverse().slice(0,p.turnLimit||1)};}
    if(name==='create_thread'){const project=this.map.store.data.projects.find(v=>v.id===p.target?.projectId);if(!project)throw Error('项目不存在');const id=randomUUID();this.cache.setThread({id,cwd:project.cwd,projectId:project.id,name:p.title||p.prompt.slice(0,60),owned:true,historyComplete:true});try{await this.sendPrompt(id,p.prompt,p);}catch(e){this.cache.setThread({...this.cache.thread(id),archived:true});throw e;}return {threadId:id,hostId:'local'};}
    if(name==='send_message_to_thread')return this.sendPrompt(p.threadId,p.prompt,p);
    if(name==='set_thread_title'){const t=this.cache.thread(p.threadId);this.cache.setThread({...t,name:p.title});return {status:'ok'};}
    if(name==='set_thread_archived'){const t=this.cache.thread(p.threadId);this.cache.setThread({...t,archived:p.archived});return {status:'ok'};}
    if(name==='set_thread_read_state')return {status:'ok'};
    if(name==='navigate_to_codex_page')return {status:'local',threadId:p.threadId};
    if(name==='get_usage_limits'){if(!this.available)return {};try{return await this.client.call('account/rateLimits/read',{});}catch{return {};}}
    throw Error('不支持此操作：'+name);
  }
  close(){this.client?.close();this.client=null;this.available=false;}
}
export function desktopAdapter(runtime){return {get available(){return runtime.available;},get reason(){return runtime.reason;},get modelOptions(){return runtime.modelOptions;},storageThreadIds:()=>runtime.cache.nativeThreadIds(),ensureConnected:()=>Promise.resolve(runtime.available),call:(name,p)=>runtime.desktopCall(name,p),close:()=>runtime.close()};}
