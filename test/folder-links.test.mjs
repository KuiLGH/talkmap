import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {ReferenceRegistry,openDirectory} from '../vendor/talkmap/lib/references.mjs';

test('文件夹链接仍须由当前项目公开问答授权，不读取目录内容；文件继续返回原字节',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-folder-')),folder=join(dir,'资料 & notes'),file=join(dir,'a.txt');await mkdir(folder);await writeFile(file,'原文件内容');
  const refs=new ReferenceRegistry();refs.prepare('project-a',[{items:[{text:`[资料文件夹](<${folder}>) [文件](<${file}>)`}]}]);
  const d=await refs.read('project-a',folder);assert.equal(d.kind,'directory');assert.equal(d.path,await realpath(folder));assert.equal(d.bytes,undefined);
  assert.equal((await refs.read('project-a',file)).bytes.toString(),'原文件内容');
  await assert.rejects(refs.read('project-b',folder),/尚未在当前项目/);await assert.rejects(refs.read('project-a',dir),/尚未在当前项目/);
});

test('打开文件夹仅启动资源管理器并传入单个完整路径，拒绝普通文件，启动错误能反馈',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-folder-launch-')),folder=join(dir,'资料 & notes'),file=join(dir,'a.txt');await mkdir(folder);await writeFile(file,'x');let call;
  await openDirectory(folder,{platform:'win32',launch(exe,args,options){call={exe,args,options};const child=new EventEmitter();child.unref=()=>{};queueMicrotask(()=>child.emit('spawn'));return child;}});
  assert.equal(call.exe,'explorer.exe');assert.deepEqual(call.args,[await realpath(folder)]);assert.equal(call.options.shell,false);assert.equal(call.options.windowsHide,false);
  await assert.rejects(openDirectory(file),/文件夹/);
  await assert.rejects(openDirectory(folder,{launch(){const child=new EventEmitter();queueMicrotask(()=>child.emit('error',Error('无法启动资源管理器')));return child;}}),/无法启动资源管理器/);
});
