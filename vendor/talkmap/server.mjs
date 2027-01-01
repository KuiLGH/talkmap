import {noteVersion} from './public/vendor/reading-writes.mjs';
import {textBlocks} from './lib/text-blocks.mjs';
import {applyReadingChange} from './public/vendor/reading-model.mjs';
import {StorageManager} from './lib/storage.mjs';
import {ReferenceRegistry,revealFile,openDirectory} from './lib/references.mjs';
import {webReference,referenceLabel} from './public/reference-links.mjs';
import {bindFrameMembership,cardInFrame,registerCards,updateMembership,validateFrame,frameAt,frameContains,arrangeFrameCards} from './public/vendor/map-frames.mjs';
import {fusionKey,fusionEndpoints,fusionIsLocked,chronological,questionText,projectCards,fusionGraph} from './public/map-model.mjs';
import {projectResourceEdges,resourceCards} from './public/resources-model.mjs';
import http from 'node:http';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes, randomUUID, timingSafeEqual,createHash } from 'node:crypto';
import { CodexRPC } from './lib/rpc.mjs';
import {publicQuestions} from './public/vendor/ordinary-questions.mjs';
import { ProjectStore, metadata, cleanTurns, addNode, pathKey } from './lib/store.mjs';
import {MediaRegistry} from './lib/media.mjs';
import {summarizeTurn,normalizeTurn} from './lib/turns.mjs';
import {DesktopTools} from './lib/desktop.mjs';
import {ResourceSync} from './lib/resources.mjs';
import {openCodex} from './lib/launch.mjs';
import {UploadStore,MAX_UPLOAD} from './lib/uploads.mjs';
import {DocumentPreview} from './lib/documents.mjs';
import {mergeContext} from './lib/merge-context.mjs';
import {applySubmissionPlacement,containSubmissionFrame,submissionTurnBindings} from './lib/placement.mjs';
import {executionOptions,usageSummary} from './lib/execution.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const stateDir = process.env.TALK_MAP_DATA || join(homedir(), '.codex', 'talk-map');
// A portable release carries its own build ID. Local updates can replace
// individual application files without repackaging or changing the version.
export async function welcomeBuildId(base=root){
  const project=join(base,'..','..');
  const pkg=JSON.parse(await readFile(join(project,'package.json'),'utf8'));
  if(/^[0-9a-f-]{36}$/.test(pkg.talkMapBuild))return pkg.talkMapBuild;
  const hash=createHash('sha256');
  for(const folder of [join(project,'src'),base,join(base,'lib'),join(base,'public'),join(base,'public','vendor')]){
    const files=(await readdir(folder,{withFileTypes:true})).filter(f=>f.isFile()&&/\.(?:[cm]?js|css|html|py|png)$/.test(f.name))
      .map(f=>f.name).sort();
    const contents=await Promise.all(files.map(name=>readFile(join(folder,name))));
    for(const [index,bytes] of contents.entries())hash.update(files[index]).update(bytes);
  }
  return hash.digest('hex').slice(0,20);
}
import {selectedContext} from './lib/selected-context.mjs';
export async function createMapServer({ rpc, desktop=null, directory = stateDir, token = randomBytes(32).toString('hex'), workspace = process.cwd(), nativeProjects, port=0, forkRpcFactory, visualizationRoot,sessionRoots }) {
  if(!nativeProjects){nativeProjects=[];try{let cursor;do{const page=await rpc.call('project/list',{limit:100,...(cursor?{cursor}:{})});nativeProjects.push(...page.data);cursor=page.nextCursor;}while(cursor);}catch{}}
  const buildId=welcomeBuildId().catch(()=>null);
  const store = new ProjectStore(join(directory, 'board.json')); await store.load({workspace,nativeProjects});
  await store.update(data=>{for(const p of data.projects)for(const s of Object.values(p.board.submissions||{}))if(s.phase==='sending'&&s.threadId&&/already has an active writer/i.test(s.error||'')){s.phase='created';s.retryable=true;}},{onlyIfChanged:true});
  const resources=new ResourceSync({store,getDesktop:()=>desktop,rpc});
  const references=new ReferenceRegistry();
  const media=new MediaRegistry({visualizationRoot});
  const visualizationNonce=createHash('sha256').update('talk-map-visual-csp:'+token).digest('base64');
  const uploads=new UploadStore(directory),documents=new DocumentPreview(uploads,{cacheLimit:(store.data.storageSettings?.memoryMiB||64)*1048576});
  const storage=new StorageManager({store,uploads,documents,sessionRoots,getThreadIds:async()=>{if(desktop?.storageThreadIds)return desktop.storageThreadIds();if(!desktop?.available)throw Error('客户端未连接，无法验证所有聊天引用');return (await Promise.all([resources.threads(desktop),resources.threads(desktop,{archived:true})])).flat().map(t=>t.id).filter(id=>/^[a-f0-9-]{36}$/i.test(id));}});
  const live = new Map(), approvals = new Map(), resumed = new Set(), busy = new Set();
  const resourceQueues=new Map();
  async function resourceEdit(projectId,fn){const prior=resourceQueues.get(projectId)||Promise.resolve(),job=prior.catch(()=>{}).then(fn);resourceQueues.set(projectId,job);try{return await job;}finally{if(resourceQueues.get(projectId)===job)resourceQueues.delete(projectId);}}
  const submissions=new Map(),desktopReads=new Map(),readStates=new Map();
  forkRpcFactory??=()=>rpc instanceof CodexRPC?new CodexRPC({args:['app-server']}):rpc;
  let connected = true;
  let executionCache=null,executionJob=null;
  const nodeFor = (id,projectId) => { const n = store.board(projectId).nodes.find(n => n.id === id); if (!n) throw new Error('此会话不在当前项目画布中'); return n; };
  let epoch=0;
  rpc.on('connected',()=>{connected=true;});
  rpc.on('disconnect', () => {
    epoch++;connected=false;approvals.clear();resumed.clear();desktopReads.clear();
    // Desktop sends and their deduplication state outlive the reader RPC.
    for(const [id,state] of live)if(state.execution!=='desktop')live.delete(id);
  });
  rpc.on('notification', msg => {
    const p=msg.params||{},id=p.threadId||p.thread?.id;
    if(msg.method==='serverRequest/resolved'){
      for(const [key,a] of approvals)if(a.requestId===p.requestId&&(!id||a.threadId===id)&&
          (!p.turnId||p.turnId===a.turnId))approvals.delete(key);
      return;
    }
    if(!id)return;
    if(msg.method==='turn/started'){
      for(const [key,a] of approvals)if(a.threadId===id&&a.turnId!==p.turn.id)approvals.delete(key);
    }
    const state = live.get(id) || { status: 'idle', turnId: null, text: '', items: [] };
    if (msg.method === 'turn/started') { state.status = 'active'; state.turnId = p.turn.id; state.text = ''; state.items = []; state.error = null; }
    if (msg.method === 'item/agentMessage/delta') { state.status = 'active'; state.text += p.delta || ''; }
    if(msg.method==='turn/completed'&&state.turnId&&state.turnId!==p.turn.id){
      for(const [key,a] of approvals)if(a.threadId===id&&a.turnId===p.turn.id)approvals.delete(key);
      return;
    }
    if (msg.method === 'turn/completed') {
      state.status = p.turn.status === 'failed' ? 'failed' : 'idle'; state.error = p.turn.error?.message || null;
      for (const [key, a] of approvals) if (a.threadId === id&&(!a.params?.turnId||a.params.turnId===p.turn.id)) approvals.delete(key);
      const text = state.text; if (text) store.update(data => {for(const project of data.projects){const n=project.board.nodes.find(n=>n.id===id);if(n)n.excerpt=text.slice(-1600);}}).catch(() => {});
    }

    if (msg.method === 'error') state.error = p.error?.message || '会话发生错误';
    live.set(id, state);
  });
  rpc.on('request', (msg,origin) => {
    const issued=epoch;
    // Direct CodexRPC instances have a fixed transport. ClientRuntime must
    // supply the original sender and must never use its mutable send method.
    if('generation' in rpc&&(!origin||rpc.generation!==origin.generation))return;
    const owner=origin??{current:()=>issued===epoch&&connected,send:m=>rpc.send(m)};
    if(!owner.current())return;
    const known = ['item/commandExecution/requestApproval','item/fileChange/requestApproval','item/tool/requestUserInput'];
    if (!known.includes(msg.method)) { owner.send({ id: msg.id, error: { code: -32601, message: 'Talk Map does not implement this client request. Use the native Codex client for this operation.' } }); return; }
    const params=structuredClone(msg.params||{});
    const {threadId,turnId}=params;
    const projects=store.data.projects.filter(p=>!p.localSnapshot&&p.board.nodes.some(n=>n.id===threadId));
    if(projects.length!==1||!threadId||!turnId||msg.id==null)return;
    const state=live.get(threadId);
    if(state?.turnId===turnId&&['idle','failed'].includes(state.status))return;
    if(state?.status==='active'&&state.turnId&&state.turnId!==turnId)return;
    for(const [key,a] of approvals)if(a.requestId===msg.id){
      // Ambiguous concurrent reuse must not authorize either action.
      approvals.delete(key);return;
    }
    const key=randomUUID();
    approvals.set(key,{key,owner,issued,projectId:projects[0].id,method:msg.method,
      requestId:msg.id,threadId,turnId,params});
  });
  async function exclusive(id, fn) {
    if (busy.has(id)) throw new Error('上一项操作尚未完成'); busy.add(id); try { return await fn(); } finally { busy.delete(id); }
  }
  async function turns(id, cursor, limit=12) {
    let result;
    try { result=await rpc.call('thread/turns/list', { threadId: id, limit, itemsView: 'full', sortDirection: 'desc', ...(cursor ? { cursor } : {}) }); }
    catch (e) {
      if (cursor) throw e;
      const r = await rpc.call('thread/read', { threadId: id, includeTurns: true });
      result={ data: [...(r.thread.turns || [])].reverse(), nextCursor: null };
    }
    const entries=store.data.projects.flatMap(p=>Object.values(p.board.submissions||{})).filter(s=>s.threadId===id&&s.turnId);
    result.data=result.data.map(t=>normalizeTurn(t,entries.find(s=>s.turnId===t.id)?.question||''));return result;
  }
  const blocks=textBlocks(store,uploads,resourceEdit);
  const actions = {
    parkText:blocks.park,unparkText:blocks.unpark,
    async storageStats(){const s=await storage.snapshot([],{verify:false});return {...s,files:undefined,candidates:undefined,candidateCount:s.candidates.length,candidateBytes:s.candidates.reduce((n,f)=>n+f.bytes,0)};},
    async storageLimit(p){if(![16,32,64,128,256].includes(p.memoryMiB))throw Error('缓存容量无效');await store.update(data=>{data.storageSettings={...data.storageSettings,memoryMiB:p.memoryMiB};});documents.cache.setLimit(p.memoryMiB*1048576);return {memoryMiB:p.memoryMiB};},
    async storageClearMemory(){documents.cache.clear();return {};},
    async storageCleanupPlan(p){if(p.protectedIds&&(!Array.isArray(p.protectedIds)||p.protectedIds.length>20000))throw Error('草稿附件引用数量过多，已停止清理');return storage.cleanupPlan(p.protectedIds||[]);},
    async storageCleanup(p){if(p.confirm!==true)throw Error('请先确认清理范围');if(p.protectedIds&&(!Array.isArray(p.protectedIds)||p.protectedIds.length>20000))throw Error('草稿附件引用数量过多，已停止清理');return storage.cleanup(p.id,p.protectedIds||[]);},
    async storageProjectPlan(p){const b=store.board(p.projectId);if(Object.values(b.submissions||{}).some(s=>s.phase==='sending'||s.phase==='created')||b.nodes.some(n=>live.get(n.id)?.status==='active'))throw Error('项目有正在执行的提问，请完成后再删除地图');return storage.projectPlan(p.projectId,p.mode);},
    async storageProjectExport(p){const plan=storage.require(p.id,'project'),project=structuredClone(store.project(plan.projectId)),histories={};let total=Buffer.byteLength(JSON.stringify(project));
      for(const n of project.board.nodes){let cursor;const all=[];for(let i=0;i<100;i++){const r=await actions.history({projectId:project.id,id:n.id,cursor});all.unshift(...r.turns);if(!r.nextCursor){cursor=null;break;}cursor=r.nextCursor;}if(cursor)throw Error('聊天历史读取不完整，已停止导出与删除');histories[n.id]=all;total+=Buffer.byteLength(JSON.stringify(all));if(total>64*1048576)throw Error('导出超过 64 MB，请先按区域分别导出');}
      const referenced=new Set(JSON.stringify({project,histories}).match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gi)||[]),attachments=[];
      for(const f of await storage.inventory())if(f.projectId===project.id&&referenced.has(f.id)){const file=await uploads.get(f.id,project.id),bytes=await readFile(file.path);total+=Math.ceil(bytes.length*4/3);if(total>64*1048576)throw Error('含附件导出超过 64 MB，尚未删除地图');attachments.push({id:f.id,name:f.name,encoding:'base64',data:bytes.toString('base64')});}
      storage.markExport(p.id);return {format:'talk-map-project',version:1,exportedAt:new Date().toISOString(),project,histories,attachments};},
    async storageProjectDelete(p){if(p.confirm!==true)throw Error('请先确认删除地图');const b=store.board(storage.require(p.id,'project').projectId);if(Object.values(b.submissions||{}).some(s=>s.phase==='sending'||s.phase==='created')||b.nodes.some(n=>live.get(n.id)?.status==='active'))throw Error('项目有正在执行的提问，请完成后再删除地图');return resources.mutation(()=>storage.deleteProject(p.id,{exportSaved:p.exportSaved===true}));},
    async storageProjectRestore(p){await store.update(data=>{const project=data.projects.find(v=>v.id===p.projectId);if(!project)throw Error('项目不存在');delete project.mapExcludedThreadIds;delete project.mapDeletedAt;});await resources.refresh({force:true});return {};},
    async health(){return {connected,desktop:{available:!!desktop?.available}};},
    async session(){return {authorized:true};},
    async state(p={}) {await desktop?.ensureConnected?.();await resources.refresh();const available=store.summaries(),requested=p.projectId||store.data.defaultProjectId;const selectedId=available.find(p=>p.id===requested)?.id||available[0]?.id;const project=selectedId?store.project(selectedId):{id:null,cwd:'',board:{nodes:[],edges:[],camera:{x:90,y:100,zoom:1}}};const ids=new Set(project.board.nodes.map(n=>n.id));
      if(desktop?.available)for(const id of [...new Set([...(p.watchIds||[]).filter(id=>ids.has(id)).slice(0,6),...[...live].filter(([id,s])=>ids.has(id)&&s.execution==='desktop'&&(s.status==='active'||s.awaiting)).map(([id])=>id)])].slice(0,8)){
        const previous=desktopReads.get(id);if(previous&&Date.now()-previous<1500)continue;desktopReads.set(id,Date.now());
        try{
          const hasSupplements=Object.values(project.board.submissions||{}).some(s=>s.threadId===id&&s.phase==='sent'&&s.supplement&&!s.turnId);
          const r=await desktop.call('read_thread',{threadId:id,turnLimit:hasSupplements?10:1,includeOutputs:false,maxOutputCharsPerItem:20000}),turn=r.turns?.[0],old=live.get(id)||{};
          if(turn?.id)for(const [key,a] of approvals){
            if(a.threadId===id&&(turn.id!==a.turnId||['completed','failed','interrupted'].includes(turn.status)))approvals.delete(key);
          }
          const entries=Object.entries(project.board.submissions||{}).filter(([,s])=>s.threadId===id&&s.phase==='sent');
          const matched=entries.find(([,s])=>s.turnId===turn?.id)||entries.find(([,s])=>!s.supplement&&!s.turnId&&s.previousTurnId!==turn?.id);
          if(old.awaiting&&(!turn?.id||turn.id===old.previousTurnId)){
            if(Date.now()-old.sentAt>60000)live.set(id,{...old,status:'waiting',readError:'客户端尚未确认本次请求，请在 Codex 核对；地图会继续同步。'});
            continue;
          }
          let publicTurn=normalizeTurn(turn||{},matched?.[1].question||(turn?.id===old.turnId||old.awaiting?old.question:'')||'');
          if(turn?.id&&!summarizeTurn(publicTurn).hasUser)try{const raw=await turns(id,null,1);if(raw.data[0]?.id===turn.id)publicTurn=raw.data[0];}catch{}
          const summary=summarizeTurn(publicTurn);
          // A running chat may consume a supplement in the current turn or queue
          // a later turn. Bind only to observed user text, never to an unrelated reply.
          const pendingSupplements=entries.filter(([,s])=>s.supplement&&!s.turnId);
          if(pendingSupplements.length){
            let observed=[publicTurn,...(r.turns||[]).slice(1).map(t=>normalizeTurn(t))];
            if(observed.some(t=>!summarizeTurn(t).hasUser))try{const stored=await turns(id,null,12);observed=[...observed,...stored.data];}catch{}
            const observedInputs=observed.map(t=>({id:t.id,text:(t.items||[]).filter(i=>i.type==='userMessage').flatMap(i=>i.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n')}));
            const bindings=pendingSupplements.map(([key,s])=>[key,observedInputs.find(t=>s.text?.trim()&&t.text.includes(s.text.trim()))?.id]).filter(([,turnId])=>turnId);
            if(bindings.length)await store.updateBoard(project.id,b=>{for(const [key,turnId] of bindings)if(b.submissions[key]){b.submissions[key].turnId=turnId;applySubmissionPlacement(b,key,turnId);}});
          }
          const question=summary.question||old.question||'';
          if(matched&&!matched[1].turnId&&turn?.id)await store.updateBoard(project.id,b=>{const s=b.submissions[matched[0]];if(s)s.turnId=turn.id;const owner=b.nodes.find(n=>n.id===id);if(owner?.mergeSources&&!owner.mergeTurnId)owner.mergeTurnId=turn.id;for(const view of Object.values(b.cardViews||{}))for(const a of view.annotations||[])if(a.branchThreadId===id&&!a.branchTurnId)a.branchTurnId=turn.id;applySubmissionPlacement(b,matched[0],turn.id);});
          const messages=turn?.items?.filter(i=>i.type==='agentMessage'&&i.text)||[],answer=messages.findLast(i=>i.phase==='final_answer')||messages.at(-1);
          const active=['completed','failed','interrupted'].includes(turn?.status)?false:r.thread?.status?.type==='active'||['inProgress','in_progress'].includes(turn?.status);
          const flags=r.thread?.status?.activeFlags||[];
          const waitingQuestions=active&&turn?.id&&flags.includes('waitingOnUserInput')&&!flags.includes('waitingOnApproval')?publicQuestions(turn.items?.findLast(i=>i.type==='agentMessage')?.questions):[];
          live.set(id,{...old,awaiting:false,execution:'desktop',readError:null,waitingQuestions,awaitingInput:!!turn?.id&&active&&(r.thread?.status?.activeFlags||[]).includes('waitingOnUserInput'),awaitingApproval:!!turn?.id&&active&&(r.thread?.status?.activeFlags||[]).includes('waitingOnApproval'),status:active?'active':turn?.status==='failed'?'failed':'idle',turnId:turn?.id||old.turnId,answerId:answer?.id,text:answer?.text||'',truncated:!!answer?.textTruncated,question,error:turn?.error?.message||null});
        }catch(e){const old=live.get(id)||{status:'idle',turnId:null,text:''};live.set(id,{...old,execution:'desktop',awaitingInput:false,awaitingApproval:false,waitingQuestions:[],readError:e.message});}
      }
      return {board:project.id?store.board(project.id):project.board,projectId:project.id,projects:available,sync:{...resources.status},live:Object.fromEntries([...live].filter(([id])=>ids.has(id))),approvals:[...approvals.values()].filter(a=>a.projectId===project.id&&ids.has(a.threadId)&&a.owner.current()).map(({key,method,threadId,params})=>({key,method,threadId,params:structuredClone(params)})),connected,desktop:{available:!!desktop?.available,reason:desktop?.reason??'请从 Codex 中重新打开地图以连接客户端'},workspace:project.cwd};},
    async projects() {await resources.refresh();return {projects:store.summaries(),defaultProjectId:store.data.defaultProjectId,sync:{...resources.status}};},
    async sync(){await resources.refresh({force:true});return {projects:store.summaries(),sync:{...resources.status}};},
    async projectAdd(p){if(typeof p.cwd!=='string'||!isAbsolute(p.cwd)||!p.cwd.trim())throw new Error('请输入项目的完整文件夹路径');let project;await store.update(data=>{project=store.ensure(p.cwd,p.name?.trim()?.slice(0,100)||null,null,[p.cwd],data);});return {projectId:project.id};},
    async threads(p) {
      const project=store.project(p.projectId);let cursor=p.cursor;const data=[],seen=new Set();let pages=0;
      do{const result=await rpc.call('thread/list',{limit:40,sortKey:'updated_at',modelProviders:[],sourceKinds:['cli','vscode','appServer'],...(cursor?{cursor}:{})});for(const thread of result.data){if(!seen.has(thread.id)&&store.find(thread.cwd,thread.projectId)?.id===project.id){data.push(metadata(thread));seen.add(thread.id);}}if(result.nextCursor===cursor)break;cursor=result.nextCursor;pages++;}while(cursor&&data.length<40&&pages<5);
      return {data,nextCursor:cursor||null};
    },
    async history(p) {
      nodeFor(p.id,p.projectId);let newerTail=null,actualCursor=p.cursor,result=await turns(p.id,actualCursor,p.turnId?40:12);if(p.turnId&&(p.route||!result.data.some(t=>t.id===p.turnId))){actualCursor=null;for(let i=0;i<50;i++){result=await turns(p.id,actualCursor,40);if(result.data.some(t=>t.id===p.turnId)||!result.nextCursor)break;newerTail=result.data.at(-1);actualCursor=result.nextCursor;}} 
      const source=p.turnId?result.data.filter(t=>t.id===p.turnId):result.data;
      if(p.turnId&&!source.length)throw new Error('该轮内容已变化，请刷新地图后重试');
      const history=cleanTurns(source).reverse().map(t=>({...t,ordinal:-Number(actualCursor||0)-result.data.findIndex(v=>v.id===t.id)}));for(const turn of history)for(const item of turn.items)if(item.role==='user')item.files=await uploads.references(item.text);
      references.prepare(store.project(p.projectId).id,history);await media.prepare(history);for(const turn of history)for(const item of turn.items)for(const f of item.files||[])if(f.isImage&&!item.images.some(i=>i.source?.includes(f.id)))item.images.push({url:f.url,alt:f.name});
      let route;if(p.route&&p.turnId){const at=result.data.findIndex(t=>t.id===p.turnId),raw=[...(at===0&&newerTail?[newerTail]:[]),...result.data.slice(Math.max(0,at-1),at+2)];if(at===result.data.length-1&&result.nextCursor){const older=await turns(p.id,result.nextCursor,1);if(older.data[0])raw.push(older.data[0]);}const inherited=new Set(nodeFor(p.id,p.projectId).inheritedTurnIds||[]);route=raw.map(summarizeTurn).filter(t=>!inherited.has(t.id)&&(t.hasUser||t.hasImage)).reverse().map(t=>({id:p.id,turnId:t.id,pageCursor:actualCursor??null,snapshot:t}));if(!result.nextCursor&&route.length&&raw.some(t=>t.id===result.data.at(-1)?.id))route[0].snapshot.threadStart=true;}
      return { turns:history, nextCursor: p.turnId?null:result.nextCursor || null,...(route?{route}:{}) };
    },
    async fuseCards(p){
      const b=store.board(p.projectId),refs=[p.target,p.source];
      for(const r of refs)if(!r||typeof r.turnId!=='string'||!r.turnId||r.turnId.length>200)throw Error('融合来源无效');else nodeFor(r.id,p.projectId);
      if(fusionKey(p.target)===fusionKey(p.source))throw Error('请选择两张不同卡片');
      for(const r of refs)for(const [key,view] of Object.entries(b.cardViews||{}))if(key!==fusionKey(r)&&view.fusionMembers?.some(m=>fusionKey(m)===fusionKey(r)))throw Error('来源已经融合，请刷新后选择融合卡片');
      const expected=JSON.stringify(refs.map(r=>b.cardViews?.[fusionKey(r)]?.fusionMembers||null));
      const members=[...new Map(refs.flatMap(r=>b.cardViews?.[fusionKey(r)]?.fusionMembers||[r]).map(r=>[fusionKey(r),{id:r.id,turnId:r.turnId,pageCursor:r.pageCursor??null}])).values()];
      if(members.length>50)throw Error('一张融合卡片最多包含 50 轮问答');
      for(const r of members){const h=await actions.history({...r,projectId:p.projectId,cursor:r.pageCursor,route:true});r.route=h.route;const owner=nodeFor(r.id,p.projectId);if(owner.parentId&&owner.branchAnchor?.turnId)r.parentRoute=(await actions.history({id:owner.parentId,turnId:owner.branchAnchor.turnId,projectId:p.projectId,route:true})).route;if(!h.turns.length||!['completed','failed','interrupted'].includes(h.turns[0].status))throw Error('请等所有来源回答完成后再融合');const t=h.turns[0],a=t.items.filter(i=>i.role==='assistant'),q=questionText(t.items.filter(i=>i.role==='user').map(i=>i.text).join('\n'));r.snapshot={status:t.status,startedAt:t.startedAt,nativeOrder:t.ordinal,ordinal:t.ordinal,question:q.slice(0,4000),answer:(a.findLast(i=>i.phase==='final_answer')||a.at(-1))?.text?.slice(0,2400)||'',title:q.slice(0,140),hasUser:true};}
      await store.updateBoard(p.projectId,board=>{if(JSON.stringify(refs.map(r=>board.cardViews?.[fusionKey(r)]?.fusionMembers||null))!==expected)throw Error('融合来源已变化，请刷新后重试');board.cardViews??={};const locked=refs.some(r=>fusionIsLocked(board.cardViews[fusionKey(r)],board));for(const view of Object.values(board.cardViews))if(view.fusionMembers?.some(r=>members.some(m=>fusionKey(m)===fusionKey(r))))delete view.fusionMembers;board.cardViews[fusionKey(p.target)]={...board.cardViews[fusionKey(p.target)],fusionMembers:members,fusionLocked:locked};});
      return {id:fusionKey(p.target)};
    },
    async splitFusion(p){nodeFor(p.id,p.projectId);return exclusive('desktop-project:'+store.project(p.projectId).id,async()=>{const prior=store.board(p.projectId),members=prior.cardViews?.[fusionKey(p)]?.fusionMembers;if(fusionIsLocked(prior.cardViews?.[fusionKey(p)],prior))throw Error('此跨主路融合卡片已提交追问或支路，不可拆分');for(const m of members||[]){if(!m.route)m.route=(await actions.history({...m,projectId:p.projectId,cursor:m.pageCursor,route:true})).route;const owner=nodeFor(m.id,p.projectId);if(!m.parentRoute&&owner.parentId&&owner.branchAnchor?.turnId)m.parentRoute=(await actions.history({id:owner.parentId,turnId:owner.branchAnchor.turnId,projectId:p.projectId,route:true})).route;}await store.updateBoard(p.projectId,b=>{const view=b.cardViews?.[fusionKey(p)];if(fusionIsLocked(view,b))throw Error('此跨主路融合卡片已提交追问或支路，不可拆分');if(view){if(p.member){const key=fusionKey(p.member);if(!fusionEndpoints(members).includes(key))throw Error('只能拆分时间最早或最晚的卡片');const remaining=members.filter(m=>fusionKey(m)!==key);view.splitMembers=members;delete view.fusionMembers;delete view.fusionLocked;if(remaining.length>1){const owner=remaining.some(m=>fusionKey(m)===fusionKey(p))?fusionKey(p):fusionKey(remaining[0]);b.cardViews[owner]={...b.cardViews[owner],fusionMembers:remaining};}const original=b.cardViews[key]??={};original.splitMembers=members;}else{view.splitMembers=members;delete view.fusionMembers;delete view.fusionLocked;}}});return {};});},
    async fusionHistory(p){
      nodeFor(p.id,p.projectId);const members=store.board(p.projectId).cardViews?.[fusionKey(p)]?.fusionMembers;if(!members?.length)throw Error('融合卡片已拆分，请重新打开');
      const all=[];for(const r of members){const h=await actions.history({...r,projectId:p.projectId,cursor:r.pageCursor});all.push(...h.turns.map(t=>({...t,threadId:r.id,sourceCardId:fusionKey(r)})));}
      return {turns:chronological(all),nextCursor:null};
    },
    async visualization(p){
      let url=p.url;if(p.path!==undefined){url=await media.visualization(p.path);if(!url)throw Error('图表文件不存在，或不在本机可视化目录中');}
      if(!/^\/visual\/[a-f0-9]{48}$/.test(url||''))throw Error('图表引用无效');const html=await media.readVisualization(url.slice(8));if(!html)throw Error('图表文件已移动，请刷新问答后重试');return {html,nonce:visualizationNonce};
    },
    async searchTurns(p){
      const n=nodeFor(p.id,p.projectId),query=String(p.query||'').trim().toLowerCase();
      if(!query||query.length>160)throw Error('请输入 1 至 160 个字');
      const batch=await turns(p.id,p.cursor,40),skip=new Set(n.inheritedTurnIds||[]),hits=[];
      for(const turn of batch.data){
        if(skip.has(turn.id))continue;
        const items=cleanTurns([turn])[0].items;
        const question=questionText(items.filter(i=>i.role==='user').map(i=>i.text).join(' '));
        if(!question&&!summarizeTurn(turn).hasImage)continue;
        const text=[question,...items.filter(i=>i.role==='assistant').map(i=>i.text)].join(' ');
        const i=text.toLowerCase().indexOf(query);
        if(i>=0)hits.push({id:turn.id,title:question.slice(0,100),snippet:text.slice(Math.max(0,i-34),i+query.length+55)});
      }
      return {hits,nextCursor:batch.nextCursor||null};
    },
    async overview(p){
      const n=nodeFor(p.id,p.projectId),result=await turns(p.id,p.cursor,40);
      const bindings=submissionTurnBindings(store.board(p.projectId),p.id,result.data);if(bindings.length)await store.updateBoard(p.projectId,b=>{for(const [key,turnId] of bindings){const entry=b.submissions[key];if(!entry||entry.turnId)continue;entry.turnId=turnId;applySubmissionPlacement(b,key,turnId);const owner=b.nodes.find(n=>n.id===p.id);if(owner?.mergeSources&&!owner.mergeTurnId)owner.mergeTurnId=turnId;for(const v of Object.values(b.cardViews||{}))for(const a of v.annotations||[])if(a.branchThreadId===p.id&&!a.branchTurnId)a.branchTurnId=turnId;}});
      const inherited=new Set(n.inheritedTurnIds||[]);
      const summaries=result.data.map(summarizeTurn).filter(t=>!inherited.has(t.id)).reverse();
      await rpc.annotateTurns?.(p.id,summaries);
      references.prepare(store.project(p.projectId).id,summaries.map(t=>({items:[{text:t.answer}]})));
      const prepared=await media.prepare(summaries.map(t=>({items:[{text:t.answer,images:[]}]})));
      const board=store.board(p.projectId),managed=Object.values(board.submissions||{}).some(s=>s.threadId===p.id&&s.placement);
      return {...(managed?{board}:{}),turns:summaries.map((t,i)=>({...t,imageMap:prepared[i].items[0].imageMap||{},visualizationMap:prepared[i].items[0].visualizationMap||{},pageCursor:p.cursor||null,nativeOrder:-Number(p.cursor||0)-result.data.findIndex(raw=>raw.id===t.id)})),nextCursor:result.nextCursor||null};
    },
    async resourceTile(p){
      const project=store.project(p.projectId);
      if(![p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<1e6))throw Error('位置无效');
      let source=project.board.documents?.find(d=>d.id===p.id&&['file','website'].includes(d.kind));
      let image;
      if(!source&&p.image){
        if(/^https:\/\//i.test(p.image))image=new URL(p.image).href;
        else{
          const attachment=String(p.image).match(/^\/api\/attachment\/([a-f0-9-]{36})$/i);
          let upload;
          if(attachment)upload=uploads.public(await uploads.get(attachment[1],project.id));
          else if(/^\/media\/[a-f0-9]{48}$/.test(p.image)){
            const file=await media.read(p.image.slice(7));
            if(file)upload=await uploads.save(project.id,'图片.'+file.type.split('/')[1],file.bytes);
          }
          if(!upload?.isImage)throw Error('无法保存这张图片，请重新打开原图');
          const result=await actions.documentAdd({projectId:project.id,uploadId:upload.id,readerOnly:true});
          source=store.board(project.id).documents.find(d=>d.id===result.id);
        }
      }
      if(!source&&!image)throw Error('找不到当前项目的资料');
      const id='tile:'+randomUUID(),size=156;
      await store.updateBoard(project.id,b=>{
        const title=String(source?.title||p.title||'图片').slice(0,160);
        const tile={id,kind:'shortcut',title,resourceId:source?.id,image,canvas:true,x:p.x-size/2,y:p.y-size/2};
        const view={x:tile.x,y:tile.y,width:size,height:size};
        view.frameId=frameAt(view,b.frames);
        const frame=b.frames?.find(f=>f.id===view.frameId);
        if(frame){
          tile.x=view.x=Math.max(frame.x+8,Math.min(view.x,frame.x+frame.width-size-8));
          tile.y=view.y=Math.max(frame.y+32,Math.min(view.y,frame.y+frame.height-size-8));
        }
        (b.documents??=[]).push(tile);
        (b.cardViews??={})[id]=view;
      });
      return {id};
    },
    async removeTile(p){
      await store.updateBoard(p.projectId,b=>{
        const i=b.documents?.findIndex(d=>d.kind==='shortcut'&&d.id===p.id);
        if(!(i>=0))throw Error('找不到资料方块');
        b.documents.splice(i,1);
        delete b.cardViews?.[p.id];
        b.edges=b.edges.filter(e=>e.from!==p.id&&e.to!==p.id);
      });
      return {removed:true};
    },
    async documentAdd(p){return resourceEdit(store.project(p.projectId).id,async()=>{
      if([p.x,p.y].some(v=>v!==undefined&&(!Number.isFinite(v)||Math.abs(v)>1000000)))throw Error('文件卡片位置无效');
      const project=store.project(p.projectId),f=await uploads.get(p.uploadId,project.id),hash=f.contentHash||createHash('sha256').update(await readFile(f.path)).digest('hex');let existing;
      for(const d of project.board.documents||[]){if(d.kind!=='file')continue;let h=d.contentHash;if(!h)try{const old=await uploads.get(d.uploadId,project.id);h=old.contentHash||createHash('sha256').update(await readFile(old.path)).digest('hex');}catch{}if(h===hash){existing=d;break;}}
      const info=existing?null:await documents.info(f.id,project.id);if(info&&!info.count)throw Error('文件没有可阅读页面');const id=existing?.id||'file:'+f.id;
      await store.updateBoard(project.id,b=>{b.documents??=[];let d=b.documents.find(d=>d.id===id);if(!d){d={id,uploadId:f.id,title:f.name,file:uploads.public(f),pageCount:info.count,format:info.format,summary:info.summary,coverUrl:info.coverUrl,contentHash:hash,x:p.x??86,y:p.y??82,kind:'file',createdAt:Date.now(),canvas:p.readerOnly!==true};b.documents.push(d);}else if(!p.readerOnly&&d.canvas===false){d.canvas=true;d.x=p.x??86;d.y=p.y??82;}if(!p.readerOnly&&b.cardViews?.[id])b.cardViews[id].hidden=false;});return {id,reused:!!existing};
    });},
    async referenceOpen(p){
      const project=store.project(p.projectId),url=webReference(p.value);
      if(url)return resourceEdit(project.id,async()=>{let d=store.board(project.id).documents?.find(d=>d.kind==='website'&&d.url===url);if(!d){d={id:'web:'+randomUUID(),title:typeof p.title==='string'&&p.title.trim()?p.title.trim().slice(0,200):referenceLabel(url),kind:'website',url,canvas:false,x:86,y:82,createdAt:Date.now()};await store.updateBoard(project.id,b=>{b.documents??=[];b.documents.push(d);});}return {id:d.id};});
      const f=await references.read(project.id,p.value);if(f.kind==='directory'){await openDirectory(f.path);return {kind:'directory',opened:true};}
      const hash=createHash('sha256').update(f.bytes).digest('hex'),prior=project.board.documents?.find(d=>d.kind==='file'&&d.contentHash===hash),upload=prior?uploads.public(await uploads.get(prior.uploadId,project.id)):await uploads.save(project.id,f.name,f.bytes),result=await actions.documentAdd({projectId:project.id,uploadId:upload.id,readerOnly:true});
      await store.updateBoard(project.id,b=>{b.documents.find(d=>d.id===result.id).sourcePath=f.path;});return result;
    },
    async resourcePlace(p){if(![p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000))throw Error('位置无效');await store.updateBoard(p.projectId,b=>{const d=b.documents?.find(d=>d.id===p.id);if(!d)throw Error('资料不存在');if(d.canvas!==false&&!b.cardViews?.[d.id]?.hidden)return;d.canvas=true;d.x=p.x;d.y=p.y;b.cardViews??={};b.cardViews[d.id]={...b.cardViews[d.id],hidden:false,x:p.x,y:p.y,frameId:frameAt({...d,...b.cardViews[d.id],x:p.x,y:p.y},b.frames)};});return {id:p.id};},
    async resourceReveal(p){const d=store.board(p.projectId).documents?.find(d=>d.id===p.id&&d.kind==='file');if(!d)throw Error('本地文件不存在');const file=await uploads.get(d.uploadId,p.projectId);await revealFile(d.sourcePath||file.path);return {opened:true};},
    async documentInfo(p){const d=store.board(p.projectId).documents?.find(d=>d.id===p.id);if(!d)throw Error('文件卡片不存在');if(blocks.isBlock(d))return {count:1,format:'text',labels:['文本块'],outline:[]};const info=await documents.info(d.uploadId,p.projectId);if(d.format!==info.format||d.pageCount!==info.count||d.coverUrl!==info.coverUrl)await store.updateBoard(p.projectId,b=>{const file=b.documents.find(f=>f.id===d.id);Object.assign(file,{pageCount:info.count,format:info.format,summary:info.summary,coverUrl:info.coverUrl});});return info;},
    async documentPage(p){const d=store.board(p.projectId).documents?.find(d=>d.id===p.id);if(!d)throw Error('文件卡片不存在');if(blocks.isBlock(d))return blocks.page(d,p);return documents.read(d.uploadId,p.projectId,p.page);},
    async cardView(p){
      if(!store.board(p.projectId).documents?.some(d=>d.id===p.id))nodeFor(p.id,p.projectId);else if(p.turnId&&!/^page:[0-9]{1,6}$/.test(p.turnId))throw Error('文档页码无效');const key=p.turnId?`${p.id}:turn:${p.turnId}`:p.id;
      const change={};if(p.readSignature!==undefined){if(typeof p.readSignature!=='string'||p.readSignature.length>512)throw Error('阅读标记无效');change.readSignature=p.readSignature;}if(p.x!==undefined||p.y!==undefined){if(![p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1000000))throw new Error('位置无效');change.x=p.x;change.y=p.y;}
      if(p.width!==undefined||p.height!==undefined){if(!Number.isFinite(p.width)||!Number.isFinite(p.height)||p.width<280||p.width>1100||p.height<240||p.height>1400)throw Error('卡片尺寸超出范围');change.width=p.width;change.height=p.height;}
      if(p.hidden!==undefined){if(typeof p.hidden!=='boolean')throw new Error('状态无效');change.hidden=p.hidden;}
      if(p.collapsed!==undefined){if(typeof p.collapsed!=='boolean')throw new Error('状态无效');change.collapsed=p.collapsed;}
      if(p.favorite!==undefined){if(typeof p.favorite!=='boolean')throw Error('收藏状态无效');change.favorite=p.favorite;}
      if(p.title!==undefined){if(typeof p.title!=='string'||p.title.length>6000)throw Error('标题或笔记最多 6000 字');change.title=p.title;}
      if(p.annotations!==undefined){if(!Array.isArray(p.annotations)||p.annotations.length>100)throw Error('每张详情最多保存 100 条标注');change.annotations=p.annotations.map(a=>{if(!a||typeof a.id!=='string'||!/^[a-f0-9-]{36}$/i.test(a.id)||!['highlight','underline','note','plain'].includes(a.kind)||!['question','answer'].includes(a.scope)||typeof a.quote!=='string'||!a.quote.trim()||a.quote.length>4000||typeof a.note!=='string'||a.note.length>6000||!Number.isInteger(a.start)||a.start<0||a.start>1000000||typeof a.prefix!=='string'||a.prefix.length>48||typeof a.suffix!=='string'||a.suffix.length>48)throw Error('标注内容无效');if(a.includeFormulas!==undefined&&typeof a.includeFormulas!=='boolean')throw Error('公式高亮选项无效');const prior=store.board(p.projectId).cardViews?.[key]?.annotations?.find(v=>v.id===a.id);if(a.caption!=null&&(typeof a.caption!=='string'||a.caption.length>240))throw Error('目录文字无效');return {...(a.caption?{caption:a.caption}:{}),id:a.id,kind:a.kind,scope:a.scope,quote:a.quote,note:a.note,start:a.start,prefix:a.prefix,suffix:a.suffix,...(a.includeFormulas?{includeFormulas:true}:{}),...(prior?.branchThreadId?{branchThreadId:prior.branchThreadId,branchTurnId:prior.branchTurnId}:{} )};});}
      await store.updateBoard(p.projectId,b=>{
        // Check inside the serialized store update, not against a pre-write snapshot.
        if (p.annotationEdits !== undefined) {
          const edits = p.annotationEdits;
          if (!change.annotations || !Array.isArray(edits) || edits.length>200)
            throw Error('无效的标注修改');
          const next = new Map(change.annotations.map(a=>[a.id,a]));
          const current = new Map((b.cardViews?.[key]?.annotations || []).map(a=>[a.id,a]));
          const seen = new Set();
          for (const edit of edits) {
            if (!edit || typeof edit.id!=='string' || seen.has(edit.id)) throw Error('无效的标注修改');
            seen.add(edit.id);
            const old = current.get(edit.id), proposed = next.get(edit.id);
            const same = value => JSON.stringify(noteVersion(old)) === JSON.stringify(value);
            if (same(noteVersion(proposed))) continue;
            if (!same(edit.expected) && !same(edit.possible))
              throw Error('这条笔记已在其他窗口修改，未覆盖。请先复制当前内容并核对最新笔记。');
            if (!proposed) current.delete(edit.id);
            else if (!old) current.set(edit.id,proposed);
            else current.set(edit.id,{...old,kind:proposed.kind,note:proposed.note,caption:proposed.caption});
          }
          if (current.size>100) throw Error('每张详情最多保存 100 条标注');
          change.annotations = [...current.values()];
        }
        applyReadingChange(b,key,change,p.bookmark);
      });
      return {reading:true};
    },
    async layoutReset(p){
      const mode=p.mode||'tree';if(!['tree','timeline','wrapped','free'].includes(mode))throw Error('布局模式无效');if(mode==='free'){await store.updateBoard(p.projectId,b=>{b.layoutMode=mode;});return {changed:false};}const before=structuredClone(store.board(p.projectId)),geometry=p.geometry||[];if(!Array.isArray(geometry)||geometry.length>3000||geometry.some(c=>typeof c.id!=='string'||![c.x,c.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6)))throw Error('整理位置无效');
      const signature=b=>JSON.stringify([b.nodes.map(n=>[n.id,n.x,n.y]),b.frames,b.cardViews]),baseline=signature(before),pages={};let total=0;
      for(const n of before.nodes){let cursor,complete=false;const seen=new Set(),collected=[];for(let i=0;i<100;i++){const page=await turns(n.id,cursor,40);collected.push(...page.data);if(!page.nextCursor){complete=true;break;}if(seen.has(page.nextCursor))break;seen.add(page.nextCursor);cursor=page.nextCursor;}if(!complete)throw Error('会话历史未能完整读取，已保留原布局');const unique=[...new Map(collected.map(t=>[t.id,t])).values()].reverse();pages[n.id]={turns:unique.map(summarizeTurn)};total+=unique.length;if(total>3000)throw Error('卡片过多，请分项目整理；原布局已保留');}
      if(signature(store.board(p.projectId))!==baseline)throw Error('布局刚有变化，请再点一次整理');
      const projected=projectCards(before.nodes,pages,before.cardViews),cards=projected.cards.concat(resourceCards(before.documents,before.cardViews)),client=new Map(geometry.map(c=>[c.id,c]));for(const c of cards){const saved=before.cardViews?.[c.id],position=client.get(c.id);if(position&&!Number.isFinite(saved?.x)){c.x=position.x;c.y=position.y;}}
      projectResourceEdges(before,cards,projected.edges);const fused=fusionGraph(cards,projected.edges,before.cardViews),plan=arrangeFrameCards(before.frames||[],bindFrameMembership(before,fused.cards),{autoFit:p.autoFit!==false,edges:fused.edges,mode});if(!plan.frames.length&&!plan.cards.length){await store.updateBoard(p.projectId,b=>{b.layoutMode=mode;});return {changed:false};}
      await actions.layoutEdit({projectId:p.projectId,geometry:cards.map(({id,x,y})=>({id,x,y})),frames:plan.frames,positions:plan.cards.map(c=>({id:c.threadId,turnId:c.turnId,x:c.x,y:c.y}))});await store.updateBoard(p.projectId,b=>{b.layoutMode=mode;});return {changed:true,frames:plan.frames.length,cards:plan.cards.length};
    },
    async expandAll(p){await store.updateBoard(p.projectId,b=>{for(const v of Object.values(b.cardViews||{}))v.collapsed=false;});return {};
    },
    async markRead(p){
      const node=nodeFor(p.id,p.projectId);if(!desktop?.available)throw Error('桌面连接不可用');
      if(desktop.catalog&&!desktop.catalog.has('set_thread_read_state'))return {supported:false};
      // A read request must identify the actual latest completed turn the user opened.
      const snapshot=await desktop.call('read_thread',{threadId:p.id,turnLimit:1,includeOutputs:false,maxOutputCharsPerItem:0}),latest=snapshot.turns?.[0];
      if(!latest||latest.id!==p.turnId||latest.status!=='completed')return {read:false};
      if(readStates.get(p.id)===latest.id)return {read:true};
      await desktop.call('set_thread_read_state',{threadId:p.id,source:'codex',...(node.hostId?{hostId:node.hostId}:{}),read:true});readStates.set(p.id,latest.id);return {read:true};
    },
    async desktopOpen(p){nodeFor(p.id,p.projectId);if(!desktop?.available)throw Error('桌面连接不可用，请使用 Codex 聊天链接');return desktop.call('navigate_to_codex_page',{threadId:p.id});},
    async reconnectDesktop(p){if(typeof p.ownerThread!=='string'||!/^[a-f0-9-]{36}$/.test(p.ownerThread)||typeof p.pipePath!=='string'||!/^\\\\\.\\pipe\\[^\\]+$/.test(p.pipePath))throw Error('桌面连接参数无效');if(desktop?.available)return {available:true};desktop?.close();desktop=new DesktopTools(p);await desktop.initialize();return {available:desktop.available,reason:desktop.reason};},
    async newChatModels({kind,refresh}){
      return {models:await desktop?.newChatModels?.(kind,refresh===true)||[]};
    },
    async executionInfo(p={}){
      if(executionJob)return executionJob;
      if(!p.force&&executionCache&&Date.now()-executionCache.checkedAt<60000)return executionCache;
      executionJob=(async()=>{let usage={windows:[],available:false},usageError=null;try{if(!desktop?.available)await desktop?.ensureConnected?.();if(!desktop?.available)throw Error('客户端未连接');usage=usageSummary(await desktop.call('get_usage_limits'));}catch(e){usageError=e.message;}
        executionCache={models:desktop?.modelOptions||[],usage,usageError,checkedAt:Date.now()};return executionCache;
      })();try{return await executionJob;}finally{executionJob=null;}
    },
    async connectDesktop(p){
      if(!desktop)desktop=new DesktopTools({contextDirectory:directory});
      if(!desktop.available)await desktop.ensureConnected?.(true);
      if(!desktop.available&&p.launch===true){await openCodex(desktop.ownerThread);for(let i=0;i<8&&!desktop.available;i++){await new Promise(resolve=>setTimeout(resolve,1000));await desktop.ensureConnected?.(true);}}
      if(desktop.available)await resources.refresh({force:true});return {available:desktop.available,reason:desktop.reason};
    },
    async submit(p){
      const project=store.project(p.projectId);if(!desktop?.available)throw Error(desktop?.reason||'Codex 桌面连接不可用，请从 Codex 中重新打开地图');
      if(!['new','branch','continue'].includes(p.kind)||typeof p.text!=='string'||!p.text.trim()&&!p.attachments?.length||p.text.length>4000||typeof p.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(p.requestId))throw Error('草稿内容无效');
      const auto=p.autoContext===true,cross=p.crossContext===true;
      const selective=p.kind==='branch'&&(auto||p.selective===true)&&!p.annotationRef&&!p.retryOf;
      const execution=desktop.followsClientSettings?{}:executionOptions(p,desktop.modelOptions||[]);
      // Old continue drafts can contain a stale branch selection. Honor only
      // explicit continuation choices, never the settings of the source turn.
      const choice=p.kind==='continue'?p.continueOptions:p.newChatOptions;
      if(p.kind==='continue'&&choice&&!desktop.followsClientSettings)throw Error('当前连接无法指定主路模型');
      if(desktop.followsClientSettings&&choice){
        if(typeof choice.model!=='string'||!choice.model)throw Error('请重新选择模型');
        const models=await desktop.newChatModels(p.kind);
        if(!models.length)throw Error('暂时无法读取 Codex 模型，请刷新列表或选择跟随客户端');
        execution.newChatOptions=executionOptions(choice,models);
      }
      if(p.annotationRef&&((p.kind!=='branch'&&!p.fileOrigin)||p.annotationRef.sourceCardId!==(p.fileOrigin?.annotationCardId||p.id+':turn:'+p.turnId)||typeof p.annotationRef.annotationId!=='string'))throw Error('标注的分支来源无效');const key=project.id+':'+p.requestId;
      if(submissions.has(key))return submissions.get(key);
      let attached=await uploads.resolve(p.attachments||[],project.id);let fileSource=null;
      if(p.fileOrigin){fileSource=store.board(project.id).documents?.find(d=>d.id===p.fileOrigin.id);if(p.kind!=='new'||!fileSource)throw Error('文件提问来源无效');if(p.fileOrigin.annotationCardId&&(!p.fileOrigin.annotationCardId.startsWith(fileSource.id+':turn:page:')||!/^\d+$/.test(p.fileOrigin.annotationCardId.split(':').at(-1))))throw Error('文件标注来源无效');if(!attached.some(f=>f.id===fileSource.uploadId))attached.push(await uploads.get(fileSource.uploadId,project.id));}
      let sourceText=p.text;if(fileSource&&p.fileOrigin.page!==undefined){const info=await documents.info(fileSource.uploadId,project.id),page=p.fileOrigin.page;if(!Number.isInteger(page)||page<0||page>=info.count)throw Error('资料来源页码无效');sourceText='资料来源：'+fileSource.file.name+' · '+info.labels[page]+'\n\n'+p.text;}let prompt=uploads.prompt(sourceText,attached);const question=p.text.trim()||'请查看这些附件。';
      if(p.mergeSources){if(p.kind!=='new')throw Error('合路必须创建新聊天');const history=await mergeContext(p.mergeSources,{board:store.board(project.id),turns});const f=await uploads.save(project.id,'合路公开问答.txt',Buffer.from(history));prompt=uploads.prompt(p.text,[...attached,await uploads.get(f.id,project.id)]);}
      if(submissions.has(key))return submissions.get(key);
      if(p.ordinaryTurn!==undefined&&(p.kind!=='continue'||!p.turnId||p.ordinaryTurn!==p.turnId))throw Error('原问题轮次无效');
      const signatureFor=options=>createHash('sha256').update(JSON.stringify([p.kind,p.id,p.turnId,p.text,...(p.ordinaryTurn?['next-turn',p.ordinaryTurn]:[]),...(selective?['selective-v1',...(auto?['auto']:[]),...(cross?['cross']:[])]:[]),p.fileOrigin||null,p.mergeSources||null,...(p.fusionOrigin?[p.fusionOrigin]:[]),...(p.attachments?.length?[p.attachments]:[]),...(p.annotationRef?[p.annotationRef]:[]),...(Object.keys(options).length?[options]:[])])).digest('hex');
      const signature=signatureFor(execution);
      const existing=store.board(project.id).submissions?.[p.requestId];
      if(existing?.ordinaryTurn&&existing.ordinaryTurn!==p.ordinaryTurn)throw Error('请保留原问题轮次并核对草稿');
      const revise=p.reviseRejected===true&&existing?.phase==='created'&&existing.kind===p.kind&&
        existing.sourceThreadId===p.id&&existing.sourceTurnId===p.turnId;
      if(!revise&&existing?.signature&&existing.signature!==signature){
        // Match an old submission's hash without replaying its model overrides.
        const legacy=desktop.followsClientSettings&&!execution.newChatOptions&&existing.model&&{model:existing.model,...(existing.thinking?{thinking:existing.thinking}:{})};
        if(!legacy||existing.signature!==signatureFor(legacy))throw Error('草稿内容发生变化，请先检查 Codex 中的上次请求，再建立新草稿');
      }
      if(existing?.phase==='sent')return {id:existing.threadId};
      if(existing&&existing.phase!=='created')throw Error('上次请求的结果尚待确认，请先在 Codex 检查，避免重复发送');
      if((p.x!==undefined||p.y!==undefined)&&![p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000))throw Error('位置无效');
      const placement=p.x!==undefined?{x:p.x,y:p.y}:existing?.placement;const frameId=Object.hasOwn(p,"frameId")?p.frameId:existing?.frameId;if(frameId&&!store.board(project.id).frames?.some(f=>f.id===frameId&&!f.hidden))throw Error('提问所属区域不存在，请重新建立草稿');const placed={...(placement?{placement}:{}),...(frameId?{frameId}:{}),...(attached.length?{publicAttachments:attached.map(f=>uploads.public(f))}:{})};
      const job=exclusive('desktop-project:'+project.id,async()=>{
        if(p.fusionOrigin){const view=store.board(project.id).cardViews?.[fusionKey(p.fusionOrigin)];if(!view?.fusionMembers?.length)throw Error('融合卡片已拆分或变化，请重新建立提问草稿');const keys=new Set(view.fusionMembers.map(fusionKey));if(!p.mergeSources?.length||!p.mergeSources.every(s=>keys.has(fusionKey(s))))throw Error('融合提问来源已变化，请重新建立草稿');}
        let id=existing?.threadId,previousTurnId=null,continuingActive=false;const source=p.kind==='new'?null:nodeFor(p.id,project.id);
        if(!existing)await store.updateBoard(project.id,b=>{b.submissions??={};b.submissions[p.requestId]={kind:p.kind,phase:'preparing',signature,createdAt:Date.now(),...execution,...placed};});
        try{
          let context=null;
          const meta={};
          const select=()=>selectedContext(turns,source.id,p.turnId,p.text,{auto,cross,board:store.board(project.id),meta});
          if(selective&&!existing&&p.turnId&&!project.localSnapshot&&desktop.followsClientSettings===true&&!source.archived){
            try{context=await select();}catch{context=null;}
            if(context&&execution.newChatOptions){
              try{executionOptions(p.newChatOptions,await desktop.newChatModels('new'));}catch{context=null;}
            }
            if(context)prompt=uploads.prompt(context,attached);
          }
          if((p.kind==='new'||context)&&!id){
            const native=await desktop.call('list_projects');const target=native.projects?.find(n=>n.projectId===project.nativeId&&n.hostId==='local')||native.projects?.find(n=>n.path&&pathKey(n.path)===pathKey(project.cwd)&&n.hostId==='local');
            if(!target)throw Error('当前目录还没有对应的 Codex 项目，请先在客户端添加该项目');
            if(context&&cross&&context!==await select())throw Error('支路材料已变化，请核对来源后重新提交');
            await store.updateBoard(project.id,b=>{b.submissions[p.requestId].phase='creating';});
            const result=await desktop.call('create_thread',{prompt,title:p.title?.trim()?.slice(0,100)||question.slice(0,60),target:{type:'project',projectId:target.projectId,environment:{type:'local'}},...execution});
            id=result.threadId||result.thread?.id;if(!id)throw Error('客户端已受理创建请求，请在 Codex 查看新聊天，暂勿重复发送');
            await store.updateBoard(project.id,b=>{const n=addNode(b,{id,cwd:project.cwd,name:p.title||question.slice(0,60)},{x:p.x,y:p.y,owned:true,...(context?{parentId:source.id}:{})});n.execution='desktop';
              if(context){n.branchAnchor={threadId:source.id,turnId:p.turnId};n.contextMode='selected';n.contextSources=meta.sources;n.inheritedTurnIds=[];}
              if(p.mergeSources){
                n.mergeSources=p.mergeSources;
                n.mergeRouting='direct';
                // Use one parent for the chat tree. Canvas edges use every source turn.
                const target=p.mergeSources.at(-1);
                n.parentId=target.id;n.branchAnchor={turnId:target.turnId};
                for(const view of Object.values(b.cardViews||{}))if(fusionIsLocked(view,b))view.fusionLocked=true;
              }
              if(fileSource){n.fileSourceId=fileSource.id;b.edges.push({id:randomUUID(),from:fileSource.id,to:id,kind:'file'});}b.submissions[p.requestId]={...(context?{kind:'branch',sourceThreadId:source.id,sourceTurnId:p.turnId,text:p.text,contextMode:'selected'}:{}),phase:'sent',signature,threadId:id,question:prompt,attachments:p.attachments||[],sentAt:Date.now(),previousTurnId:null,...execution,...placed};});
          }else{
            if(!id){if(p.kind==='branch'){const result=await actions.fork({...p,lastTurnId:p.turnId,projectId:project.id,title:p.title||question.slice(0,60)});id=result.id;}else id=source.id;
              await store.updateBoard(project.id,b=>{b.submissions[p.requestId]={phase:'created',signature,threadId:id,kind:p.kind,text:p.text,sourceThreadId:p.id,sourceTurnId:p.turnId,...(selective?{selective:true,autoContext:auto,crossContext:cross}:{}),...(p.ordinaryTurn?{ordinaryTurn:p.ordinaryTurn}:{}),...execution,...placed,...(p.annotationRef?{annotationRef:p.annotationRef}:{})};});}
            if(p.kind==='branch')await desktop.call('set_thread_title',{threadId:id,title:p.title||question.slice(0,60)});
            const before=await desktop.call('read_thread',{threadId:id,turnLimit:1,includeOutputs:false,maxOutputCharsPerItem:100});previousTurnId=before.turns?.[0]?.id||null;
            const flags=before.thread?.status?.activeFlags||[];
            if(p.kind==='continue'&&(flags.some(f=>['waitingOnApproval','waitingOnUserInput'].includes(f))||[...approvals.values()].some(a=>a.threadId===id)))throw Error('原聊天有待处理请求，请先在 Codex 处理');
            if(p.ordinaryTurn&&(before.thread?.status?.type!=='idle'||previousTurnId!==p.ordinaryTurn||before.turns[0].status!=='completed'||before.turns[0].error))throw Error('原聊天已变化，请返回详情核对最新轮次');
            continuingActive=p.kind==='continue'&&(before.thread?.status?.type==='active'||['inProgress','in_progress'].includes(before.turns?.[0]?.status));
            if(p.kind==='continue'&&choice&&!continuingActive&&before.thread?.status?.type!=='idle'&&
              !['completed','failed','interrupted'].includes(before.turns?.[0]?.status))
              throw Error('无法确认原会话已空闲，请刷新后再切换模型。');
            if(continuingActive&&choice)throw Error('原会话仍在回答，无法在本轮中途切换模型。请等待完成后再发送。');
            const priorDetail=continuingActive&&previousTurnId?(await actions.history({id,turnId:previousTurnId,projectId:project.id})).turns[0]:null;
            await store.updateBoard(project.id,b=>{Object.assign(b.submissions[p.requestId],{newChatOptions:execution.newChatOptions,signature,text:p.text,frameId:frameId??null,...placed,...(priorDetail?{priorDetail}:{}),phase:'sending',question:prompt,attachments:p.attachments||[],previousTurnId,sentAt:Date.now(),...(continuingActive?{supplement:true,supplementOfTurnId:previousTurnId||p.turnId||null}:{})});});
            await desktop.call('send_message_to_thread',{threadId:id,prompt,...execution});
            await store.updateBoard(project.id,b=>{const n=b.nodes.find(n=>n.id===id);if(n)n.execution='desktop';if(p.retryOf===id+':turn:'+previousTurnId&&before.turns?.[0]?.status==='failed'){
                const view=(b.cardViews??={})[p.retryOf]??={};
                if(!view.favorite&&!view.annotations?.length&&!view.bookmarks?.length)view.retried=true;
              }
              Object.assign(b.submissions[p.requestId],{phase:'sent',retryable:false,error:null});});
          }
          if(p.annotationRef)await store.updateBoard(project.id,b=>{const a=b.cardViews?.[p.annotationRef.sourceCardId]?.annotations?.find(a=>a.id===p.annotationRef.annotationId);if(a)a.branchThreadId=id;});
          if(placement)await store.updateBoard(project.id,b=>{const entry=b.submissions[p.requestId];entry.placement??=placement;if(entry.turnId)applySubmissionPlacement(b,p.requestId,entry.turnId);else if(!continuingActive){b.cardViews??={};const pendingKey=id+':turn:pending:'+p.requestId;b.cardViews[pendingKey]={...placement,...b.cardViews[pendingKey]};containSubmissionFrame(b,entry,pendingKey);}});
          if(continuingActive){const old=live.get(id)||{};live.set(id,{...old,execution:'desktop',status:'active',turnId:old.turnId||previousTurnId,awaiting:false,question:old.question,text:old.text,error:null});}
          else live.set(id,{execution:'desktop',status:'active',turnId:null,pendingId:'pending:'+p.requestId,previousTurnId,awaiting:true,sentAt:Date.now(),text:'',question,error:null});desktopReads.delete(id);return {id,...(selective?{contextMode:context?'selected':'full'}:{}),...(continuingActive?{supplement:true}:{})};
        }catch(error){await store.updateBoard(project.id,b=>{const entry=b.submissions[p.requestId];if(entry){entry.error=error.message;
          // The desktop explicitly rejected this send before accepting it.
          // Keep the existing fork and allow this same request to be retried.
          if(entry.phase==='sending'&&/already has an active writer|insufficient[_ ]quota|usage limit|rate limit|额度不足|ECONNREFUSED|ENETUNREACH|EAI_AGAIN/i.test(error.message)){entry.phase='created';entry.retryable=true;}
          if(entry.phase==='preparing')delete b.submissions[p.requestId];}});throw error;}
      });submissions.set(key,job);try{return await job;}finally{submissions.delete(key);}
    },
    async retrySubmit(p){const b=store.board(p.projectId),s=b.submissions?.[p.requestId];if(!s?.retryable||s.phase!=='created')throw Error('此请求不能自动重试，请先检查 Codex 中的发送结果');const n=nodeFor(s.threadId,p.projectId);
      return actions.submit({projectId:p.projectId,requestId:p.requestId,kind:s.kind||(n.parentId?'branch':'continue'),id:s.sourceThreadId||n.parentId||n.id,turnId:s.sourceTurnId||n.branchAnchor?.turnId,text:s.text??s.question,...(s.selective?{selective:true,autoContext:s.autoContext,crossContext:s.crossContext}:{}),...(s.ordinaryTurn?{ordinaryTurn:s.ordinaryTurn}:{}),attachments:s.attachments||[],...(s.kind==='continue'?{continueOptions:s.newChatOptions}:{newChatOptions:s.newChatOptions}),...(!desktop.followsClientSettings&&s.model?{model:s.model}:{}),...(!desktop.followsClientSettings&&s.thinking?{thinking:s.thinking}:{}),...(s.annotationRef?{annotationRef:s.annotationRef}:{})});},
    async archivePlan(p){
      const n=nodeFor(p.id,p.projectId),b=store.board(p.projectId);
      const ids=new Set([n.id,...(p.turnId?b.cardViews?.[fusionKey(p)]?.fusionMembers||[]:[]).map(r=>r.id)]);
      let changed;
      do{
        changed=false;
        for(const child of b.nodes)if(child.parentId&&ids.has(child.parentId)&&!ids.has(child.id)){
          ids.add(child.id);changed=true;
        }
      }while(changed);
      // Count projected cards, including older pages, without sending any conversation text.
      const nodes=b.nodes.filter(node=>ids.has(node.id)),pages={};
      for(const node of nodes){
        const history=[],seen=new Set();
        let cursor;
        do{
          if(seen.has(cursor))throw Error('归档范围读取不完整，请刷新后重试');
          seen.add(cursor);
          const page=await turns(node.id,cursor,40);
          for(const turn of page.data){
            const {id,hasUser,hasImage,status,startedAt}=summarizeTurn(turn);
            history.push({id,hasUser,hasImage,status,startedAt});
          }
          cursor=page.nextCursor;
        }while(cursor);
        pages[node.id]={turns:history.reverse()};
      }
      const projected=projectCards(nodes,pages,b.cardViews,{layout:false});
      const {cards}=fusionGraph(projected.cards,projected.edges,b.cardViews);
      const fingerprint=createHash('sha256').update(JSON.stringify(cards.map(c=>c.id))).digest('hex');
      return {title:n.title,threadIds:[...ids],count:ids.size,cardCount:cards.length,fingerprint};
    },
    async archiveChat(p){
      if(!desktop?.available)throw Error('Codex 桌面连接不可用，未归档任何聊天');
      const plan=await actions.archivePlan(p);if(p.confirmed!==true||JSON.stringify(p.threadIds)!==JSON.stringify(plan.threadIds)||(p.fingerprint!=null&&p.fingerprint!==plan.fingerprint))throw Error('归档范围已变化，请重新确认');
      return exclusive('desktop-project:'+store.project(p.projectId).id,async()=>{const removalId=randomUUID();await store.updateBoard(p.projectId,b=>{b.chatArchive??=[];b.chatArchive.push({removalId,title:plan.title,createdAt:Date.now(),threadIds:plan.threadIds,archivedIds:[],nodes:b.nodes.filter(n=>plan.threadIds.includes(n.id)),edges:b.edges.filter(e=>plan.threadIds.includes(e.from)||plan.threadIds.includes(e.to))});});
        try{for(const id of [...plan.threadIds].reverse()){await desktop.call('set_thread_archived',{threadId:id,archived:true});await store.updateBoard(p.projectId,b=>{b.chatArchive.find(e=>e.removalId===removalId).archivedIds.push(id);b.nodes=b.nodes.filter(n=>n.id!==id);b.edges=b.edges.filter(e=>e.from!==id&&e.to!==id);});live.delete(id);}}catch(e){throw Error('部分归档未完成：'+e.message+'。已完成的聊天可在归档列表恢复。');}
        return {removalId,count:plan.count};});
    },
    async restoreChat(p){
      if(!desktop?.available)throw Error('Codex 桌面连接不可用');const entry=store.board(p.projectId).chatArchive?.find(e=>e.removalId===p.removalId);if(!entry)throw Error('未找到归档记录');
      for(const id of [...entry.archivedIds]){await desktop.call('set_thread_archived',{threadId:id,archived:false});await store.updateBoard(p.projectId,b=>{const current=b.chatArchive.find(e=>e.removalId===p.removalId),n=current.nodes.find(n=>n.id===id);if(n&&!b.nodes.some(n=>n.id===id))b.nodes.push(n);current.archivedIds=current.archivedIds.filter(value=>value!==id);for(const edge of current.edges)if(!b.edges.some(e=>e.id===edge.id)&&b.nodes.some(n=>n.id===edge.from)&&b.nodes.some(n=>n.id===edge.to))b.edges.push(edge);});}
      await store.updateBoard(p.projectId,b=>{b.chatArchive=b.chatArchive.filter(e=>e.removalId!==p.removalId);});return {};
    },
    async import(p) {
      if (typeof p.id !== 'string') throw new Error('缺少会话 ID');
      const { thread } = await rpc.call('thread/read', { threadId: p.id });
      let project=p.projectId?store.project(p.projectId):store.find(thread.cwd,thread.projectId);if(!project){await store.update(data=>{project=store.ensure(thread.cwd,null,null,[thread.cwd],data);});}if(store.find(thread.cwd,thread.projectId)?.id!==project.id)throw new Error('此聊天属于其他项目，请切换到对应的项目画布');
      let excerpt='';
      try {const history=await turns(thread.id);for(const turn of cleanTurns(history.data)){const message=turn.items.findLast(i=>i.role==='assistant'&&i.text);if(message){excerpt=message.text.slice(0,1600);break;}}}catch{}
      await store.updateBoard(project.id,b => {const n=addNode(b, thread, { x:p.x, y:p.y });if(excerpt)n.excerpt=excerpt;}); return { id:thread.id,projectId:project.id };
    },
    async move(p) {
      nodeFor(p.id,p.projectId); if (![p.x,p.y].every(n => Number.isFinite(n) && Math.abs(n) <= 1000000)) throw new Error('位置无效');
      await store.updateBoard(p.projectId,b => Object.assign(b.nodes.find(n => n.id === p.id), {x:Math.round(p.x/16)*16,y:Math.round(p.y/16)*16})); return {};
    },
    async registerCards(p){
      if(!Array.isArray(p.cards)||p.cards.length>3000)throw Error('卡片数量无效');
      await store.updateBoard(p.projectId,b=>registerCards(b,p.cards));return {};
    },
    async layoutEdit(p){const frames=(p.frames||[]).map(validateFrame),positions=p.positions||[],removed=p.removeFrames||[];if(frames.length>200||positions.length>3000||removed.length>200)throw Error('布局变化过多');const b=store.board(p.projectId);if(p.clientUndo&&(typeof p.clientUndo.draftId!=='string'||!/^[a-f0-9-]{36}$/i.test(p.clientUndo.draftId)||![p.clientUndo.x,p.clientUndo.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6)))throw Error('草稿位置无效');for(const c of positions){if(!b.documents?.some(d=>d.id===c.id))nodeFor(c.id,p.projectId);if(c.turnId!=null&&(typeof c.turnId!=='string'||c.turnId.length>220)||![c.x,c.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6))throw Error('卡片位置无效');}if(removed.some(id=>!b.frames?.some(f=>f.id===id)))throw Error('区域不存在');await store.updateBoard(p.projectId,b=>{b.frames??=[];b.cardViews??={};if(new Set([...b.frames.filter(f=>!f.hidden).map(f=>f.id),...frames.map(f=>f.id)]).size>200)throw Error('每个项目最多 200 个区域');if(p.geometry&&(!Array.isArray(p.geometry)||p.geometry.length>10000))throw Error('卡片数量无效');
      registerCards(b,[...Object.entries(b.cardViews).map(([id,v])=>({id,x:v.x,y:v.y})),...(p.geometry||[])]);
      const added=new Set(frames.filter(f=>!b.frames.some(o=>o.id===f.id&&!o.hidden)).map(f=>f.id));
      const drops=new Map(positions.filter(c=>c.reassign===true).map(c=>[c.turnId?fusionKey(c):c.id,c]));
      const ids=[...new Set([...frames.map(f=>f.id),...removed])],undo={...(p.clientUndo?{clientUndo:{draftId:p.clientUndo.draftId,x:p.clientUndo.x,y:p.clientUndo.y}}:{}),frames:ids.map(id=>({id,value:structuredClone(b.frames.find(f=>f.id===id)||null)})),positions:positions.map(c=>{const key=c.turnId?fusionKey(c):c.id,v=b.cardViews[key]||{};return {key,x:v.x??null,y:v.y??null};})};b.layoutUndo??=[];b.layoutUndo.push(undo);b.layoutUndo=b.layoutUndo.slice(-30);for(const f of frames){const i=b.frames.findIndex(v=>v.id===f.id);if(i<0)b.frames.push(f);else b.frames[i]=f;}updateMembership(b,added,removed,drops,undo);
      for(const id of removed)b.frames.find(f=>f.id===id).hidden=true;
      const moved=positions.map(c=>{
        const id=c.turnId?fusionKey(c):c.id;
        b.cardViews[id]={...b.cardViews[id],x:c.x,y:c.y};
        return {id,x:c.x,y:c.y};
      });
      registerCards(b,moved);
    });return {};},
    async layoutUndo(p){let clientUndo;await store.updateBoard(p.projectId,b=>{const u=b.layoutUndo?.pop();if(!u)throw Error('没有可撤销的布局操作');clientUndo=u.clientUndo;for(const f of u.frames){b.frames=(b.frames||[]).filter(v=>v.id!==f.id);if(f.value)b.frames.push(f.value);}b.cardViews??={};for(const {key,frameId} of u.membership||[])if(b.cardViews[key])b.cardViews[key].frameId=frameId;for(const c of u.positions){const v=b.cardViews[c.key]??={};for(const k of ['x','y'])if(c[k]===null)delete v[k];else v[k]=c[k];}});return {clientUndo};},
    async frameExport(p){const b=store.board(p.projectId),frame=b.frames?.find(f=>f.id===p.id&&!f.hidden);if(!frame)throw Error('区域不存在');const layout=await actions.layoutSnapshot(p),inside=c=>cardInFrame(c,frame),keys=new Set(layout.cards.filter(inside).map(c=>c.id));return {format:'talk-map-region',version:1,projectId:store.project(p.projectId).id,exportedAt:new Date().toISOString(),frame,frames:(b.frames||[]).filter(f=>!f.hidden&&frameContains(frame,f)),cards:await Promise.all(layout.cards.filter(c=>keys.has(c.id)).map(async c=>({...c,...(c.turnId&&!c.kind?{detail:(await actions[c.fusionMembers?'fusionHistory':'history']({id:c.threadId,turnId:c.turnId,projectId:p.projectId})).turns}: {})}))),edges:layout.edges.filter(e=>keys.has(e.from)&&keys.has(e.to)),cardViews:Object.fromEntries(Object.entries(b.cardViews||{}).filter(([key])=>keys.has(key)))};},
    async layoutSnapshot(p){const b=store.board(p.projectId),pages={};for(const n of b.nodes){const all=[];let cursor;for(let i=0;i<100;i++){const r=await turns(n.id,cursor,40);all.push(...r.data);if(!r.nextCursor){cursor=null;break;}cursor=r.nextCursor;}if(cursor)throw Error('历史读取不完整，已停止导出');pages[n.id]={turns:all.reverse().map(summarizeTurn)};}const graph=projectCards(b.nodes,pages,b.cardViews);graph.cards.push(...resourceCards(b.documents,b.cardViews));projectResourceEdges(b,graph.cards,graph.edges);return fusionGraph(bindFrameMembership(b,graph.cards),graph.edges,b.cardViews);},
    async frameUpsert(p){const f=validateFrame(p),b=store.board(p.projectId);if(p.parentFrameId&&!b.frames?.some(v=>v.id===f.id)){const parent=b.frames?.find(v=>v.id===p.parentFrameId&&!v.hidden);if(!parent||!frameContains(parent,f))throw Error('新建子框不能超出母框范围');}await actions.layoutEdit({projectId:p.projectId,frames:[f],geometry:p.geometry});return {id:f.id};},
    async frameDelete(p){return actions.layoutEdit({projectId:p.projectId,removeFrames:[p.id]});},
    async camera(p) {
      if (![p.x,p.y,p.zoom].every(Number.isFinite) || p.zoom < .000001 || p.zoom > 4) throw new Error('缩放无效');
      await store.updateBoard(p.projectId,b => {b.camera={x:p.x,y:p.y,zoom:p.zoom};}); return {};
    },
    async note(p) { nodeFor(p.id,p.projectId); if (typeof p.note !== 'string' || p.note.length>6000) throw new Error('笔记过长'); await store.updateBoard(p.projectId,b=>{b.nodes.find(n=>n.id===p.id).note=p.note;}); return {}; },
    async remove(p) {nodeFor(p.id,p.projectId);if(live.get(p.id)?.status==='active')throw new Error('请先停止此会话的回复，再删除卡片');const removalId=randomUUID();await store.updateBoard(p.projectId,b=>{b.trash??=[];b.trash.push({removalId,node:b.nodes.find(n=>n.id===p.id),edges:b.edges.filter(e=>e.from===p.id||e.to===p.id),deletedAt:Date.now()});b.nodes=b.nodes.filter(n=>n.id!==p.id);b.edges=b.edges.filter(e=>e.from!==p.id&&e.to!==p.id);});return {removalId};},
    async restore(p){await store.updateBoard(p.projectId,b=>{const entry=(b.trash||[]).find(e=>e.removalId===p.removalId);if(!entry)throw new Error('找不到可恢复的卡片');if(!b.nodes.some(n=>n.id===entry.node.id))b.nodes.push(entry.node);for(const edge of entry.edges){if(b.nodes.some(n=>n.id===edge.from)&&b.nodes.some(n=>n.id===edge.to)&&!b.edges.some(e=>e.id===edge.id))b.edges.push(edge);}b.trash=b.trash.filter(e=>e.removalId!==p.removalId);});return {};},
    async connect(p) {nodeFor(p.from,p.projectId);nodeFor(p.to,p.projectId);if(p.from===p.to&&p.fromTurnId===p.toTurnId)throw new Error('请选择不同的问答卡片');for(const [id,turnId] of [[p.from,p.fromTurnId],[p.to,p.toTurnId]]){if(typeof turnId!=='string')throw Error('请选择具体问答卡片');let cursor,found=false;for(let i=0;i<50;i++){const r=await turns(id,cursor,40);if(r.data.some(t=>t.id===turnId)){found=true;break;}if(!r.nextCursor)break;cursor=r.nextCursor;}if(!found)throw Error('关联轮次不存在');}await store.updateBoard(p.projectId,b=>{if(!b.edges.some(e=>e.from===p.from&&e.to===p.to&&e.fromTurnId===p.fromTurnId&&e.toTurnId===p.toTurnId))b.edges.push({id:randomUUID(),from:p.from,to:p.to,fromTurnId:p.fromTurnId,toTurnId:p.toTurnId,kind:p.from===p.to?'next':'link'});});return {};},
    async disconnect(p) {await store.updateBoard(p.projectId,b=>{b.edges=b.edges.filter(e=>e.id!==p.id);});return {};},
    async rename(p) {nodeFor(p.id,p.projectId);if(typeof p.title!=='string'||!p.title.trim()||p.title.length>200)throw new Error('标题无效');if(desktop?.available)await desktop.call('set_thread_title',{threadId:p.id,title:p.title.trim()});await store.updateBoard(p.projectId,b=>{b.nodes.find(n=>n.id===p.id).title=p.title.trim();});return {};},
    async create(p) {
      const project=store.project(p.projectId);const cwd=p.cwd||project.cwd;if(!isAbsolute(cwd)||store.find(cwd)?.id!==project.id)throw new Error('请在当前项目的工作区创建会话');
      const {thread}=await rpc.call('thread/start',{cwd,...(project.nativeId?{projectId:project.appServerProjectId||project.nativeId}:{})});
      resumed.add(thread.id); await store.updateBoard(p.projectId,b=>{const n=addNode(b,thread,{x:p.x,y:p.y,owned:true});n.title=p.title?.slice(0,100)||'新的探索';});return {id:thread.id};
    },
    async fork(p) {
      const source=nodeFor(p.id,p.projectId);
      return exclusive(`fork:${p.id}`,async()=>{
        const inherited=[];let cursor=null,anchorFound=!p.lastTurnId,seen=new Set(),pageCount=0;
        do{if(++pageCount>125)throw new Error('历史轮次过多，请在 Codex 中创建分支');const page=await turns(p.id,cursor,40);for(const turn of page.data){if(turn.id===p.lastTurnId){if(['inProgress','in_progress'].includes(turn.status))throw new Error('请等待本轮完成后再创建分支');anchorFound=true;}if(anchorFound)inherited.push(turn.id);}if(!page.nextCursor||seen.has(page.nextCursor))break;seen.add(page.nextCursor);cursor=page.nextCursor;}while(cursor);
        if(!anchorFound)throw new Error('找不到分支起点，请刷新地图后重试');
        const forkRpc=forkRpcFactory();let thread;
        try{
          if(forkRpc!==rpc)await forkRpc.initialize();
          ({thread}=await forkRpc.call('thread/fork',{threadId:p.id,excludeTurns:true,deferGoalContinuation:true,...(p.lastTurnId?{lastTurnId:p.lastTurnId}:{})}));
          // Fork loads a writable thread in app-server. Hand it back before
          // the desktop reads/continues it; two writers cannot own one chat.
          await forkRpc.call('thread/unsubscribe',{threadId:thread.id});
        }finally{
          if(forkRpc!==rpc){const child=forkRpc.child;const exited=child?new Promise(resolve=>{child.once('exit',resolve);const timer=setTimeout(resolve,3000);timer.unref();}):Promise.resolve();forkRpc.close();await exited;}
        }
        await store.updateBoard(p.projectId,b=>{const n=addNode(b,thread,{x:p.x??source.x+400,y:p.y??source.y+318,owned:true,parentId:source.id});n.title=p.title?.slice(0,100)||`${source.title.slice(0,45)} · 分支`;n.inheritedTurnIds=inherited;n.branchAnchor={threadId:source.id,turnId:p.lastTurnId||inherited[0]||null};});
        return {id:thread.id};
      });
    },
    async send(p) {
      if(desktop?.available)return actions.submit({...p,kind:'continue',requestId:p.requestId||randomUUID()});
      const node=nodeFor(p.id,p.projectId);if(!node.owned)throw new Error('请先从已有聊天创建分支，再继续探索');
      if(typeof p.text!=='string'||!p.text.trim()||p.text.length>100000)throw new Error('请输入问题（最多 100000 字符）');
      return exclusive(p.id,async()=>{
        if(live.get(p.id)?.status==='active')throw new Error('此分支正在回复，请等待或停止');
        if(!resumed.has(p.id)){await rpc.call('thread/resume',{threadId:p.id,excludeTurns:true});resumed.add(p.id);}
        live.set(p.id,{status:'active',turnId:null,text:'',question:p.text.slice(0,4000),error:null});
        try {const result=await rpc.call('turn/start',{threadId:p.id,input:[{type:'text',text:p.text}]});
          const state=live.get(p.id);if(state?.status==='active'&&!state.turnId)state.turnId=result.turn.id;
          return {turnId:result.turn.id};
        }catch(error){live.set(p.id,{status:'failed',turnId:null,text:'',error:error.message});throw error;}
      });
    },
    async stop(p) {nodeFor(p.id,p.projectId);const state=live.get(p.id);if(state?.execution==='desktop'){await desktop.call('navigate_to_codex_page',{threadId:p.id});return {native:true};}if(state?.status!=='active'||!state.turnId)throw new Error('会话正在准备，请稍后再试');await rpc.call('turn/interrupt',{threadId:p.id,turnId:state.turnId});return {};},
    async answer(p) {
      const request=approvals.get(p.key);if(!request)throw new Error('此请求已结束');
      if(request.projectId!==p.projectId)throw Error('请求不属于该项目');
      nodeFor(request.threadId,p.projectId);
      const state=live.get(request.threadId);
      if(state?.turnId&&(state.turnId!==request.turnId||['idle','failed'].includes(state.status))){
        approvals.delete(p.key);
        throw Error('请求轮次已变化');
      }
      if(request.issued!==epoch||!request.owner.current()||
         request.threadId!==request.params.threadId||request.turnId!==request.params.turnId)
        throw Error('请求所属连接或轮次已失效');
      let result;
      if(request.method==='item/tool/requestUserInput'){
        const qs=request.params.questions;
        if(!Array.isArray(qs)||!qs.length||!p.answers||Array.isArray(p.answers)||
           Object.keys(p.answers).length!==qs.length||p.decision&&p.decision!=='accept')throw Error('缺少回答');
        const answers=Object.create(null);
        for(const {id} of qs){
          const values=Object.hasOwn(p.answers,id)&&p.answers[id]?.answers;
          if(!id||Object.hasOwn(answers,id)||!Array.isArray(values)||values.length!==1||
             typeof values[0]!=='string'||!values[0].trim())throw Error('请回答原请求中的每个问题');
          answers[id]={answers:[values[0]]};
        }
        result={answers};
      }else {if(p.answers!==undefined||!['accept','decline'].includes(p.decision))throw new Error('决定无效');result={decision:p.decision};}
      // Consume before sending. A failed write has an unknown outcome.
      approvals.delete(p.key);
      request.owner.send({id:request.requestId,result});return {};
    }
  };
  // A snapshot fetched before a native operation must not re-introduce a chat
  // that was just archived, or overwrite a newly assigned title/project.
  for(const name of ['submit','archiveChat','restoreChat','rename','import','create','fork','remove','restore','projectAdd']){const action=actions[name];actions[name]=p=>resources.mutation(()=>action(p));}
  let origin;
  const server = http.createServer(async(req,res)=>{
    const respond=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
    try {
      if(req.headers.host!==new URL(origin).host) {respond(403,{error:'Host rejected'});return;}
      const url=new URL(req.url,origin);
      res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
      if(/^\/visual\/[a-f0-9]{48}$/.test(url.pathname)){if(req.method!=='GET'){respond(405,{error:'GET required'});return;}const html=await media.readVisualization(url.pathname.slice(8));if(!html){respond(404,{error:'图表不可用或原文件已移动'});return;}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts"});res.end(html);return;}
      if(url.pathname.startsWith('/media/')){const asset=await media.read(url.pathname.slice(7));if(!asset){respond(404,{error:'图片不可用或原文件已移动'});return;}res.writeHead(200,{'Content-Type':asset.type,'Cache-Control':'private, max-age=300','Content-Security-Policy':"default-src 'none'"});res.end(asset.bytes);return;}
      if(url.pathname.startsWith('/api/')){
        if(req.headers.origin && req.headers.origin!==origin){respond(403,{error:'Origin rejected'});return;}
        const value=req.headers.authorization?.replace(/^Bearer /,'')||'';
        const cookieValue=(req.headers.cookie||'').split(';').map(c=>c.trim()).find(c=>c.startsWith('talk_map_session='))?.slice('talk_map_session='.length)||'';
        const browserToken=createHash('sha256').update('talk-map-browser:'+token).digest('hex');
        const matches=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
        if(!matches(value,token)&&!matches(cookieValue,browserToken)){respond(401,{error:'请双击桌面“我的对话地图”完成连接，之后可直接使用浏览器收藏夹'});return;}
        if(url.pathname.startsWith('/api/document-cover/')&&req.method==='GET'){const id=url.pathname.slice('/api/document-cover/'.length),file=await uploads.get(id);const project=store.project(file.projectId);if(!project.board.documents?.some(d=>d.uploadId===id))throw Error('资料卡片不存在');const bytes=await documents.cover(id,project.id);res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'private, max-age=86400','Content-Security-Policy':"default-src 'none'"});res.end(bytes);return;}
        if(url.pathname.startsWith('/api/attachment/')&&req.method==='GET'){
          const data=await uploads.get(url.pathname.slice('/api/attachment/'.length)),bytes=await readFile(data.path);
          res.writeHead(200,{'Content-Type':data.mime,'Content-Disposition':`${data.mime.startsWith('image/')?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(data.name)}`,'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'"});res.end(bytes);return;
        }
        if(url.pathname==='/api/upload'&&req.method==='POST'){
          const project=store.project(url.searchParams.get('projectId'));
          if(Number(req.headers['content-length'])>MAX_UPLOAD){req.resume();respond(413,{error:'单个附件最多 20 MB'});return;}
          const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>MAX_UPLOAD){respond(413,{error:'单个附件最多 20 MB'});return;}chunks.push(chunk);}
          const result=await uploads.save(project.id,url.searchParams.get('name'),Buffer.concat(chunks));respond(200,result);return;
        }
        const action=url.pathname.slice(5);if(!Object.hasOwn(actions,action)){respond(404,{error:'Unknown action'});return;}
        if(req.method!=='POST'){respond(405,{error:'POST required'});return;}
        if(action==='session')res.setHeader('Set-Cookie',`talk_map_session=${browserToken}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=2592000`);
        if(action==='parkText'){
          // Decode UTF-8 once: Chinese characters can straddle network chunks.
          const parts=[];let size=0;
          for await(const part of req){
            if((size+=part.length)>6*1024*1024+8192){respond(413,{error:'文本块过大'});return;}
            parts.push(part);
          }
          respond(200,await actions.parkText(JSON.parse(Buffer.concat(parts).toString('utf8'))));return;
        }
        // A Chinese character can span two HTTP chunks. Decode only complete UTF-8.
        const chunks=[],limit=action==='desktopImport'?96*1024*1024:1024*1024;
        let bytes=0;
        for await(const chunk of req){
          bytes+=chunk.length;
          if(bytes>limit){respond(413,{error:'请求过大'});return;}
          chunks.push(chunk);
        }
        const body=Buffer.concat(chunks,bytes).toString('utf8');
        const result=await actions[action](body?JSON.parse(body):{});respond(200,result);return;
      }
      const files={'/':'index.html','/app.js':'app.js','/desktop-ui.mjs':'desktop-ui.mjs','/desktop-window.mjs':'desktop-window.mjs','/desktop.css':'desktop.css','/storage-ui.mjs':'storage-ui.mjs','/compare.mjs':'compare.mjs','/floating-reader.mjs':'floating-reader.mjs','/website-preview.mjs':'website-preview.mjs','/documents-ui.mjs':'documents-ui.mjs','/image-windows.mjs':'image-windows.mjs','/resources-model.mjs':'resources-model.mjs','/execution-ui.mjs':'execution-ui.mjs','/loading.mjs':'loading.mjs','/reader-motion.mjs':'reader-motion.mjs','/visual-previews.mjs':'visual-previews.mjs','/attachments.mjs':'attachments.mjs','/annotations.mjs':'annotations.mjs','/resizing.mjs':'resizing.mjs','/clipboard.mjs':'clipboard.mjs','/detail-rich.mjs':'detail-rich.mjs','/detail-supplements.mjs':'detail-supplements.mjs','/reference-links.mjs':'reference-links.mjs','/renderer.mjs':'renderer.mjs','/map-model.mjs':'map-model.mjs','/style.css':'style.css','/workspace.css':'workspace.css','/rich.css':'rich.css'};
      let file=files[url.pathname];
      if(url.pathname==='/vendor/author-avatar.png')file='vendor/author-avatar.png';
      if(!file&&/^\/vendor\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.(?:js|mjs|css|woff2?|ttf)$/.test(url.pathname)&&!url.pathname.includes('..'))file=url.pathname.slice(1);
      if(!file){respond(404,{error:'Not found'});return;}
      const mime=file.endsWith('.png')?'image/png':/\.m?js$/.test(file)?'text/javascript':file.endsWith('.css')?'text/css':/\.woff2?$/.test(file)?'font/woff2':file.endsWith('.ttf')?'font/ttf':'text/html';
      res.setHeader('Content-Security-Policy',`default-src 'self'; script-src 'self' 'nonce-${visualizationNonce}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: https:; connect-src 'self'; frame-src 'self' tm-preview:; base-uri 'none'; form-action 'self'; frame-ancestors 'self'`);
      let asset;try{asset=await readFile(join(root,'public',file));}catch(e){if(e.code==='ENOENT'){respond(404,{error:'Not found'});return;}throw e;}
      if(file==='index.html'){
        const build=await buildId;
        if(build)asset=asset.toString('utf8').replace('<head>','<head><meta name="talkmap-build" content="'+build+'">');
      }
      res.writeHead(200,{'Content-Type':`${mime}; charset=utf-8`,'Cache-Control':'no-store'});res.end(asset);
    }catch(error){respond(400,{error:error.message});}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  origin=`http://127.0.0.1:${server.address().port}`;
  return { server, store, actions, token, url:`${origin}/#${token}`, origin,closeDesktop:()=>desktop?.close() };
}

if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]){
  const rpc=new CodexRPC({args:['app-server']}),desktop=new DesktopTools();
  try{
    await rpc.initialize();await desktop.initialize();let previous={};try{previous=JSON.parse(await readFile(join(stateDir,'runtime.json'),'utf8'));}catch{}
    let workspace=previous.workspace;try{const data=JSON.parse(await readFile(join(stateDir,'board.json'),'utf8'));workspace??=data.version===2?data.projects.find(p=>p.id===data.defaultProjectId)?.cwd:data.nodes[0]?.cwd;}catch{}
    const port=previous.origin?Number(new URL(previous.origin).port):56324;let map;try{map=await createMapServer({rpc,desktop,workspace:workspace||process.cwd(),port,token:previous.token||randomBytes(32).toString('hex')});}catch(e){if(e.code==='EADDRINUSE')throw Error(`地图固定端口 ${port} 已被占用，请关闭占用程序后再打开地图；地址不会自动改变`);throw e;}
    await mkdir(stateDir,{recursive:true});await writeFile(join(stateDir,'runtime.json'),JSON.stringify({pid:process.pid,url:map.url,origin:map.origin,token:map.token,workspace:workspace||process.cwd(),startedAt:new Date().toISOString()}));
    console.log(JSON.stringify({ready:true,url:map.url}));
    const cleanup=()=>{map.server.close();map.closeDesktop();rpc.close();process.exit();};process.on('SIGINT',cleanup);process.on('SIGTERM',cleanup);
  }catch(e){console.error(e.message);desktop.close();rpc.close();process.exitCode=1;}
}
