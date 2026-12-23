import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { fork } from 'node:child_process';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { dataDirectory } from '../src/data-paths.cjs';
import { projectCards } from '../vendor/talkmap/public/map-model.mjs';
import { summarizeTurn } from '../vendor/talkmap/lib/turns.mjs';
import { nativeTurn } from '../src/cache.mjs';
import { cardFrameStyle } from '../vendor/talkmap/public/vendor/map-frames.mjs';

const root=resolve(import.meta.dirname,'..');

test('开发版、分享版和指定路径各自独立，不依赖固定盘符',()=>{
  const executable=join(tmpdir(),'portable','TalkMapBeta.exe');
  assert.equal(dataDirectory({root,override:''}),join(root,'.local','TalkMapData'));
  assert.equal(dataDirectory({root,executable,override:''}),join(tmpdir(),'portable','TalkMapData'));
  assert.equal(dataDirectory({root,executable,override:tmpdir()}),resolve(tmpdir()));
  assert.throws(()=>dataDirectory({root,override:'relative'}));
});

test('离线示例包含三张卡、主路和支路，实验卡归入最内层框',async()=>{
  const demo=JSON.parse(await readFile(join(root,'examples/first-map.json'),'utf8'));
  const {nodes,cardViews,frames}=demo.project.board;
  const pages=Object.fromEntries(Object.entries(demo.histories).map(([id,turns])=>
    [id,{turns:turns.map(t=>summarizeTurn(nativeTurn(t)))}]));
  const {cards,edges}=projectCards(nodes,pages,cardViews);
  assert.equal(cards.length,3);
  const experiment=cardViews['demo-test:turn:test'];
  assert.equal(experiment.favorite,true);
  const [mark]=experiment.annotations;
  assert.ok(mark.note && demo.histories['demo-test'][0].items[1].text.includes(mark.quote));
  assert.deepEqual(edges.map(e=>e.kind).sort(),['fork','next']);
  assert.equal(cardFrameStyle(cards.find(c=>c.turnId==='test'),frames).frameName,'动手验证');
});

test('离线启动不复用真实 Codex 连接，可以导入示例并读取原文',{timeout:20000},async t=>{
  const directory=await mkdtemp(join(tmpdir(),'talkmap-share-'));
  const child=fork(join(root,'src','worker.mjs'),['--offline'],{
    env:{...process.env,TALKMAP_DESKTOP_DATA:directory},execArgv:[],windowsHide:true
  });
  t.after(()=>{if(child.exitCode===null)child.kill();});
  const [ready]=await once(child,'message');
  assert.equal(ready.type,'ready');
  const api=async (name,args={})=>{
    const res=await fetch(ready.origin+'/api/'+name,{method:'POST',headers:{
      Origin:ready.origin,Authorization:'Bearer '+ready.token,'Content-Type':'application/json'
    },body:JSON.stringify(args)});
    const body=await res.json();
    assert.ok(res.ok,body.error);
    return body;
  };
  const intro=await api('desktopStatus',{waitForStartup:true});
  assert.equal(intro.offline,true);
  await api('desktopIntroSeen');
  assert.equal((await api('desktopStatus')).introSeen,false);
  const status=await api('desktopConnect');
  assert.equal(status.connected,false);
  assert.match(status.reason,/离线/);
  assert.ok(!(await readdir(directory)).includes('desktop-context.json'));
  const data=JSON.parse(await readFile(join(root,'examples/first-map.json'),'utf8'));
  const result=await api('desktopImport',{data});
  assert.equal(result.complete,2);
  const store=JSON.parse(await readFile(join(directory,'board.json'),'utf8'));
  const project=store.projects.find(p=>p.id===result.projectId);
  assert.equal(project.localSnapshot,true);
  const [parent,branch]=project.board.nodes;
  assert.equal(branch.parentId,parent.id);
  const history=await api('history',{projectId:project.id,id:parent.id,turnId:'why'});
  assert.match(JSON.stringify(history),/从一束光想起/);
  const exited=once(child,'exit');
  child.send({type:'shutdown'});
  assert.equal((await exited)[0],0);
});
