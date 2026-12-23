import test from 'node:test';
import assert from 'node:assert/strict';
import {syncProjectFolder} from '../src/project-sync.mjs';

const cwd='D:\\测试 工作区\\地图';
const item={projectId:'native',path:cwd,hostId:'local'};
const local={nativePresent:true,nativeId:'native',id:'local',cwd};
test('wait for Codex and open only the matching local project',async()=>{
  let calls=0;
  const desktop={call:async name=>{
    assert.equal(name,'list_projects');
    return {projects:++calls===1?[{...item,path:'E:\\地图'}]:[item]};
  }};
  const sync=async()=>({projects:[{...local,localSnapshot:true,id:'snapshot'},local]});
  assert.deepEqual(await syncProjectFolder('d:/测试 工作区/地图/',desktop,sync,async()=>{}),{projectId:'local'});
  assert.equal(calls,2);
});
test('ignore remote, parent and child folders without creating a placeholder',async()=>{
  const desktop={call:async()=>({projects:[{...item,projectKind:'remote'},{...item,path:cwd+'\\child'},{...item,path:'D:\\测试 工作区'}]})};
  await assert.rejects(syncProjectFolder(cwd,desktop,()=>assert.fail(),async()=>{}),/尚未在 Codex/);
});
