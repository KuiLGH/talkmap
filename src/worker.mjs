import {mkdir,readFile,writeFile,access,readdir} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {openCodex} from '../vendor/talkmap/lib/launch.mjs';
import {ChatCache,assertIsolated} from './cache.mjs';
import {modelBlock,ClientRuntime,clientAdapter,seedDesktopContext} from './client-runtime.mjs';
import {importMap} from './importer.mjs';
import {syncProjectFolder,localProjects,syncCreatedProject} from './project-sync.mjs';
import {dataDirectory} from './data-paths.cjs';
const root=dirname(dirname(fileURLToPath(import.meta.url))),directory=assertIsolated(dataDirectory({root}),join(homedir(),'.codex','talk-map'));
const offline=process.argv.includes('--offline');
await mkdir(directory,{recursive:true});process.env.TALK_MAP_DATA=directory;process.env.TEMP=process.env.TMP=join(directory,'temp');await mkdir(process.env.TEMP,{recursive:true});
const portablePython=join(root,'runtime','python','python.exe');try{await access(portablePython);process.env.TALK_MAP_PYTHON=portablePython;}catch{}
const {createMapServer}=await import('../vendor/talkmap/server.mjs');
const cache=new ChatCache(directory);
const noConnection=()=>{throw Error('本次以离线模式启动，未连接 Codex');};
const runtime=new ClientRuntime({cache,directory,...(offline?{rpcFactory:noConnection,desktopFactory:noConnection}:{})}),desktop=clientAdapter(runtime);
if(offline)runtime.reason='本次以离线模式启动，未连接 Codex';
else try{await seedDesktopContext(directory);}catch(e){runtime.reason=e.message;}
let previous={};try{previous=JSON.parse(await readFile(join(directory,'desktop-runtime.json')));}catch{}
let service={};try{service=JSON.parse(await readFile(join(directory,'service-session.json')));}catch{}
const port=process.argv.includes('--fixture')?0:service.port||Number(previous.origin&&new URL(previous.origin).port)||0;
const token=process.argv.includes('--fixture')?'desktop-browser-test':service.token||randomBytes(32).toString('hex');
let workspace=join(directory,'workspaces','我的项目');try{const data=JSON.parse(await readFile(join(directory,'board.json')));workspace=data.projects.find(p=>p.id===data.defaultProjectId)?.cwd||workspace;}catch{}
const sessions=offline?[]:[join(homedir(),'.codex','sessions'),join(homedir(),'.codex','archived_sessions'),join(directory,'engine','codex','sessions')];
const map=await createMapServer({rpc:runtime,desktop,directory,workspace,nativeProjects:[],port,token,sessionRoots:sessions,forkRpcFactory:()=>runtime.forkRpc()});runtime.map=map;
const cleanupPlan=map.actions.storageCleanupPlan,cleanup=map.actions.storageCleanup;
map.actions.storageCleanupPlan=p=>cleanupPlan({...p,protectedIds:[...new Set([...(p.protectedIds||[]),...cache.protectedIds()])]});map.actions.storageCleanup=p=>cleanup({...p,protectedIds:[...new Set([...(p.protectedIds||[]),...cache.protectedIds()])]});
const skipStartup=offline||process.argv.includes('--fixture');
let blocked='',probing;
// The adapter process may outlive Codex. Check the bound named pipe without
// reading a conversation or polling the account on every heartbeat.
async function checkPipe(){
  const desktop=runtime.desktop,pipe=desktop?.pipePath;
  if(process.platform!=='win32'||!runtime.available||!pipe)return;
  const pipes=await readdir('\\\\.\\pipe\\').catch(()=>null);
  if(pipes&&desktop.pipePath===pipe&&!pipes.includes(pipe.split('\\').at(-1))){
    desktop.close();
    runtime.reason='Codex 客户端已断开，请重新打开并连接。';
  }
}
map.actions.connectionHeartbeat=async()=>{
  await checkPipe();
  return {connected:runtime.available,skipStartup};
};
map.actions.desktopStatus=async({waitForStartup=false,probe=false}={})=>{
  if(waitForStartup && !skipStartup)await runtime.job;
  if(probe&&!skipStartup){
    await checkPipe();
    probing??=modelBlock(runtime).finally(()=>probing=null);
    blocked=await probing;
  }
  return {...runtime.status(),modelBlock:runtime.available?blocked:'',fixture:process.argv.includes('--fixture'),offline,skipStartup,migration:cache.setting('pluginMigration')};
};
map.actions.desktopConnect=async()=>{const s=await runtime.connect();if(s.connected)await map.actions.sync();return s;};
map.actions.reconnectDesktop=map.actions.desktopConnect;
if(offline)map.actions.connectDesktop=noConnection;
map.actions.launchDesktop=async()=>offline?noConnection():map.actions.connectDesktop({launch:true});
const navigateThread=map.actions.desktopOpen;
let navigation=0;
map.actions.desktopOpen=async p=>{
  const seq=++navigation;
  if(process.platform!=='win32'||skipStartup)return navigateThread(p);
  const node=map.store.board(p.projectId).nodes.find(n=>n.id===p.id);
  if(!node||runtime.offline(p.id)||!/^[a-f0-9-]{36}$/i.test(p.id))throw Error('找不到对应的 Codex 聊天');
  // The protocol also brings up a closed/minimized desktop client.
  try{await openCodex(p.id);}catch{await navigateThread(p);}
  if(seq!==navigation)return {};
  const script=await readFile(join(root,'src','locate-question.ps1'),'utf8');
  const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const command=Buffer.from('[Console]::InputEncoding=[Text.Encoding]::UTF8\n'+script,'utf16le').toString('base64');
  const question=typeof p.question==='string'?p.question.trim().slice(0,160):'';
  const located=await new Promise(resolve=>{
    const proc=execFile(ps,['-NoProfile','-NonInteractive','-EncodedCommand',command],
      {windowsHide:true,timeout:6500},(err,out)=>resolve(!err&&out.trim()==='located'));
    proc.stdin.on('error',()=>{});
    proc.stdin.end(question);
  });
  return {located};
};
map.actions.openNative=async p=>map.actions.desktopOpen(p);
map.actions.desktopLogin=async()=>{throw Error('客户端连接模式直接使用 Codex 客户端的登录，请在 Codex 中登录后重连。');};
map.actions.desktopImport=async p=>{const r=await importMap(p.data,{map,cache,directory});await map.store.update(s=>{s.projects.find(p=>p.id===r.projectId).localSnapshot=true;});for(const n of map.store.board(r.projectId).nodes)cache.setThread({id:n.id,backend:'local-snapshot'});return r;};
map.actions.desktopCopyPlugin=async()=>{const migration=cache.setting('pluginMigration');return {migration,message:migration?'迁移已保留原会话编号。为保护桌面端后续编辑，不会重复覆盖地图。':'此设备尚未迁移插件数据。可从客户端菜单导入离线地图备份。'};};
map.actions.desktopProjectList=async()=>{
  if(skipStartup||!runtime.desktop?.available)throw Error('请先连接 Codex 客户端');
  return {ids:(await localProjects(runtime.desktop)).map(p=>p.projectId)};
};
map.actions.desktopProjectCreated=async({ids})=>{
  if(skipStartup||!runtime.desktop?.available)throw Error('请先连接 Codex 客户端');
  return syncCreatedProject(ids,runtime.desktop,()=>map.actions.sync());
};
map.actions.desktopProjectAdd=async({cwd})=>skipStartup?noConnection():syncProjectFolder(cwd,desktop,()=>map.actions.sync());
await writeFile(join(directory,'service-session.json'),JSON.stringify({port:map.server.address().port,token}),{mode:0o600});
await writeFile(join(directory,'desktop-runtime.json'),JSON.stringify({pid:process.pid,origin:map.origin,mode:'client',directory,startedAt:new Date().toISOString()}));
function reply(message){if(process.send)process.send(message);else if(message.type!=='ready')console.log(JSON.stringify(message));}
reply({type:'ready',url:map.url,origin:map.origin,token:map.token,directory});
process.on('message',async msg=>{if(msg.type==='status'){reply({type:'response',requestId:msg.requestId,result:runtime.status()});return;}if(msg.type==='import-file')try{const file=await readFile(msg.path);if(file.length>96*1048576)throw Error('地图备份超过 96 MB');reply({type:'response',requestId:msg.requestId,result:await map.actions.desktopImport({data:JSON.parse(file)})});}catch(e){reply({type:'response',requestId:msg.requestId,error:e.message});}if(msg.type==='shutdown')shutdown();});
let stopping=false;async function shutdown(){if(stopping)return;stopping=true;runtime.close();await new Promise(r=>map.server.close(r));cache.close();process.exit();}
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);process.on('disconnect',shutdown);
// Reads reconnect automatically; creating/forking/sending is only done on an explicit user action.
if(!skipStartup)runtime.connect().catch(()=>{});
