import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {ChatCache,assertIsolated,cleanEngineEnvironment} from '../src/cache.mjs';
import {StandaloneRuntime,desktopAdapter} from '../src/engine.mjs';
import {importMap} from '../src/importer.mjs';
import {createMapServer} from '../vendor/talkmap/server.mjs';
const q=(id,text)=>({id,status:'completed',items:[{type:'userMessage',content:[{type:'text',text}]},{type:'agentMessage',phase:'final_answer',text:'回答 '+text}]});
class FakeEngine extends EventEmitter{
  constructor(){super();this.calls=[];this.sequence=0;this.native=null;}
  initialize(){return Promise.resolve({});}
  async call(method,p={}){this.calls.push({method,p});if(method==='account/read')return {account:{type:'chatgpt',email:'fixture@example.invalid'}};if(method==='model/list')return {data:[{id:'fixture',model:'fixture',displayName:'模拟引擎',supportedReasoningEfforts:[{reasoningEffort:'medium'}]}]};if(method==='thread/start'){this.native=randomUUID();return {thread:{id:this.native}};}if(method==='thread/resume')return {thread:{id:p.threadId}};if(method==='turn/start'){this.native=p.threadId;const turn={id:'generated-'+(++this.sequence),status:'inProgress',items:[]};this.emit('notification',{method:'turn/started',params:{threadId:this.native,turn}});return {turn};}if(method==='turn/interrupt')return {};if(method==='account/rateLimits/read')return {};throw Error(method);}
  complete(){const threadId=this.native;this.emit('notification',{method:'item/agentMessage/delta',params:{threadId,delta:'这是模拟测试回复'}});this.emit('notification',{method:'turn/completed',params:{threadId,turn:{id:'generated-'+this.sequence,status:'completed'}}});}
  close(){}send(){}
}
test('独立目录与插件目录不可重叠，子进程不继承客户端管道、聊天和密钥环境',()=>{
  assert.throws(()=>assertIsolated('C:/Users/test/.codex/talk-map/beta','C:/Users/test/.codex/talk-map'));
  assert.throws(()=>assertIsolated('C:/Users/test/.codex','C:/Users/test/.codex/talk-map'));
  assert.ok(assertIsolated('C:/Users/test/AppData/Local/TalkMapDesktopBeta','C:/Users/test/.codex/talk-map'));
  const env=cleanEngineEnvironment({CODEX_HOME:'original',CODEX_THREAD_ID:'old',CODEX_APP_TOOLS_PIPE_PATH:'oldpipe',OPENAI_API_KEY:'dummy-not-real',PATH:'path'},'isolated');assert.equal(env.CODEX_HOME,'isolated');assert.equal(env.CODEX_THREAD_ID,undefined);assert.equal(env.CODEX_APP_TOOLS_PIPE_PATH,undefined);assert.equal(env.OPENAI_API_KEY,undefined);assert.equal(env.PATH,'path');
});
test('公开会话和模型绑定跨重启保留，内部推理与工具输出不进入公开缓存',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-sqlite-')),id=randomUUID();let db=new ChatCache(dir);db.setThread({id,name:'测试',cwd:dir});db.saveTurn(id,{...q('a','第一问'),items:[...q('a','第一问').items,{type:'reasoning',text:'internal'},{type:'functionCallOutput',output:'private'}]});db.bind(id,'owned-native');db.close();db=new ChatCache(dir);assert.equal(db.thread(id).name,'测试');assert.equal(db.turns(id)[0].items.length,2);assert.equal(db.binding(id),'owned-native');db.close();
});
test('从指定卡片分支仅继承到锚点，切换模型传入本轮，导入历史不接续外部原生会话',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-engine-')),cache=new ChatCache(dir),original=randomUUID();cache.setThread({id:original,name:'主路',cwd:dir,imported:true,historyComplete:true});for(const [i,text] of ['第一问','第二问','不应进入支路的第三问'].entries())cache.saveTurn(original,q('t'+i,text));const fake=new FakeEngine(),runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake});await runtime.connect();const child=(await runtime.call('thread/fork',{threadId:original,lastTurnId:'t1'})).thread;assert.equal(cache.turns(child.id).length,2);await runtime.sendPrompt(child.id,'支路问题',{model:'fixture',thinking:'medium'});const sent=fake.calls.find(c=>c.method==='turn/start');assert.equal(sent.p.model,'fixture');assert.equal(sent.p.effort,'medium');assert.match(sent.p.input[0].text,/第一问/);assert.doesNotMatch(sent.p.input[0].text,/第三问/);assert.notEqual(sent.p.threadId,original);assert.equal(fake.calls.some(c=>c.method==='thread/resume'&&c.p.threadId===original),false);fake.complete();assert.equal(cache.turns(child.id).at(-1).status,'completed');runtime.close();cache.close();
});
test('同一路生成中补充问题排队，完成后继续，独立缓存保留两轮答案',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-queue-')),cache=new ChatCache(dir),fake=new FakeEngine(),runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake}),id=randomUUID();cache.setThread({id,name:'主路',cwd:dir,historyComplete:true});await runtime.connect();await runtime.sendPrompt(id,'第一问');assert.equal((await runtime.sendPrompt(id,'补充问题')).status,'queued');assert.equal(fake.calls.filter(c=>c.method==='turn/start').length,1);fake.complete();await new Promise(r=>setImmediate(r));assert.equal(fake.calls.filter(c=>c.method==='turn/start').length,2);fake.complete();const turns=cache.turns(id);assert.equal(turns.length,2);assert.match(turns[0].items.find(i=>i.type==='agentMessage').text,/模拟/);assert.equal(turns[1].items[0].content[0].text,'补充问题');runtime.close();cache.close();
});
test('地图导入保留框、标题与标注，重命名会话及附件引用，重复导入独立，来源对象不被改写',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-import-')),cache=new ChatCache(dir),runtime=new StandaloneRuntime({cache,directory:dir}),map=await createMapServer({rpc:runtime,desktop:desktopAdapter(runtime),directory:dir,workspace:dir,nativeProjects:[]});runtime.map=map;t.after(()=>{cache.close();return new Promise(r=>map.server.close(r));});const old=randomUUID(),asset=randomUUID(),frame=randomUUID();const source={format:'talk-map-project',version:1,project:{name:'原项目',cwd:dir,board:{nodes:[{id:old,title:'标题',cwd:dir,x:50,y:60}],edges:[],frames:[{id:frame,name:'区域',color:'green',x:0,y:0,width:500,height:500}],cardViews:{[old+':turn:t1']:{title:'自定义标题',annotations:[{id:randomUUID(),note:'我的笔记'}]}},documents:[{id:'file:'+asset,uploadId:asset,title:'file.txt',kind:'file',file:{name:'file.txt',url:'/api/attachment/'+asset},x:500,y:60}]}},histories:{[old]:[{id:'t1',status:'completed',items:[{role:'user',text:'原始问题'},{role:'assistant',text:'原始回答'}]}]},attachments:[{id:asset,name:'file.txt',encoding:'base64',data:Buffer.from('资料').toString('base64')}]};const original=JSON.stringify(source);const a=await importMap(source,{map,cache,directory:dir}),b=await importMap(source,{map,cache,directory:dir});assert.equal(JSON.stringify(source),original);const ba=map.store.board(a.projectId),bb=map.store.board(b.projectId);assert.equal(ba.frames[0].id,frame);assert.notEqual(ba.nodes[0].id,old);assert.notEqual(ba.nodes[0].id,bb.nodes[0].id);assert.equal(ba.cardViews[ba.nodes[0].id+':turn:t1'].title,'自定义标题');assert.equal(ba.cardViews[ba.nodes[0].id+':turn:t1'].annotations[0].note,'我的笔记');assert.equal(cache.turns(ba.nodes[0].id)[0].items[0].content[0].text,'原始问题');assert.notEqual(ba.documents[0].uploadId,asset);assert.equal(a.complete,1);assert.equal(cache.binding(ba.nodes[0].id),undefined);
});
test('离线仅布局的地图如实提示历史不完整，不把片段冒充真实历史发送',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-layout-')),cache=new ChatCache(dir),fake=new FakeEngine(),runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake}),map=await createMapServer({rpc:runtime,directory:dir,workspace:dir,nativeProjects:[]});runtime.map=map;t.after(()=>{runtime.close();cache.close();return new Promise(r=>map.server.close(r));});const r=await importMap({project:{name:'旧地图',cwd:dir},board:{nodes:[{id:randomUUID(),title:'问题',cwd:dir}],edges:[]}},{map,cache,directory:dir});const id=map.store.board(r.projectId).nodes[0].id;assert.equal(r.incomplete,1);await runtime.connect();await assert.rejects(runtime.sendPrompt(id,'继续'),/只有布局/);assert.equal(fake.calls.some(c=>c.method==='turn/start'),false);
});

test('没有会话编号的引擎通知不会破坏本地后台',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-global-')),cache=new ChatCache(dir),fake=new FakeEngine(),runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake});await runtime.connect();assert.doesNotThrow(()=>fake.emit('notification',{method:'account/rateLimits/updated',params:{}}));assert.equal(cache.thread(undefined),null);assert.equal(cache.logical(undefined),undefined);runtime.close();cache.close();
});

test('画布提交到独立引擎再读回详情，重发同一请求不重复调用模型',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-submit-')),cache=new ChatCache(dir),fake=new FakeEngine(),runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake}),map=await createMapServer({rpc:runtime,desktop:desktopAdapter(runtime),directory:dir,workspace:dir,nativeProjects:[],forkRpcFactory:()=>runtime});runtime.map=map;t.after(()=>{runtime.close();cache.close();return new Promise(r=>map.server.close(r));});await runtime.connect();const project=map.store.project(),requestId=randomUUID(),p={projectId:project.id,kind:'new',requestId,text:'模拟端到端问题',model:'fixture',thinking:'medium',x:180,y:100};const a=await map.actions.submit(p),again=await map.actions.submit(p);assert.equal(a.id,again.id);assert.equal(fake.calls.filter(c=>c.method==='turn/start').length,1);fake.complete();const detail=await map.actions.history({projectId:project.id,id:a.id,turnId:'generated-1'});assert.equal(detail.turns.length,1);assert.match(JSON.stringify(detail.turns),/模拟端到端问题/);assert.match(JSON.stringify(detail.turns),/模拟测试回复/);assert.ok(map.store.board(project.id).nodes.some(n=>n.id===a.id));
});

test('画布分支保留母卡片锚点，详情只展示本支路问题，后续沿本支路继续',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-branch-')),cache=new ChatCache(dir),fake=new FakeEngine(),runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake}),map=await createMapServer({rpc:runtime,desktop:desktopAdapter(runtime),directory:dir,workspace:dir,nativeProjects:[],forkRpcFactory:()=>runtime});runtime.map=map;t.after(()=>{runtime.close();cache.close();return new Promise(r=>map.server.close(r));});await runtime.connect();const projectId=map.store.project().id;
  const parent=await map.actions.submit({projectId,kind:'new',requestId:randomUUID(),text:'主路原始问题'});fake.complete();
  const branch=await map.actions.submit({projectId,kind:'branch',id:parent.id,turnId:'generated-1',requestId:randomUUID(),text:'支路独立问题'});fake.complete();assert.notEqual(branch.id,parent.id);assert.equal(map.store.board(projectId).nodes.find(n=>n.id===branch.id).parentId,parent.id);
  const overview=await map.actions.overview({projectId,id:branch.id});assert.ok(overview.turns.some(v=>v.question.includes('支路独立问题')));assert.equal(overview.turns.some(v=>v.question.includes('主路原始问题')),false);
  await map.actions.submit({projectId,kind:'continue',id:branch.id,turnId:'generated-2',requestId:randomUUID(),text:'支路继续问题'});fake.complete();const sent=fake.calls.filter(c=>c.method==='turn/start');assert.equal(sent[1].p.threadId,sent[2].p.threadId);assert.notEqual(sent[0].p.threadId,sent[1].p.threadId);
});


test('不同主路的追问合路后，来源直接指向新回答，后续追问不改线',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-merge-')),cache=new ChatCache(dir),fake=new FakeEngine();
  const runtime=new StandaloneRuntime({cache,directory:dir,rpcFactory:()=>fake});
  const map=await createMapServer({rpc:runtime,desktop:desktopAdapter(runtime),directory:dir,workspace:dir,nativeProjects:[]});
  runtime.map=map;
  t.after(()=>{runtime.close();cache.close();return new Promise(r=>map.server.close(r));});
  await runtime.connect();
  const projectId=map.store.project().id;
  async function send(text,params={}){
    const result=await map.actions.submit({kind:'new',projectId,requestId:randomUUID(),text,...params});
    fake.complete();
    await map.actions.overview({projectId,id:result.id});
    return {id:result.id,turnId:'generated-'+fake.sequence};
  }
  const a=await send('独立问题甲'),b=await send('独立问题乙');
  const merge=await send('对比两个回答',{mergeSources:[a,b],x:960,y:80});
  const key=s=>s.id+':turn:'+s.turnId;
  const verify=async()=>{
    const graph=await map.actions.layoutSnapshot({projectId});
    assert.deepEqual(graph.edges.filter(e=>e.merge).map(e=>[e.from,e.to]),[[key(a),key(merge)],[key(b),key(merge)]]);
    assert.ok(!graph.edges.some(e=>e.from===key(a)&&e.to===key(b)));
  };
  assert.ok(!map.store.board(projectId).edges.some(e=>e.from===a.id&&e.to===b.id));
  await verify();
  await send('继续合路',{...merge,kind:'continue'});
  await verify();
});

test('退出时后台 IPC 已关闭或异步断开均不会抛出未捕获错误',async()=>{
  const {sendWorker}=await import('../src/lifecycle.cjs');assert.doesNotThrow(()=>sendWorker(null,{type:'shutdown'}));assert.doesNotThrow(()=>sendWorker({connected:false},{type:'shutdown'}));let seen=false;assert.doesNotThrow(()=>sendWorker({connected:true,send(_msg,callback){callback(Error('channel closed'));}},{type:'shutdown'},()=>seen=true));assert.equal(seen,true);
});
