import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { welcomeBuildId } from '../vendor/talkmap/server.mjs';
import { openingMode } from '../vendor/talkmap/public/vendor/welcome.mjs';

test('初次启动和每次换包均展示完整欢迎页，日常动画可关闭',async t=>{
  const project=await mkdtemp(join(tmpdir(),'talkmap-welcome-'));
  t.after(()=>rm(project,{recursive:true,force:true}));
  const base=join(project,'vendor','talkmap');
  const manifest=join(project,'package.json');
  const version='0.3.2-beta.1';
  const build=async id=>{
    await writeFile(manifest,JSON.stringify({version,talkMapBuild:id}));
    return version+'@'+await welcomeBuildId(base);
  };
  const first=await build('00000000-0000-4000-8000-000000000001');
  const next=await build('00000000-0000-4000-8000-000000000002');
  assert.equal(openingMode(null,first,true,false),'full');
  assert.equal(openingMode(version,first,true,false),'full');
  assert.equal(openingMode(first,next,false,false),'full');
  assert.equal(openingMode(first,next,false,true),'full');
  assert.equal(openingMode(next,next,true,false),'brief');
  assert.equal(openingMode(next,next,false,false),'skip');
  assert.equal(openingMode(next,next,true,true),'skip');

  for(const folder of ['src','vendor/talkmap/lib','vendor/talkmap/public/vendor']){
    await mkdir(join(project,folder),{recursive:true});
  }
  const entry=join(base,'public','app.js');
  await writeFile(entry,'// first');
  const local=await build();
  await writeFile(join(project,'board.json'),'{}');
  assert.equal(await build(),local);
  await writeFile(entry,'// updated');
  assert.equal(openingMode(local,await build(),false,false),'full');
});
