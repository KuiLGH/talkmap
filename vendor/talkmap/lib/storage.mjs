import {readdir,readFile,stat,lstat,realpath,rm} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {join,resolve,relative,isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID,createHash} from 'node:crypto';
const ids=text=>new Set(String(text).match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gi)?.map(v=>v.toLowerCase())||[]);
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export class StorageManager{
  constructor({store,uploads,documents,getThreadIds=async()=>[],sessionRoots=[join(homedir(),'.codex','sessions'),join(homedir(),'.codex','archived_sessions')],now=()=>Date.now()}){Object.assign(this,{store,uploads,documents,sessionRoots,getThreadIds,now});this.nativeFiles=new Map();this.plans=new Map();}
  async nativeReferences(known=null){
    const universe=known?[...known].sort().join():'all';if(this.universe!==universe){this.nativeFiles.clear();this.universe=universe;}
    const expected=await this.getThreadIds(),result=new Set(),files=[];let available=false;
    const walk=async directory=>{for(const e of await readdir(directory,{withFileTypes:true})){const p=join(directory,e.name);if(e.isSymbolicLink())throw Error('聊天日志目录含链接，已停止清理检查');if(e.isDirectory())await walk(p);else if(e.isFile()&&e.name.endsWith('.jsonl'))files.push(p);}};
    for(const root of this.sessionRoots)try{await walk(root);available=true;}catch(e){if(e.code!=='ENOENT')throw e;}
    if(!available)throw Error('无法验证客户端聊天附件引用，清理已禁用');const covered=new Set(files.flatMap(p=>[...ids(p)]));if(expected.some(id=>!covered.has(id.toLowerCase())))throw Error('部分当前或已归档聊天缺少本机日志，无法完整验证附件引用，已停止清理');
    for(const path of files){const before=await stat(path),signature=before.size+':'+before.mtimeMs;let entry=this.nativeFiles.get(path);if(entry?.signature!==signature){const found=new Set();let tail='';for await(const chunk of createReadStream(path,{encoding:'utf8'})){const text=tail+chunk;for(const id of ids(text))if(!known||known.has(id))found.add(id);tail=text.slice(-100);}const after=await stat(path);if(after.size!==before.size||after.mtimeMs!==before.mtimeMs)throw Error('客户端正在写入聊天记录，请稍后重试清理');entry={signature,ids:found};this.nativeFiles.set(path,entry);}for(const id of entry.ids)result.add(id);}
    const present=new Set(files);for(const path of this.nativeFiles.keys())if(!present.has(path))this.nativeFiles.delete(path);return result;
  }
  async inventory(){
    const files=[];for(const e of await readdir(this.uploads.directory,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e;})){
      if(!e.isDirectory()||!/^[a-f0-9-]{36}$/i.test(e.name))continue;
      try{const f=await this.uploads.get(e.name),entries=await readdir(join(this.uploads.directory,e.name),{withFileTypes:true});let bytes=0,previewBytes=0,safe=true;for(const child of entries){if(!child.isFile()||child.isSymbolicLink()||!(child.name===f.fileName||child.name==='metadata.json'||/^reader-[a-z0-9.-]+$/i.test(child.name))){safe=false;continue;}const s=await stat(join(this.uploads.directory,e.name,child.name));bytes+=s.size;if(child.name.startsWith('reader-'))previewBytes+=s.size;}files.push({id:f.id,projectId:f.projectId,name:f.name,createdAt:f.createdAt,bytes,previewBytes,safe});}catch{/* Unknown or damaged folders are never cleanup candidates. */}
    }return files;
  }
  async snapshot(extra=[],{verify=true}={}){
    const files=await this.inventory(),protectedIds=ids(JSON.stringify(this.store.data));for(const id of extra)protectedIds.add(String(id).toLowerCase());let cleanupError=null;
    try{if(verify)for(const id of await this.nativeReferences(new Set(files.map(f=>f.id))))protectedIds.add(id);}catch(e){cleanupError=e.message;}
    const candidates=cleanupError||!verify?[]:files.filter(f=>f.safe&&!protectedIds.has(f.id)&&Number.isFinite(f.createdAt)&&this.now()-f.createdAt>48*3600000);
    const memory=this.documents.cache.stats(),projects=this.store.data.projects.map(p=>{const owned=files.filter(f=>f.projectId===p.id);return {id:p.id,name:p.name,boardBytes:Buffer.byteLength(JSON.stringify(p.board)),files:owned.length,diskBytes:owned.reduce((n,f)=>n+f.bytes,0),previewBytes:owned.reduce((n,f)=>n+f.previewBytes,0),cacheBytes:memory.projects[p.id]?.bytes||0,cacheEntries:memory.projects[p.id]?.entries||0,frames:p.board.frames?.length||0,notes:Object.values(p.board.cardViews||{}).reduce((n,v)=>n+(v.annotations?.length||0),0),cards:p.board.nodes.length+(p.board.documents?.length||0),deleted:!!p.mapDeletedAt};});
    return {files,projects,candidates,cleanupError,referenceCheck:verify?'checked':'pending',memory,process:process.memoryUsage(),diskBytes:files.reduce((n,f)=>n+f.bytes,0)};
  }
  plan(kind,projectId,detail={}){const id=randomUUID(),plan={id,kind,projectId,expires:this.now()+5*60000,...detail};this.plans.set(id,plan);for(const [k,p] of this.plans)if(p.expires<this.now())this.plans.delete(k);return plan;}
  require(id,kind){const p=this.plans.get(id);if(!p||p.kind!==kind||p.expires<this.now())throw Error('确认已过期，请重新查看操作范围');return p;}
  async cleanupPlan(extra=[]){const s=await this.snapshot(extra);if(s.cleanupError)throw Error(s.cleanupError);const plan=this.plan('cleanup',null,{files:s.candidates.map(f=>({id:f.id,projectId:f.projectId,bytes:f.bytes}))});return {id:plan.id,count:plan.files.length,bytes:s.candidates.reduce((n,f)=>n+f.bytes,0),names:s.candidates.slice(0,30).map(f=>f.name)};}
  async cleanup(id,extra=[]){
    const plan=this.require(id,'cleanup'),s=await this.snapshot(extra);if(s.cleanupError)throw Error(s.cleanupError);const eligible=new Map(s.candidates.map(f=>[f.id,f]));let count=0,bytes=0;
    for(const f of plan.files){const current=eligible.get(f.id);if(!current||current.bytes!==f.bytes||current.projectId!==f.projectId)continue;
      const base=await realpath(this.uploads.directory),target=await realpath(join(base,f.id)),inside=relative(base,target);if(!inside||inside.startsWith('..')||isAbsolute(inside)||inside!==f.id||(await lstat(join(base,f.id))).isSymbolicLink())throw Error('清理路径校验失败');
      await rm(target,{recursive:true,force:false});this.documents.cache.clear(f.projectId);count++;bytes+=f.bytes;
    }this.plans.delete(id);return {count,bytes,skipped:plan.files.length-count};
  }
  projectPlan(projectId,mode){const p=this.store.project(projectId);if(!['delete','export-delete'].includes(mode))throw Error('删除方式无效');const fingerprint=digest(p.board),plan=this.plan('project',p.id,{mode,fingerprint});return {id:plan.id,name:p.name,mode,cards:p.board.nodes.length+(p.board.documents?.length||0),frames:p.board.frames?.length||0,notes:Object.values(p.board.cardViews||{}).reduce((n,v)=>n+(v.annotations?.length||0),0)};}
  async deleteProject(id,{exportSaved=false}={}){const plan=this.require(id,'project');if(plan.mode==='export-delete'&&(!plan.exportReady||!exportSaved))throw Error('请先导出地图并确认已保存');await this.store.update(data=>{const p=data.projects.find(p=>p.id===plan.projectId);if(!p||digest(p.board)!==plan.fingerprint)throw Error('地图内容已变化，请重新确认删除范围');const excluded=new Set([...(p.mapExcludedThreadIds||[]),...p.board.nodes.map(n=>n.id),...(p.board.chatArchive||[]).flatMap(e=>e.nodes?.map(n=>n.id)||[])]);p.mapExcludedThreadIds=[...excluded];p.mapDeletedAt=this.now();p.board={version:1,title:'会话地图',nodes:[],edges:[],trash:[],documents:[],frames:[],cardViews:{},camera:{x:90,y:100,zoom:1},revision:p.board.revision+1};for(const [key,e] of Object.entries(data.retainedResources||{}))if(e.projectId===p.id)delete data.retainedResources[key];for(const [key,e] of Object.entries(data.resourceEdges||{}))if(excluded.has(e.from)||excluded.has(e.to))delete data.resourceEdges[key];});this.documents.cache.clear(plan.projectId);this.plans.delete(id);return {projectId:plan.projectId};}
  markExport(id){const p=this.require(id,'project');if(digest(this.store.board(p.projectId))!==p.fingerprint)throw Error('地图内容已变化，请重新确认导出');p.exportReady=true;}
}
