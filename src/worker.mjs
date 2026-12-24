import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';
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
map.actions.desktopStatus=async({waitForStartup=false,probe=false}={})=>{
  if(waitForStartup && !skipStartup)await runtime.job;
  if(probe&&!skipStartup){
    probing??=modelBlock(runtime).finally(()=>probing=null);
    blocked=await probing;
  }
  return {...runtime.status(),modelBlock:runtime.available?blocked:'',fixture:process.argv.includes('--fixture'),offline,skipStartup,migration:cache.setting('pluginMigration')};
};
map.actions.desktopConnect=async()=>{const s=await runtime.connect();if(s.connected)await map.actions.sync();return s;};
map.actions.reconnectDesktop=map.actions.desktopConnect;
if(offline)map.actions.connectDesktop=noConnection;
map.actions.launchDesktop=async()=>offline?noConnection():map.actions.connectDesktop({launch:true});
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
