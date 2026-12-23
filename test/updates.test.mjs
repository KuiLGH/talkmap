import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {generateKeyPairSync} from 'node:crypto';
import {releaseInfo,bundle,unpack,parts} from '../src/update-core.cjs';
import {replace,backupData} from '../src/update-helper.cjs';
import {download} from '../src/updates.cjs';

const current={name:'tm',version:'0.3.2-beta.2',talkMapRuntime:'abc'};
const next={...current,version:'0.3.2-beta.10'};
const info={tag_name:'v0.3.2-beta.10-win',assets:[{size:90,name:'TalkMap-v0.3.2-beta.10-abc.tmupdate'}]};
test('check numeric beta versions and require compatible runtime',()=>{
  assert.equal(releaseInfo(info,current).size,90);
  assert.equal(releaseInfo(info,next).version,undefined);
  assert.equal(releaseInfo(info,{...current,talkMapRuntime:'other'}).url,null);
  assert.equal(releaseInfo({...info,tag_name:'v0.3.2-win'},next).version,'0.3.2');
  assert.equal(releaseInfo(info,{...current,version:'0.3.2'}).version,undefined);
});
function fixture(t){
  const base=fs.mkdtempSync(join(tmpdir(),'tm-update-test-'));
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  const root=join(base,'app'),stage=join(base,'stage');
  fs.mkdirSync(stage);
  function write(path,value){
    fs.mkdirSync(join(root,path,'..'),{recursive:true});
    fs.writeFileSync(join(root,path),value);
  }
  for(const part of parts.slice(0,-1))write(part+'/file','new');
  for(const path of ['src/main.cjs','src/worker.mjs','src/update-public.pub','vendor/talkmap/public/index.html','runtime/node.exe'])write(path,'mock');
  write('package.json',JSON.stringify(next));
  const keys=generateKeyPairSync('ed25519'),bytes=bundle(root,keys.privateKey);
  const files=unpack(bytes,current,next.version,keys.publicKey);
  write('package.json',JSON.stringify(current));
  write('vendor/file','old');
  return {root,stage,bytes,files,key:keys.publicKey};
}
test('reject wrong key, tampering, replay, wrong ABI and oversized downloads',async t=>{
  const {bytes,key}=fixture(t);
  assert.throws(()=>unpack(bytes,current,next.version,generateKeyPairSync('ed25519').publicKey));
  assert.throws(()=>unpack(bytes,next,next.version,key));
  assert.throws(()=>unpack(bytes,{...current,talkMapRuntime:'x'},next.version,key));
  bytes[70]^=1;
  assert.throws(()=>unpack(bytes,current,next.version,key),/签名/);
  await assert.rejects(download(async()=>new Response('abcd'),'test',3,500),/大小/);
});
for(const fail of [false,true])test(fail?'failed start rolls back all app files':'apply updated files without replacing runtime',async t=>{
  const {root,stage,files}=fixture(t);
  assert.equal(files['runtime/node.exe'],undefined);
  const task=replace(root,stage,files,async()=>{
    assert.equal(fs.readFileSync(join(root,'vendor/file'),'utf8'),'new');
    if(fail)throw Error('simulate');
  });
  if(fail)await assert.rejects(task,/simulate/);
  else await task;
  assert.equal(fs.readFileSync(join(root,'vendor/file'),'utf8'),fail?'old':'new');
  assert.deepEqual(JSON.parse(fs.readFileSync(join(root,'package.json'))),fail?current:next);
  assert.equal(fs.readFileSync(join(root,'runtime/node.exe'),'utf8'),'mock');
});
test('snapshot board, annotations DB and attachment files before replacement',t=>{
  const {stage}=fixture(t);
  fs.mkdirSync(join(stage,'uploads'));
  const names=['board.json','talkmap.sqlite','uploads/a.pdf'];
  for(const name of names)fs.writeFileSync(join(stage,name),name);
  const backup=backupData(stage,'test');
  for(const name of names)assert.equal(fs.readFileSync(join(backup,name),'utf8'),name);
});
