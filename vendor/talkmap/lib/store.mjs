import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { dirname, basename, normalize, win32 } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import {normalizeTurn} from './turns.mjs';

export class BoardStore {
  constructor(path) { this.path = path; this.queue = Promise.resolve(); }
  async load() {
    try { this.data = JSON.parse(await readFile(this.path, 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; this.data = { version: 1, title: '我的会话地图', nodes: [], edges: [], camera: { x: 90, y: 100, zoom: 1 }, revision: 0 }; }
    if (this.data.version !== 1 || !Array.isArray(this.data.nodes)) throw new Error('无法读取地图文件，请保留原文件并检查版本');
    return this.data;
  }
  update(fn,{onlyIfChanged=false}={}) {
    const job = this.queue.then(async () => {
      const next = structuredClone(this.data); const result = await fn(next);if(onlyIfChanged&&JSON.stringify(next)===JSON.stringify(this.data))return result;next.revision++;
      await mkdir(dirname(this.path), { recursive: true });
      const temp = `${this.path}.${randomUUID()}.tmp`; await writeFile(temp, JSON.stringify(next, null, 2), 'utf8'); await rename(temp, this.path);
      this.data = next; return result;
    });
    this.queue = job.catch(() => {}); return job;
  }
}

export function pathKey(value='') {
  return (/^[a-z]:[\\/]|^\\\\/i.test(value)?win32.normalize(value).toLowerCase():normalize(value)).replace(/[\\/]+$/,'');
}
function folderName(cwd){return (/^[a-z]:[\\/]/i.test(cwd)?win32.basename(cwd):basename(cwd))||cwd;}
function blankBoard(){return {version:1,title:'会话地图',nodes:[],edges:[],trash:[],camera:{x:90,y:100,zoom:1},revision:0};}
export class ProjectStore extends BoardStore {
  async load({workspace,nativeProjects=[]}) {
    let previous=null;try{previous=JSON.parse(await readFile(this.path,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(previous&&![1,2].includes(previous.version))throw new Error('无法读取地图版本，请保留原文件');
    this.data=previous?.version===2?previous:{version:2,projects:[],defaultProjectId:null,revision:0};
    this.syncNative(nativeProjects);
    if(previous?.version===1){
      try{await writeFile(this.path+'.v1-backup.json',JSON.stringify(previous,null,2),{flag:'wx'});}catch(e){if(e.code!=='EEXIST')throw e;}
      for(const node of previous.nodes){let project=this.find(node.cwd||workspace,node.projectId)||this.ensure(node.cwd||workspace);project.board.nodes.push(node);project.board.camera={...previous.camera};}
      for(const project of this.data.projects){const ids=new Set(project.board.nodes.map(n=>n.id));project.board.edges=previous.edges.filter(e=>ids.has(e.from)&&ids.has(e.to));}
    }
    const current=this.find(workspace)||this.ensure(workspace);
    this.data.defaultProjectId=this.data.defaultProjectId||current.id;
    await this.update(()=>{});return this.data;
  }
  ensure(cwd,name,nativeId=null,roots=[cwd],data=this.data,identitySource='app-server'){
    const existing=data.projects.find(p=>nativeId&&(p.nativeId===nativeId||p.nativeAliases?.includes(nativeId)))||data.projects.find(p=>pathKey(p.cwd)===pathKey(cwd)&&(!nativeId||!p.nativeId||identitySource==='desktop'&&p.nativeOrigin!=='desktop'));
    if(existing){if(nativeId){
      if(existing.nativeOrigin==='desktop'&&identitySource!=='desktop'){existing.appServerProjectId=nativeId;existing.nativeAliases=[...new Set([...(existing.nativeAliases||[]),nativeId])];}
      else{if(identitySource==='desktop'&&existing.nativeId&&existing.nativeId!==nativeId){existing.appServerProjectId=existing.nativeId;existing.nativeAliases=[...new Set([...(existing.nativeAliases||[]),existing.nativeId])];}existing.nativeId=nativeId;existing.nativeOrigin=identitySource;existing.name=name||existing.name;existing.cwd=cwd;existing.roots=roots;}
    }return existing;}
    const project={id:'project-'+createHash('sha256').update(nativeId||pathKey(cwd)).digest('hex').slice(0,20),nativeId,nativeOrigin:identitySource,name:name||folderName(cwd),cwd,roots,board:blankBoard()};data.projects.push(project);return project;
  }
  syncNative(projects){for(const p of projects){const roots=(p.roots||[]).map(r=>r.path).filter(Boolean);if(roots.length)this.ensure(roots[0],p.name,p.id,roots);}}
  find(cwd,nativeId=null){
    if(nativeId){const native=this.data.projects.find(p=>(p.nativeId===nativeId||p.nativeAliases?.includes(nativeId))&&p.nativePresent!==false);if(native)return native;}
    const key=pathKey(cwd);return this.data.projects.filter(p=>p.nativePresent!==false&&(p.roots||[p.cwd]).some(root=>key===pathKey(root)||key.startsWith(pathKey(root)+'\\')||key.startsWith(pathKey(root)+'/'))).sort((a,b)=>b.cwd.length-a.cwd.length)[0];
  }
  project(id=this.data.defaultProjectId){const project=this.data.projects.find(p=>p.id===id);if(!project)throw new Error('项目不存在，请重新选择');return project;}
  board(id){return this.project(id).board;}
  async updateBoard(id,fn){return this.update(data=>{const p=data.projects.find(p=>p.id===(id||data.defaultProjectId));if(!p)throw new Error('项目不存在');const result=fn(p.board);p.board.revision++;return result;});}
  summaries(){return this.data.projects.map(({board,...p})=>({...p,count:board.nodes.length}));}
}

export function metadata(thread) {
  return { id: thread.id, title: thread.name || thread.preview?.split('\n')[0]?.slice(0, 100) || '新会话', preview: thread.preview || '', cwd: thread.cwd, projectId:thread.projectId||null, model: thread.model, updatedAt: thread.updatedAt, parentId: thread.forkedFromId || thread.parentThreadId || null };
}
import {publicQuestions} from '../public/vendor/ordinary-questions.mjs';
export function cleanTurns(turns) {
  turns=turns.map(turn=>normalizeTurn(turn));
  let budget=380*1024;
  return turns.map(turn => ({id:turn.id,status:turn.status,startedAt:turn.startedAt,completedAt:turn.completedAt,durationMs:turn.durationMs,error:turn.error?.message?.slice(0,2000)||null,items:(turn.items||[]).filter(item=>['userMessage','agentMessage','imageView'].includes(item.type)).map(item=>{
    const role=item.type==='userMessage'?'user':'assistant';
    const original=item.type==='userMessage'?(item.content||[]).filter(c=>c.type==='text').map(c=>c.text).join('\n'):item.type==='agentMessage'?item.text||'':'';
    let text=original.slice(0,64000);while(Buffer.byteLength(JSON.stringify(text))>budget&&text.length)text=text.slice(0,Math.floor(text.length*.8));budget-=Buffer.byteLength(JSON.stringify(text));
    const images=item.type==='userMessage'?(item.content||[]).filter(c=>c.type==='localImage'||c.type==='image').slice(0,12).map(c=>({source:c.path||c.url,alt:'聊天附件'})):item.type==='imageView'?[{source:item.path,alt:'查看的图片'}]:[];
    const questions=item.type==='agentMessage'?publicQuestions(item.questions):[];
    const size=questions.length?Buffer.byteLength(JSON.stringify(questions))+16:0;
    const include=size>0&&size<=budget;if(include)budget-=size;
    return {id:item.id,role,phase:item.phase,text,images,...(include?{questions}:{}),...(text.length<original.length?{truncated:true}:{})};
  })}));
}
export function addNode(board, thread, { x, y, owned = false, parentId = null } = {}) {
  const existing = board.nodes.find(n => n.id === thread.id); if (existing) return existing;
  const index = board.nodes.length;
  const node = { ...metadata(thread), x: Number.isFinite(x) ? x : (index % 3) * 390, y: Number.isFinite(y) ? y : Math.floor(index / 3) * 340, owned, note: '', excerpt: '' };
  if(owned)node.syncGraceUntil=Date.now()+30000;
  if(parentId)node.parentId=parentId;
  board.nodes.push(node);
  const parent = parentId || node.parentId;
  if (parent && board.nodes.some(n => n.id === parent)) board.edges.push({ id: randomUUID(), from: parent, to: node.id, kind: 'fork' });
  return node;
}
