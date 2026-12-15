import {createHash} from 'node:crypto';
import {addNode,pathKey} from './store.mjs';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,20);
const isLocal=p=>p.projectKind!=='chatgpt'&&p.projectKind!=='remote'&&p.path&&(!p.hostId||p.hostId==='local');
function destination(data,t){
  const projects=data.projects.filter(p=>p.nativePresent===true);
  const explicit=projects.find(p=>p.nativeId===t.projectId||p.nativeAliases?.includes(t.projectId));if(explicit)return explicit;
  const key=pathKey(t.cwd||'');
  return projects.filter(p=>(p.roots||[p.cwd]).some(root=>key===pathKey(root)||key.startsWith(pathKey(root)+'\\')||key.startsWith(pathKey(root)+'/'))).sort((a,b)=>b.cwd.length-a.cwd.length)[0];
}
function detach(data,project,node,reason){
  const board=project.board,views={};
  for(const [key,value] of Object.entries(board.cardViews||{}))if(key===node.id||key.startsWith(node.id+':turn:')){views[key]=value;delete board.cardViews[key];}
  data.resourceEdges??={};for(const e of board.edges)if(e.from===node.id||e.to===node.id)data.resourceEdges[e.id]=e;
  board.edges=board.edges.filter(e=>e.from!==node.id&&e.to!==node.id);board.nodes=board.nodes.filter(n=>n.id!==node.id);
  const entry={node,views,projectId:project.id,reason};data.retainedResources??={};data.retainedResources[node.id]=entry;return entry;
}
function archivedRecord(data,id){
  for(const project of data.projects){for(const e of project.board.chatArchive||[]){const node=e.nodes?.find(n=>n.id===id);if(node)return {node,views:Object.fromEntries(Object.entries(project.board.cardViews||{}).filter(([key])=>key===id||key.startsWith(id+':turn:'))),projectId:project.id};}
    const old=project.board.trash?.find(e=>e.node?.id===id);if(old)return {node:old.node,views:{},projectId:project.id};}
}

export class ResourceSync {
  constructor({store,getDesktop,rpc,interval=1800,now=()=>Date.now()}){this.store=store;this.getDesktop=getDesktop;this.rpc=rpc;this.interval=interval;this.now=now;this.lastAttempt=-Infinity;this.flight=null;this.generation=0;this.mutations=0;this.status={projectsAt:null,chatsAt:null,error:null,mode:'waiting'};}
  async mutation(fn){this.mutations++;this.generation++;try{return await fn();}finally{this.mutations--;this.generation++;this.lastAttempt=-Infinity;}}
  refresh({force=false}={}){
    if(!this.getDesktop()?.available){this.status.mode='disconnected';return Promise.resolve(this.status);}
    if(this.flight)return this.flight;
    if(this.mutations||!force&&this.now()-this.lastAttempt<this.interval)return Promise.resolve(this.status);
    this.lastAttempt=this.now();const generation=this.generation;
    this.flight=this.read(generation).finally(()=>this.flight=null);return this.flight;
  }
  async threads(desktop,{archived=false}={}){
    const threads=new Map(),seen=new Set();let cursor;
    for(let page=0;page<200;page++){
      const r=await desktop.call('list_threads',{mode:'history',source:'codex',hostId:'local',archived,limit:50,...(cursor?{cursor}:{})});
      if(!Array.isArray(r.threads))throw Error('客户端会话列表格式无效，保留上次画布');
      for(const t of r.threads)if(t.id&&(!t.hostId||t.hostId==='local')&&(!t.kind||t.kind==='codex'))threads.set(t.id,t);
      if(!r.nextCursor)return [...threads.values()];
      if(typeof r.nextCursor!=='string'||seen.has(r.nextCursor))throw Error('会话分页未完整读取，保留上次画布');
      seen.add(r.nextCursor);cursor=r.nextCursor;
    }
    throw Error('客户端聊天数量超出本次同步范围，保留上次画布');
  }
  async read(generation){
    const desktop=this.getDesktop();this.status.mode='syncing';
    const [projectResult,threadResult]=await Promise.allSettled([desktop.call('list_projects'),this.threads(desktop)]);
    if(generation!==this.generation||this.mutations){this.lastAttempt=-Infinity;return this.status;}
    const errors=[];let projects=null,threads=null;
    if(projectResult.status==='fulfilled'&&Array.isArray(projectResult.value.projects))projects=projectResult.value.projects.filter(isLocal);
    else errors.push(projectResult.status==='rejected'?projectResult.reason.message:'客户端项目列表格式无效');
    if(threadResult.status==='fulfilled')threads=threadResult.value;else errors.push(threadResult.reason.message);
    // Parent relationships are metadata only. A failed enrichment must never
    // erase a valid desktop entry or fetch/generate its conversation body.
    const known=new Set(this.store.data.projects.flatMap(p=>p.board.nodes.map(n=>n.id)));
    const extras=new Map(),newThreads=(threads||[]).filter(t=>!known.has(t.id)&&!this.store.data.retainedResources?.[t.id]);
    for(let i=0;i<newThreads.length;i+=4){await Promise.allSettled(newThreads.slice(i,i+4).map(async t=>{try{const r=await this.rpc.call('thread/read',{threadId:t.id,includeTurns:false});if(r.thread)extras.set(t.id,{parentId:r.thread.forkedFromId||r.thread.parentThreadId||null,model:r.thread.model});}catch{}}));}
    if(generation!==this.generation||this.mutations){this.lastAttempt=-Infinity;return this.status;}
    if(projects||threads)await this.store.update(data=>{
      // Check inside the persistence queue as well: a native action may have
      // started while this reconciliation waited behind a layout/note write.
      if(generation!==this.generation||this.mutations){this.lastAttempt=-Infinity;return;}
      const boardsBefore=new Map(data.projects.map(p=>[p.id,JSON.stringify(p.board)]));
      if(projects){const ids=new Set(projects.map(p=>p.projectId));for(const p of data.projects)p.nativePresent=!!p.nativeId&&ids.has(p.nativeId);
        for(const p of projects){const project=this.store.ensure(p.path,p.label,p.projectId,[p.path],data,'desktop');project.nativePresent=true;project.nativeManaged=true;project.hostId='local';}
        const order=new Map(projects.map((p,i)=>[p.projectId,i]));data.projects.sort((a,b)=>(order.get(a.nativeId)??100000)-(order.get(b.nativeId)??100000));
        data.nativeCatalogSynced=true;const available=data.projects.filter(p=>p.nativePresent);if(!available.some(p=>p.id===data.defaultProjectId)&&available.length)data.defaultProjectId=available[0].id;
      }
      // Membership removal is permitted only after BOTH complete snapshots.
      if(threads&&projects){
        const ids=new Set(threads.map(t=>t.id));const owners=new Map(data.projects.flatMap(p=>p.board.nodes.map(n=>[n.id,{project:p,node:n}])));
        for(const t of threads){const target=destination(data,t),owner=owners.get(t.id);if(!target){if(owner)detach(data,owner.project,owner.node,'project-unavailable');continue;}
          if(target.mapExcludedThreadIds?.includes(t.id))continue;
          let saved;if(owner&&owner.project.id!==target.id)saved=detach(data,owner.project,owner.node,'moved');
          else if(!owner)saved=data.retainedResources?.[t.id]||archivedRecord(data,t.id);
          let n=owner?.project.id===target.id?owner.node:null;
          if(!n){if(saved){n=saved.node;target.board.nodes.push(n);target.board.cardViews??={};Object.assign(target.board.cardViews,saved.views);}else{const y=target.board.nodes.length?Math.max(...target.board.nodes.map(n=>n.y))+362:82;n=addNode(target.board,{id:t.id,name:t.title,cwd:t.cwd||target.cwd},{x:86,y});}}
          const extra=extras.get(t.id)||{};const title=t.title||t.preview?.slice(0,100)||n.title;
          const fields={title,cwd:t.cwd||target.cwd,projectId:target.nativeId,updatedAt:t.updatedAt??n.updatedAt,parentId:extra.parentId??n.parentId??null};
          if(extra.model!==undefined||n.model!==undefined)fields.model=extra.model??n.model;
          Object.assign(n,fields,{nativeManaged:true,nativeListed:true,resourceRevision:digest(fields)});delete n.syncGraceUntil;
          if(data.retainedResources)delete data.retainedResources[t.id];
          for(const project of data.projects)for(const entry of project.board.chatArchive||[])if(entry.archivedIds.includes(t.id))entry.archivedIds=entry.archivedIds.filter(id=>id!==t.id);
        }
        for(const project of data.projects){const pending=new Set(Object.values(project.board.submissions||{}).filter(e=>e.phase!=='sent').map(e=>e.threadId));
          for(const n of [...project.board.nodes])if(!ids.has(n.id)&&!pending.has(n.id)&&!(n.syncGraceUntil>this.now()))detach(data,project,n,'not-in-client');
          project.board.chatArchive=(project.board.chatArchive||[]).filter(e=>e.archivedIds.length);
        }
        for(const [id,edge] of Object.entries(data.resourceEdges||{})){const target=data.projects.find(p=>p.board.nodes.some(n=>n.id===edge.from)&&p.board.nodes.some(n=>n.id===edge.to));if(target){if(!target.board.edges.some(e=>e.id===edge.id))target.board.edges.push(edge);delete data.resourceEdges[id];}}
      }
      for(const p of data.projects)if(boardsBefore.has(p.id)&&boardsBefore.get(p.id)!==JSON.stringify(p.board))p.board.revision++;
    },{onlyIfChanged:true});
    if(generation!==this.generation){this.lastAttempt=-Infinity;return this.status;}
    const at=this.now();if(projects)this.status.projectsAt=at;if(projects&&threads)this.status.chatsAt=at;
    this.lastAttempt=at;this.status.error=errors.length?errors.join('；'):null;this.status.mode=errors.length?'stale':'live';return this.status;
  }
}
