import {randomUUID} from 'node:crypto';
import {readFile,mkdir,stat} from 'node:fs/promises';
import {join,isAbsolute} from 'node:path';
import {nativeTurn} from './cache.mjs';
import {UploadStore} from '../vendor/talkmap/lib/uploads.mjs';
const uuid=/^[a-f0-9-]{36}$/i;
function rewrite(value,aliases){if(typeof value==='string'){for(const [a,b] of aliases){if(value===a)value=b;else if(value.startsWith(a+':turn:'))value=b+value.slice(a.length);else value=value.split('file:'+a).join('file:'+b).split('/api/attachment/'+a).join('/api/attachment/'+b).split('/api/document-cover/'+a).join('/api/document-cover/'+b);}return value;}if(Array.isArray(value))return value.map(v=>rewrite(v,aliases));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>!['__proto__','prototype','constructor'].includes(k)).map(([k,v])=>[rewrite(k,aliases),rewrite(v,aliases)]));return value;}
export async function importMap(data,{map,cache,directory}){
  if(!data||typeof data!=='object')throw Error('地图格式无效');
  const source=data.project,original=source?.board||data.board;if(!original||!Array.isArray(original.nodes)||!Array.isArray(original.edges)||original.nodes.length>3000)throw Error('请选择 Talk Map 项目地图 JSON 备份');
  if(new Set(original.nodes.map(n=>n.id)).size!==original.nodes.length||original.nodes.some(n=>typeof n.id!=='string'||!n.id||n.id.length>200))throw Error('会话编号无效或重复');
  const projectId='desktop-project-'+randomUUID(),fallback=join(directory,'workspaces',projectId),name=String(source?.name||original.title||'导入的地图').slice(0,200);let cwd=fallback;
  if(typeof source?.cwd==='string'&&isAbsolute(source.cwd))try{if((await stat(source.cwd)).isDirectory())cwd=source.cwd;}catch{}
  if(cwd===fallback)await mkdir(cwd,{recursive:true});
  const uploads=new UploadStore(directory),aliases=new Map(original.nodes.map(n=>[n.id,randomUUID()])),assets=new Map();let total=0;
  if((data.attachments||[]).length>1000)throw Error('附件数量过多');
  for(const a of data.attachments||[]){if(!uuid.test(a.id)||a.encoding!=='base64'||typeof a.data!=='string'||a.data.length>29*1048576)throw Error('附件格式无效');const bytes=Buffer.from(a.data,'base64');total+=bytes.length;if(total>64*1048576)throw Error('附件总大小超过 64 MB');const f=await uploads.save(projectId,a.name,bytes);aliases.set(a.id,f.id);assets.set(f.id,f);}
  const board=rewrite(structuredClone(original),aliases),histories=rewrite(data.histories||{},aliases);board.revision=0;board.submissions={};board.layoutUndo=[];board.camera??={x:90,y:100,zoom:1};board.cardViews??={};board.trash??=[];
  board.documents=(board.documents||[]).map(d=>{const f=assets.get(d.uploadId);const {sourcePath,...safe}=d;if(d.kind==='website'||d.kind==='shortcut')return safe;if(f)return {...safe,file:f,coverUrl:null};return {...safe,unavailable:true,coverUrl:null,summary:'此备份未包含原附件。请从独立版重新导入文件。'};});
  let complete=0,incomplete=0;
  for(const n of board.nodes){if(typeof n.id!=='string'||!n.id||n.id.length>200)throw Error('会话编号无效');const turns=histories[n.id];const full=Array.isArray(turns)&&turns.length>0;
    cache.setThread({id:n.id,cwd,name:n.title||'历史聊天',projectId,owned:false,historyComplete:full,imported:true,parentThreadId:n.parentId,updatedAt:n.updatedAt});
    if(full){for(const t of turns)cache.saveTurn(n.id,nativeTurn(t));complete++;}
    else{const keys=new Set(Object.keys(board.cardViews).filter(k=>k.startsWith(n.id+':turn:')).map(k=>k.slice((n.id+':turn:').length)));for(const e of board.edges){if(e.from===n.id&&e.fromTurnId)keys.add(e.fromTurnId);if(e.to===n.id&&e.toTurnId)keys.add(e.toTurnId);}if(!keys.size)keys.add('offline-snapshot');for(const id of keys){const title=board.cardViews[n.id+':turn:'+id]?.title||n.title||'历史卡片';cache.saveTurn(n.id,{id,status:'completed',items:[{type:'userMessage',content:[{type:'text',text:'导入卡片：'+title}]},{type:'agentMessage',phase:'final_answer',text:'此文件保存了地图布局和笔记，没有包含这轮完整问答。请导入“存储与缓存管理 → 导出并删除地图”生成的含问答备份；原插件数据未改动。'+(keys.size===1&&n.excerpt?'\n\n已有片段：\n'+n.excerpt:'')}]});}incomplete++;}
    n.cwd=cwd;n.projectId=projectId;delete n.nativeManaged;delete n.nativeListed;
  }
  await map.store.update(s=>{s.projects.push({id:projectId,nativeId:projectId,nativeOrigin:'desktop',nativePresent:true,name,cwd,roots:[cwd],board});s.defaultProjectId=projectId;});
  return {projectId,name,complete,incomplete,attachments:assets.size};
}
export async function importPluginCopy({map,cache,directory,pluginDirectory}){
  const original=JSON.parse(await readFile(join(pluginDirectory,'board.json'),'utf8'));if(original.version!==2)throw Error('当前插件地图格式无法直接复制，请先导出单个项目');const results=[];
  for(const p of original.projects.filter(p=>p.board.nodes.length||p.board.documents?.length||p.board.frames?.length)){const attachments=[];const ids=new Set(JSON.stringify(p.board).match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gi)||[]);const oldUploads=new UploadStore(pluginDirectory);let size=0;for(const id of ids)try{const file=await oldUploads.get(id,p.id);size+=file.size;if(size>64*1048576)throw Error('项目附件超过复制上限，请先从插件按项目导出');attachments.push({id,name:file.name,encoding:'base64',data:(await readFile(file.path)).toString('base64')});}catch(e){if(e.message.includes('复制上限'))throw e;}
    results.push(await importMap({project:p,attachments},{map,cache,directory}));}
  return {projects:results,projectId:results[0]?.projectId,message:'只读复制完成。布局与笔记已导入；完整问答请通过含历史的项目备份导入。'};
}
