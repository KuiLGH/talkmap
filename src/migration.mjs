import {readFile,writeFile,mkdir,readdir,lstat,cp,stat,access} from 'node:fs/promises';
import {join,relative,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {normalizeTurn} from '../vendor/talkmap/lib/turns.mjs';
import {publicTurn} from './cache.mjs';

const digest=value=>createHash('sha256').update(value).digest('hex');
export function migrationInventory(data){
  const refs=new Map();for(const p of data.projects){for(const n of [...p.board.nodes,...(p.board.trash||[]).map(v=>v.node),...(p.board.chatArchive||[]).flatMap(v=>v.nodes||[])].filter(Boolean))refs.set(n.id,{...n,projectId:p.id,cwd:n.cwd||p.cwd});}
  for(const r of Object.values(data.retainedResources||{}))if(r.node&&!refs.has(r.node.id))refs.set(r.node.id,{...r.node,projectId:r.projectId});
  return [...refs.values()];
}
export function mapCounts(data){return {projects:data.projects.length,threads:data.projects.reduce((n,p)=>n+p.board.nodes.length,0),frames:data.projects.reduce((n,p)=>n+(p.board.frames?.length||0),0),notes:data.projects.reduce((n,p)=>n+Object.values(p.board.cardViews||{}).reduce((s,v)=>s+(v.annotations?.length||0),0),0),documents:data.projects.reduce((n,p)=>n+(p.board.documents?.length||0),0),edges:data.projects.reduce((n,p)=>n+p.board.edges.length,0)};}
async function copyImmutableUploads(source,directory){
  const root=join(source,'uploads'),target=join(directory,'uploads');await mkdir(target,{recursive:true});let files=0,bytes=0;
  for(const entry of await readdir(root,{withFileTypes:true}).catch(e=>{if(e.code==='ENOENT')return [];throw e;})){
    if(!entry.isDirectory()||entry.isSymbolicLink()||!/^[a-f0-9-]{36}$/i.test(entry.name))continue;
    const folder=join(root,entry.name),meta=JSON.parse(await readFile(join(folder,'metadata.json'),'utf8'));
    if(meta.id!==entry.name||typeof meta.fileName!=='string'||/[\\/]/.test(meta.fileName))throw Error('原附件元数据无效，迁移已停止');
    const original=join(folder,meta.fileName);if((await lstat(original)).isSymbolicLink())throw Error('附件包含链接，迁移已停止');
    const buffer=await readFile(original),hash=digest(buffer);if(meta.contentHash&&meta.contentHash!==hash)throw Error('原附件校验失败：'+meta.name);
    const to=join(target,entry.name);try{const existing=JSON.parse(await readFile(join(to,'metadata.json'),'utf8'));if(existing.projectId!==meta.projectId||digest(await readFile(join(to,existing.fileName)))!==hash)throw Error('目标附件编号冲突，未覆盖已有文件');}catch(e){if(e.code!=='ENOENT')throw e;await mkdir(to,{recursive:true});await writeFile(join(to,meta.fileName),buffer,{flag:'wx'});await writeFile(join(to,'metadata.json'),JSON.stringify(meta),{flag:'wx'});}
    if(digest(await readFile(join(to,meta.fileName)))!==hash)throw Error('目标附件校验失败');files++;bytes+=buffer.length;
  }
  return {files,bytes};
}
export async function migratePlugin({source,directory,cache,rpc,onProgress=()=>{},allowPartial=false,reuseCompleted=false,recoverHistory}={}){
  const path=join(source,'board.json'),raw=await readFile(path),original=JSON.parse(raw),fingerprint=digest(raw);
  if(original.version!==2||!Array.isArray(original.projects))throw Error('原插件地图版本不支持');
  const marker=cache.setting('pluginMigration');if(marker)return {...marker,alreadyMigrated:true};
  const backup=join(directory,'backups','plugin-'+new Date().toISOString().replace(/[:.]/g,'-'));await mkdir(backup,{recursive:true});await writeFile(join(backup,'source-board.json'),raw,{flag:'wx'});
  let current={version:2,projects:[],revision:0};try{current=JSON.parse(await readFile(join(directory,'board.json')));}catch(e){if(e.code!=='ENOENT')throw e;}
  await writeFile(join(backup,'desktop-board-before.json'),JSON.stringify(current),{flag:'wx'});
  const attachments=await copyImmutableUploads(source,directory),refs=migrationInventory(original),failures=[],recoveries=[];let turns=0,complete=0;
  for(const [index,n] of refs.entries()){
    onProgress({index:index+1,total:refs.length,complete,turns});
    try{
      if(reuseCompleted&&cache.thread(n.id)?.historyComplete===true){const saved=cache.turns(n.id);if(saved.length){complete++;turns+=saved.length;continue;}}
      const snapshot=await rpc.call('thread/read',{threadId:n.id,includeTurns:false});const all=[],seen=new Set();let cursor=null,done=false;
      for(let page=0;page<1000;page++){
        const r=await rpc.call('thread/turns/list',{threadId:n.id,limit:5,itemsView:'full',sortDirection:'desc',...(cursor?{cursor}:{})},90000);all.push(...r.data.map(t=>publicTurn(normalizeTurn(t))));
        if(!r.nextCursor){done=true;break;}if(seen.has(r.nextCursor))throw Error('历史分页重复');seen.add(r.nextCursor);cursor=r.nextCursor;
      }
      if(!done)throw Error('历史过长，分页未完成');
      cache.setThread({...snapshot.thread,id:n.id,turns:undefined,projectId:n.projectId,cwd:n.cwd||snapshot.thread.cwd,backend:'native-client',historyComplete:true});
      cache.replaceTurns(n.id,[...new Map(all.reverse().map(t=>[t.id,t])).values()]);turns+=all.length;complete++;
    }catch(e){
      try{if(!recoverHistory)throw e;const recovered=await recoverHistory(n.id);cache.setThread({...n,backend:'native-client',historyComplete:true,publicLogRecovered:true});cache.replaceTurns(n.id,recovered.turns);turns+=recovered.turns.length;complete++;recoveries.push({id:n.id,source:recovered.source,ignoredMalformedRecords:recovered.ignoredMalformedRecords,sourceHash:recovered.sourceHash});}
      catch(error){failures.push({id:n.id,title:n.title,projectId:n.projectId,error:error.message});cache.setThread({...n,backend:'native-client',historyComplete:false});}
    }
  }
  const liveIds=new Set(original.projects.flatMap(p=>p.board.nodes.map(n=>n.id))),missing=failures.filter(f=>liveIds.has(f.id));
  const report={version:1,migratedAt:new Date().toISOString(),sourceFingerprint:fingerprint,sourceRevision:original.revision,counts:mapCounts(original),completeThreads:complete,publicTurns:turns,failures,recoveries,attachments,backup};
  await writeFile(join(backup,'report.json'),JSON.stringify(report,null,2));
  if(missing.length&&!allowPartial)throw Error('有 '+missing.length+' 条可见会话无法完整读取，未切换地图；详情见 '+join(backup,'report.json'));
  const result=structuredClone(original),ids=new Set(result.projects.map(p=>p.id));
  for(const project of current.projects){if(ids.has(project.id))throw Error('项目编号冲突，未覆盖已有地图');project.localSnapshot=true;project.nativeId=project.id;project.nativePresent=true;project.nativeOrigin='desktop';project.name=project.name+'（旧测试版 · 离线保留）';result.projects.push(project);for(const n of project.board.nodes)cache.setThread({id:n.id,backend:'local-snapshot',projectId:project.id});}
  result.revision=(result.revision||0)+1;result.migration={source:'codex-talk-map',migratedAt:report.migratedAt};
  const tmp=join(directory,'board-migration.tmp');await writeFile(tmp,JSON.stringify(result,null,2));const {rename}=await import('node:fs/promises');await rename(tmp,join(directory,'board.json'));
  cache.setSetting('pluginMigration',report);await writeFile(join(directory,'migration-report.json'),JSON.stringify(report,null,2));return report;
}
