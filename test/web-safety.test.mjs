import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {showWebsitePreview,websiteAddress} from '../vendor/talkmap/public/website-preview.mjs';
import {createDiagnostics,isRemoteFrameRequest} from '../src/diagnostics.cjs';
import {createMapServer} from '../vendor/talkmap/server.mjs';

test('网站详情不创建远程 iframe、图片或脚本，只有显式外部链接；非法协议保持不可点击',()=>{
  const created=[],doc={createElement(tag){created.push(tag);return {tag,children:[],append(...nodes){this.children.push(...nodes);}};}},root={ownerDocument:doc,classList:{add(){}},replaceChildren(...children){this.children=children;}};
  showWebsitePreview(root,{title:'<img onerror=alert(1)>',url:'https://example.invalid/page'});
  assert.deepEqual(created,['section','small','h3','p','a','p']);assert.equal(root.children[0].children[1].textContent,'<img onerror=alert(1)>');
  const link=root.children[0].children.find(n=>n.tag==='a');assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener noreferrer');assert.equal(link.href,'https://example.invalid/page');
  for(const value of ['javascript:alert(1)','file:///C:/secret','https://user:password@example.invalid/','not a url']){assert.equal(websiteAddress(value),null);showWebsitePreview(root,{url:value});assert.equal(root.children[0].children.some(n=>n.tag==='a'),false);}
});

test('进程层拒绝跨源网页框架，保留同源本地图表与普通图片',()=>{
  const origin='http://127.0.0.1:12345';
  for(const resourceType of ['subFrame','mainFrame']){
    for(const url of ['https://example.invalid/','http://127.0.0.1:12346/','https://user:pass@example.invalid/'])assert.equal(isRemoteFrameRequest({resourceType,url},origin),true);
    assert.equal(isRemoteFrameRequest({resourceType,url:origin+'/visual/'+ 'a'.repeat(48)},origin),false);
  }
  assert.equal(isRemoteFrameRequest({resourceType:'image',url:'https://example.invalid/photo.png'},origin),false);
});

test('本地 HTTP 真实响应阻止远程框架，网页预览模块可用',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'talkmap-web-policy-'));
  const map=await createMapServer({rpc:new EventEmitter(),directory,workspace:directory,nativeProjects:[]});t.after(()=>new Promise(r=>map.server.close(r)));
  const response=await fetch(map.origin);assert.equal(response.status,200);assert.match(response.headers.get('content-security-policy'),/frame-src 'self' tm-preview:;/);assert.doesNotMatch(response.headers.get('content-security-policy'),/frame-src[^;]*https:/);
  assert.match(await response.text(),/<meta name="talkmap-build" content="[a-f0-9-]+">/);
  const module=await fetch(map.origin+'/website-preview.mjs');assert.equal(module.status,200);assert.match(await module.text(),/export function showWebsitePreview/);
});

test('诊断日志仅本地保存并轮换到一个旧文件，无法写入不影响客户端',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-health-')),record=createDiagnostics(dir,{limit:80});
  for(let i=0;i<10;i++)record('window-responsive',{pid:42});
  const current=await readFile(join(dir,'desktop-health.jsonl'),'utf8'),previous=await readFile(join(dir,'desktop-health.jsonl.previous'),'utf8');
  assert.ok(current.length<200&&previous.length<200);assert.equal(JSON.parse(current.trim().split('\n')[0]).event,'window-responsive');assert.doesNotThrow(()=>record('unsupported',{big:1n}));
});
