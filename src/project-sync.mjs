import {pathKey} from '../vendor/talkmap/lib/store.mjs';
import {setTimeout as delay} from 'node:timers/promises';

export async function syncProjectFolder(cwd,desktop,sync,wait=delay){
  if(!cwd||typeof cwd!=='string')throw Error('请先选择项目文件夹');
  const key=pathKey(cwd);
  for(const ms of [0,500,1000,1500,2000,3000,4000]){
    if(ms)await wait(ms);
    const {projects}=await desktop.call('list_projects');
    const project=projects?.find(p=>p.path&&!['remote','chatgpt'].includes(p.projectKind)&&(!p.hostId||p.hostId==='local')&&p.projectId&&pathKey(p.path)===key);
    if(!project)continue;
    const result=await sync();
    const match=result.projects.find(p=>p.nativePresent&&!p.localSnapshot&&p.nativeId===project.projectId&&pathKey(p.cwd)===key);
    if(match)return {projectId:match.id};
  }
  throw Error('尚未在 Codex 项目列表中看到该文件夹。请在 Codex 中确认添加或信任此文件夹，然后回到 TalkMap 同步。');
}
