import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
import {ChatCache} from '../src/cache.mjs';
import {createMapServer} from '../vendor/talkmap/server.mjs';
import {ClientRuntime,clientAdapter,clientEnvironment,seedDesktopContext} from '../src/client-runtime.mjs';
import {migratePlugin} from '../src/migration.mjs';
const turn=id=>({id,status:'completed',items:[{type:'userMessage',content:[{type:'text',text:'问题 '+id}]},{type:'agentMessage',phase:'final_answer',text:'答案 '+id},{type:'reasoning',text:'不应进入公开缓存'}]});
class Native extends EventEmitter{constructor(){super();this.calls=[];}async initialize(){}async call(method,p){this.calls.push({method,p});if(method==='thread/read')return {thread:{id:p.threadId,name:'客户端聊天',cwd:'F:/project',turns:p.includeTurns?[turn('a')]:undefined}};if(method==='thread/turns/list')return {data:[turn('b'),turn('a')],nextCursor:null};throw Error('unexpected native action '+method);}close(){this.closed=true;}send(m){this.reply=m;}}
class Desktop{constructor(){this.available=false;this.calls=[];this.modelOptions=[{id:'fixture',efforts:['medium']}];this.catalog=new Set(['set_thread_read_state']);}async ensureConnected(){this.available=true;return true;}async call(name,p){this.calls.push({name,p});if(name==='list_projects')return {projects:[{projectId:'native-project',path:'F:/project',label:'项目',hostId:'local'}]};if(name==='list_threads')return {threads:[],nextCursor:null};if(name==='read_thread')return {thread:{id:p.threadId,status:{type:'idle'}},turns:[turn('b')]};return {threadId:p?.threadId||'native-created'};}close(){this.closed=true;this.available=false;}}

test('客户端模式保持原会话编号，忽略旧模型和推理设置，关闭地图不打断原会话',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'map-client-')),cache=new ChatCache(directory),native=new Native(),desktop=new Desktop(),runtime=new ClientRuntime({directory,cache,rpcFactory:()=>native,desktopFactory:()=>desktop});await runtime.connect();assert.equal(runtime.status().ownsTasks,false);await runtime.desktopCall('send_message_to_thread',{threadId:'original-client-id',prompt:'用户显式发送',model:'fixture',thinking:'medium'});assert.deepEqual(desktop.calls.at(-1),{name:'send_message_to_thread',p:{threadId:'original-client-id',prompt:'用户显式发送'}});assert.deepEqual(runtime.status().models,[]);await runtime.call('thread/turns/list',{threadId:'original-client-id'});assert.equal(cache.turns('original-client-id')[0].items.length,2);runtime.close();assert.equal(native.calls.some(c=>c.method==='turn/start'||c.method==='turn/interrupt'),false);assert.equal(desktop.calls.some(c=>c.name==='set_thread_archived'),false);cache.close();
});

test('客户端断开时已有公开问答仍可阅读，离线旧测试会话禁止伪装成原生会话发送',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'map-offline-')),cache=new ChatCache(directory),native=new Native(),desktop=new Desktop(),runtime=new ClientRuntime({directory,cache,rpcFactory:()=>native,desktopFactory:()=>desktop});cache.setThread({id:'old',name:'早期测试',backend:'local-snapshot'});cache.replaceTurns('old',[turn('a'),turn('b')]);assert.equal((await runtime.call('thread/turns/list',{threadId:'old',limit:1})).data[0].id,'b');await assert.rejects(runtime.desktopCall('send_message_to_thread',{threadId:'old',prompt:'不要误发'}),/离线保留/);assert.equal(desktop.calls.length,0);runtime.close();cache.close();
});

test('连接引导仅复制官方适配器元数据，客户端环境不继承独立登录或 API 密钥',async()=>{
  const root=await mkdtemp(join(tmpdir(),'map-context-')),source=join(root,'source'),target=join(root,'target'),owner=randomUUID();await mkdir(source);const original=JSON.stringify({version:1,ownerThread:owner,pipePath:'pipe',unrelatedSecret:'fixture-not-real'});await writeFile(join(source,'desktop-context.json'),original);await seedDesktopContext(target,source);assert.equal(await readFile(join(source,'desktop-context.json'),'utf8'),original);assert.deepEqual(Object.keys(JSON.parse(await readFile(join(target,'desktop-context.json')))).sort(),['ownerThread','pipePath','version']);const env=clientEnvironment({CODEX_HOME:'isolated',OPENAI_API_KEY:'fixture',CODEX_THREAD_ID:'other',PATH:'path'},'native-home');assert.equal(env.CODEX_HOME,'native-home');assert.equal(env.OPENAI_API_KEY,undefined);assert.equal(env.CODEX_THREAD_ID,undefined);
});

async function fixture(){const root=await mkdtemp(join(tmpdir(),'map-migration-')),source=join(root,'plugin'),directory=join(root,'desktop'),id=randomUUID(),asset=randomUUID(),cache=new ChatCache(directory);await mkdir(join(source,'uploads',asset),{recursive:true});const bytes=Buffer.from('原附件'),fileName='file-example.txt';await writeFile(join(source,'uploads',asset,fileName),bytes);await writeFile(join(source,'uploads',asset,'metadata.json'),JSON.stringify({id:asset,projectId:'original-project',fileName,name:'example.txt',mime:'text/plain',size:bytes.length,contentHash:createHash('sha256').update(bytes).digest('hex')}));const data={version:2,revision:17,defaultProjectId:'original-project',projects:[{id:'original-project',nativeId:'native-project',cwd:'F:/project',name:'原项目',board:{nodes:[{id,title:'原卡片',x:1,y:2}],edges:[{id:'edge',from:id,to:id,fromTurnId:'a',toTurnId:'b'}],frames:[{id:'frame',name:'区域',x:0,y:0,width:600,height:500,color:'blue'}],documents:[{id:'file:'+asset,uploadId:asset}],cardViews:{[id+':turn:a']:{title:'自定义标题',favorite:true,annotations:[{id:'note',quote:'原句',note:'笔记'}]}},camera:{x:3,y:4,zoom:0.8}}}]};await writeFile(join(source,'board.json'),JSON.stringify(data));return {root,source,directory,id,asset,cache,data};}

test('完整迁移保持项目、会话、轮次、区域、连线、收藏与笔记编号，并校验附件且可重复安全执行',async()=>{
  const f=await fixture(),native=new Native(),before=await readFile(join(f.source,'board.json'),'utf8');const r=await migratePlugin({...f,rpc:native});const after=JSON.parse(await readFile(join(f.directory,'board.json')));assert.deepEqual(after.projects[0],f.data.projects[0]);assert.equal(after.defaultProjectId,'original-project');assert.equal(r.completeThreads,1);assert.equal(r.publicTurns,2);assert.equal(r.attachments.files,1);assert.deepEqual(f.cache.turns(f.id).map(t=>t.id),['a','b']);assert.equal(f.cache.turns(f.id)[0].items.length,2);assert.equal(await readFile(join(f.source,'board.json'),'utf8'),before);assert.equal((await migratePlugin({...f,rpc:native})).alreadyMigrated,true);assert.equal(native.calls.some(c=>/fork|turn\/start/.test(c.method)),false);f.cache.close();
});

test('读取可见会话失败则不发布不完整地图，也不覆盖桌面原有项目',async()=>{
  const f=await fixture(),prior={version:2,projects:[{id:'existing',name:'已有',board:{nodes:[],edges:[]}}]};await writeFile(join(f.directory,'board.json'),JSON.stringify(prior));await assert.rejects(migratePlugin({...f,rpc:{call(){throw Error('读取失败');}}}),/未切换地图/);assert.deepEqual(JSON.parse(await readFile(join(f.directory,'board.json'))),prior);assert.equal(f.cache.setting('pluginMigration'),null);f.cache.close();
});

test('损坏的工具日志可绕过，但公开消息按原轮次和编号恢复，系统指令与内部推理不进入历史',async()=>{
  const {recoverPublicRollout}=await import('../src/public-rollout.mjs'),root=await mkdtemp(join(tmpdir(),'map-rollout-')),id=randomUUID(),tid=randomUUID();const entries=[{type:'session_meta',payload:{id,base_instructions:'hidden-system'}},{type:'event_msg',payload:{type:'task_started',turn_id:tid}},{type:'event_msg',payload:{type:'item_completed',turn_id:tid,item:{type:'UserMessage',id:'u',content:[{type:'text',text:'原始问题'}]}}},{type:'event_msg',payload:{type:'item_completed',turn_id:tid,item:{type:'Reasoning',id:'r',raw_content:'secret-reasoning'}}},{type:'event_msg',payload:{type:'item_completed',turn_id:tid,item:{type:'AgentMessage',id:'a',phase:'final_answer',content:[{type:'Text',text:'公开回答'}]}}},{type:'event_msg',payload:{type:'task_complete',turn_id:tid,last_agent_message:'公开回答'}}].map(e=>JSON.stringify({timestamp:'2026-12-12T00:00:00Z',...e}));entries.splice(4,0,'{"type":"broken-tool-record');await writeFile(join(root,'rollout-'+id+'.jsonl'),entries.join('\n'));const r=await recoverPublicRollout(id,[root]);assert.equal(r.turns.length,1);assert.equal(r.turns[0].id,tid);assert.equal(r.turns[0].items.length,2);assert.equal(r.turns[0].status,'completed');assert.equal(r.ignoredMalformedRecords,1);assert.doesNotMatch(JSON.stringify(r),/hidden-system|secret-reasoning/);
});

test('支路先释放临时原生写入连接，再交由 Codex 客户端发送，并保持来源锚点',async t=>{
  const {createMapServer}=await import('../vendor/talkmap/server.mjs');const {clientAdapter}=await import('../src/client-runtime.mjs');
  const directory=await mkdtemp(join(tmpdir(),'map-client-fork-')),cache=new ChatCache(directory),events=[],desktop=new Desktop(),childId=randomUUID();let sequence=0,fork;
  const factory=()=>{const n=new Native();if(sequence++){fork=n;const call=n.call.bind(n);n.call=async(method,p)=>{events.push(method);if(method==='thread/fork')return {thread:{id:childId,cwd:directory,name:'支路'}};if(method==='thread/unsubscribe')return {};return call(method,p);};n.close=()=>{events.push('fork-closed');};}return n;};
  const orig=desktop.call.bind(desktop);desktop.call=async(name,p)=>{events.push(name);return orig(name,p);};const runtime=new ClientRuntime({directory,cache,rpcFactory:factory,desktopFactory:()=>desktop});await runtime.connect();const map=await createMapServer({rpc:runtime,desktop:clientAdapter(runtime),directory,workspace:directory,nativeProjects:[],forkRpcFactory:()=>runtime.forkRpc()});runtime.map=map;t.after(()=>{runtime.close();cache.close();return new Promise(r=>map.server.close(r));});const project=map.store.project(),id=randomUUID();await map.store.updateBoard(project.id,b=>b.nodes.push({id,title:'来源',cwd:directory,x:20,y:20}));const result=await map.actions.submit({projectId:project.id,id,kind:'branch',turnId:'a',text:'用户新支路',model:'old',thinking:'high',requestId:randomUUID()});assert.equal(result.id,childId);const sent=desktop.calls.find(c=>c.name==='send_message_to_thread');assert.deepEqual(sent.p,{threadId:childId,prompt:'用户新支路'});assert.ok(events.indexOf('thread/unsubscribe')<events.indexOf('send_message_to_thread'));assert.ok(events.indexOf('fork-closed')<events.indexOf('send_message_to_thread'));const node=map.store.board(project.id).nodes.find(n=>n.id===childId);assert.equal(node.parentId,id);assert.deepEqual(node.inheritedTurnIds,['a']);
});

test('客户端模式的新建、追问和历史重试均由 Codex 选择模型，重复请求不多发',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'map-follow-client-'));
  const cache=new ChatCache(directory),native=new Native(),desktop=new Desktop();
  const runtime=new ClientRuntime({directory,cache,rpcFactory:()=>native,desktopFactory:()=>desktop});
  const map=await createMapServer({rpc:runtime,desktop:clientAdapter(runtime),directory,workspace:directory,nativeProjects:[]});
  runtime.map=map;
  t.after(()=>{runtime.close();cache.close();return new Promise(resolve=>map.server.close(resolve));});
  desktop.modelOptions=[];
  await runtime.connect();
  assert.ok(!native.calls.some(c=>c.method==='model/list'));
  const projectId=map.store.project().id;
  await map.store.update(data=>{data.projects.find(p=>p.id===projectId).nativeId='native-project';});
  const legacy={model:'retired-model',thinking:'high'};
  const question={projectId,requestId:randomUUID(),kind:'new',text:'第一问',...legacy};
  const {id}=await map.actions.submit(question);
  await map.actions.submit({...question,model:'different'});
  const creates=desktop.calls.filter(c=>c.name==='create_thread');
  assert.equal(creates.length,1);
  assert.equal(creates[0].p.prompt,'第一问');
  assert.ok(!('model' in creates[0].p)&&!('thinking' in creates[0].p));
  const followup={projectId,id,turnId:'b',requestId:randomUUID(),kind:'continue',text:'追问',...legacy};
  await map.actions.submit(followup);
  assert.ok(!('model' in map.store.board(projectId).submissions[followup.requestId]));
  const requestId=randomUUID(),text='旧版重试';
  const signature=createHash('sha256').update(JSON.stringify(['continue',id,'b',text,null,null,legacy])).digest('hex');
  await map.store.updateBoard(projectId,b=>{
    b.submissions[requestId]={...legacy,phase:'created',kind:'continue',threadId:id,sourceThreadId:id,sourceTurnId:'b',retryable:true,text,signature};
  });
  await assert.rejects(map.actions.submit({...followup,requestId,text:'修改过的内容'}),/草稿内容发生变化/);
  await map.actions.retrySubmit({projectId,requestId});
  assert.deepEqual(desktop.calls.filter(c=>c.name==='send_message_to_thread').map(c=>c.p),[
    {threadId:id,prompt:'追问'},{threadId:id,prompt:text}
  ]);
});
