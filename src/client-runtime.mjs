import {EventEmitter} from 'node:events';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {CodexRPC,codexEnvironment} from '../vendor/talkmap/lib/rpc.mjs';
import {DesktopTools} from '../vendor/talkmap/lib/desktop.mjs';
import {normalizeTurn} from '../vendor/talkmap/lib/turns.mjs';
import {publicTurn} from './cache.mjs';
import {modelsFromSchema} from '../vendor/talkmap/lib/execution.mjs';
import {annotateExecution,suppressRerouted} from './turn-execution.mjs';

// Read the signed-in client's catalog on demand for the draft editor. The desktop
// tool can accept fewer reasoning levels than app-server advertises.
async function readModels(rpc){
  const models=[],seen=new Set();
  let cursor;
  do{
    const page=await rpc.call('model/list',{limit:100,includeHidden:false,...(cursor?{cursor}:{})},6000);
    for(const item of page.data||[]){
      const id=item.model||item.id;
      if(!id||item.hidden||models.some(m=>m.id===id))continue;
      const efforts=(item.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort).filter(Boolean);
      models.push({id,label:item.displayName||id,efforts});
    }
    cursor=page.nextCursor;
    if(seen.has(cursor))break;
    seen.add(cursor);
  }while(cursor&&seen.size<10);
  return models;
}

export function clientEnvironment(source=codexEnvironment(),home=join(homedir(),'.codex')){
  const env={...source};for(const k of Object.keys(env))if(/^(OPENAI_|AZURE_OPENAI_|CODEX_)/i.test(k))delete env[k];env.CODEX_HOME=home;return env;
}
export class ClientRuntime extends EventEmitter{
  constructor({cache,directory,codexHome=join(homedir(),'.codex'),rpcFactory,desktopFactory}={}){super();Object.assign(this,{cache,directory,codexHome,rpcFactory,desktopFactory});this.native=null;this.generation=null;this.desktop=null;this.job=null;this.lastAttempt=-Infinity;this.reason='正在连接 Codex 客户端';this.observedActive=new Set();this.map=null;}
  get available(){return !!this.desktop?.available;}
  get modelOptions(){return [];}
  get catalog(){return this.desktop?.catalog;}
  async connect(){if(this.job)return this.job;this.lastAttempt=Date.now();this.job=(async()=>{
    this.codexMissing=false;
    try{
      if(!this.native){const rpc=this.rpcFactory?await this.rpcFactory():new CodexRPC({args:['app-server'],cwd:this.directory,env:clientEnvironment(undefined,this.codexHome)});this.native=rpc;
        // The capability belongs to this initialization, even if a factory
        // later returns the same transport object.
        const generation=Symbol('native');
        this.generation=generation;
        const current=()=>this.generation===generation&&this.native===rpc;
        const owner=Object.freeze({generation,current,send:message=>{
          if(!current())throw Error('请求所属连接已断开');
          rpc.send(message);
        }});
        rpc.on('notification',msg=>{
          if(!current())return;
          const id=msg.params?.threadId;
          if(msg.method==='model/rerouted'){
            try{suppressRerouted(this.cache,id,msg.params?.turnId);}catch{/* Metadata is optional. */}
          }
          if(msg.method==='turn/started'&&id)this.observedActive.add(id);
          if(msg.method==='turn/completed'&&id)this.observedActive.delete(id);
          this.emit('notification',msg);
        });
        rpc.on('request',msg=>{if(current())this.emit('request',msg,owner);});
        rpc.on('disconnect',()=>{if(current())this.retireNative();});
        try{
          await rpc.initialize();
          if(!current())throw Error('会话读取连接已断开');
          this.emit('connected');
        }catch(e){if(current())this.retireNative();rpc.close();throw e;}
      }
      if(!this.desktop){this.desktop=this.desktopFactory?await this.desktopFactory():new DesktopTools({contextDirectory:this.directory});}
      await this.desktop.ensureConnected(true);
      if(!this.desktop.available)throw Error(this.desktop.reason||'请先打开 Codex 客户端');
      this.modelCache=null;
      this.reason='';
    }catch(e){this.codexMissing=e.code==='CODEX_NOT_FOUND';this.reason=e.message;}
    return this.status();
  })().finally(()=>this.job=null);return this.job;}
  async ensureConnected(force=false){if(this.available&&this.native)return true;if(!force&&Date.now()-this.lastAttempt<5000)return false;await this.connect();return this.available;}
  async annotateTurns(id,turns){
    if(this.offline(id))return;
    try{await annotateExecution(this.codexHome,this.cache,id,turns);}catch{/* Optional native metadata must not block reading. */}
  }
  initialize(){return this.connect();}
  async newChatModels(kind,refresh=false){
    if(!this.available||!['new','branch','continue'].includes(kind))return [];
    const method=kind==='new'?'create_thread':'send_message_to_thread';
    const fields=this.desktop.modelInputs?.get(method);
    if(kind==='continue'&&(!fields?.model||fields.model.type&&fields.model.type!=='string'))return [];
    if(this.desktop.modelInputs&&!fields?.model)return [];
    const rpc=this.native;
    if(refresh||!this.modelCache||this.modelCache.rpc!==rpc||Date.now()>=this.modelCache.until){
      const cache={rpc,until:Date.now()+60000};
      cache.job=readModels(rpc).catch(()=>[]).then(models=>{
        if(!models.length)cache.until=0;
        return models;
      });
      this.modelCache=cache;
    }
    let models=await this.modelCache.job;
    if(kind==='continue'&&!models.length)return [];
    if(!models.length)models=fields?modelsFromSchema({properties:fields}):this.desktop.modelOptions||[];
    const allowed=fields&&(!fields.thinking||fields.thinking.type&&fields.thinking.type!=='string')?[]:fields?.thinking?.enum;
    return models.filter(m=>!fields?.model?.enum||fields.model.enum.includes(m.id))
      .map(m=>({...m,efforts:m.efforts.filter(e=>!allowed||allowed.includes(e))}));
  }
  status(){return {mode:'client',codexMissing:!!this.codexMissing,connected:this.available,authenticated:this.available,reason:this.reason||this.desktop?.reason||'',models:this.modelOptions||[],active:this.observedActive.size,ownsTasks:false,queued:0,profile:this.directory};}
  offline(id){return this.cache.thread(id)?.backend==='local-snapshot';}
  snapshots(){return (this.map?.store.data.projects||[]).filter(p=>p.localSnapshot);}
  async desktopCall(name,p={}){
    if(this.offline(p.threadId)){
      if(name==='read_thread')return {thread:{...this.cache.thread(p.threadId),status:{type:'idle'}},turns:this.cache.turns(p.threadId).reverse().slice(0,p.turnLimit||1)};
      if(name==='set_thread_title'){this.cache.setThread({id:p.threadId,name:p.title});return {};}
      throw Error('这条会话来自早期独立引擎，已离线保留。请在客户端项目中新建聊天；原问答和笔记仍可阅读。');
    }
    if(!await this.ensureConnected())throw Error(this.reason||'Codex 客户端未连接');
    // Only explicit per-send options validated by submit can override Codex.
    if(name==='create_thread'||name==='send_message_to_thread'){
      const {model,thinking,reasoningEffort,reasoning_effort,effort,executionOptions,newChatOptions,continueOptions,...clientParams}=p;
      p=clientParams;
      if(newChatOptions?.model){
        p.model=newChatOptions.model;
        if(newChatOptions.thinking)p.thinking=newChatOptions.thinking;
      }
    }
    const result=await this.desktop.call(name,p);
    if(name==='list_projects')return {...result,projects:[...(result.projects||[]),...this.snapshots().map(v=>({projectId:v.nativeId||v.id,label:v.name,path:v.cwd,hostId:'local'}))]};
    if(name==='list_threads')return {...result,threads:[...(result.threads||[]),...this.cache.threads().filter(t=>t.backend==='local-snapshot'&&!!t.archived===!!p.archived).map(t=>({...t,title:t.name,hostId:'local',kind:'codex'}))]};
    if(name==='read_thread'){const id=p.threadId;if(result.thread?.status?.type==='active')this.observedActive.add(id);else this.observedActive.delete(id);for(const turn of [...(result.turns||[])].reverse())if(!(turn.items||[]).some(i=>i.textTruncated))this.cache.saveTurn(id,publicTurn(normalizeTurn(turn)));}
    return result;
  }
  async call(method,p={}){
    const id=p.threadId,cached=this.cache.thread(id),local=this.offline(id),recovered=cached?.publicLogRecovered&&['thread/read','thread/turns/list'].includes(method);
    if(local&&!['thread/read','thread/turns/list'].includes(method))throw Error('早期测试会话仅离线保留，不能向 Codex 客户端伪装成原会话。');
    if(!local&&!recovered){
      if(!this.native&&Date.now()-this.lastAttempt>5000)await this.connect();
      try{if(!this.native)throw Error('Codex 会话读取暂不可用');const result=await this.native.call(method,p);
        if(method==='thread/read'&&result.thread){const t=result.thread;this.cache.setThread({...t,turns:undefined,backend:'native-client'});for(const turn of t.turns||[])this.cache.saveTurn(id,publicTurn(normalizeTurn(turn)));}
        if(method==='thread/turns/list')for(const turn of [...(result.data||[])].reverse())this.cache.saveTurn(id,publicTurn(normalizeTurn(turn)));
        return result;
      }catch(e){if(!['thread/read','thread/turns/list'].includes(method)||!cached)throw e;}
    }
    if(method==='thread/read')return {thread:{...cached,turns:p.includeTurns?this.cache.turns(id):undefined}};
    const all=this.cache.turns(id).reverse(),start=p.cursor?Number(String(p.cursor).replace('cache:','')):0;if(!Number.isFinite(start))throw Error('客户端读取中断，请刷新详情后重试');const end=start+(p.limit||12);return {data:all.slice(start,end),nextCursor:end<all.length?'cache:'+end:null,offline:true};
  }
  forkRpc(){return this.rpcFactory?this.rpcFactory():new CodexRPC({args:['app-server'],cwd:this.directory,env:clientEnvironment(undefined,this.codexHome)});}
  async storageThreadIds(){const ids=new Set(this.cache.nativeThreadIds());if(!await this.ensureConnected())throw Error('Codex 未连接，无法确认完整附件引用');for(const archived of [false,true]){let cursor;const seen=new Set();for(let page=0;page<200;page++){const r=await this.desktop.call('list_threads',{mode:'history',source:'codex',hostId:'local',archived,limit:50,...(cursor?{cursor}:{})});for(const t of r.threads||[])if((!t.hostId||t.hostId==='local')&&(!t.kind||t.kind==='codex'))ids.add(t.id);if(!r.nextCursor)break;if(seen.has(r.nextCursor)||page===199)throw Error('会话引用分页不完整，停止清理');seen.add(r.nextCursor);cursor=r.nextCursor;}}return [...ids];}
  send(msg){if(!this.native)throw Error('Codex 连接已断开，请在客户端处理审批');this.native.send(msg);}
  retireNative(){
    if(!this.native)return;
    this.native=null;
    this.generation=null;
    this.observedActive.clear();
    this.modelCache=null;
    this.reason='会话读取连接断开，可重新连接';
    this.emit('disconnect');
  }
  close(){
    const native=this.native;
    this.retireNative();
    native?.close();this.desktop?.close();
  }
}
export function clientAdapter(runtime){return {followsClientSettings:true,newChatModels:(kind,refresh)=>runtime.newChatModels(kind,refresh),get available(){return runtime.available;},get reason(){return runtime.reason;},get modelOptions(){return runtime.modelOptions;},get catalog(){return runtime.catalog;},storageThreadIds:()=>runtime.storageThreadIds(),ensureConnected:force=>runtime.ensureConnected(force),call:(name,p)=>runtime.desktopCall(name,p),close:()=>runtime.close()};}

// Copy only connection metadata; credentials continue to be owned by Codex.
export async function seedDesktopContext(directory,sourceDirectory=join(homedir(),'.codex','talk-map')){
  try{await readFile(join(directory,'desktop-context.json'));return;}catch{}
  const saved=JSON.parse(await readFile(join(sourceDirectory,'desktop-context.json'),'utf8'));
  if(!/^[a-f0-9-]{36}$/i.test(saved.ownerThread||''))throw Error('原客户端连接记录无效');
  await mkdir(directory,{recursive:true});await writeFile(join(directory,'desktop-context.json'),JSON.stringify({version:1,ownerThread:saved.ownerThread,pipePath:saved.pipePath}),{flag:'wx'});
}

// Read-only checks. A client without a usage endpoint may still send messages.
export async function modelBlock(runtime){
  if(!runtime.available)return '';
  if(!runtime.native)return '会话读取服务不可用，请点击「连接 / 刷新」。';
  const account=await runtime.native.call('account/read',{refreshToken:false},4000).catch(()=>null);
  if(account?.requiresOpenaiAuth===true&&!account.account)return '请在 Codex 客户端登录，再点击「连接 / 刷新」。';
  const limits=await runtime.native.call('account/rateLimits/read',{},4500).catch(()=>null);
  const bucket=limits?.rateLimitsByLimitId?.codex||limits?.rateLimits;
  if(bucket&&!bucket.credits?.unlimited&&!(Number(bucket.credits?.balance)>0)&&
    [bucket.primary,bucket.secondary].some(w=>w?.usedPercent>=100&&(!w.resetsAt||w.resetsAt*1000>Date.now())))
    return 'Codex 当前额度已用完。请在客户端查看恢复时间或可用额度，恢复后点击「连接 / 刷新」。';
  return '';
}
