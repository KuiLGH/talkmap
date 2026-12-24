import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cardOutline} from '../vendor/talkmap/public/vendor/card-outline.mjs';
import {clearNoteChange,applyReadingChange} from '../vendor/talkmap/public/vendor/reading-model.mjs';
import {summarizeTurn} from '../vendor/talkmap/lib/turns.mjs';
import {syncCreatedProject} from '../src/project-sync.mjs';
import {modelBlock} from '../src/client-runtime.mjs';

test('card outline follows reader levels and ignores text and code',()=>{
  assert.equal(cardOutline('正文\n## 第一章\n解释\n### 二级\n#### 三级\n~~~js\n# 代码\n~~~\n## 第二章'),'# 第一章\n## 二级\n# 第二章');
  assert.equal(cardOutline('没有标题的回答'),'');
  assert.equal(cardOutline('**第一个问题**\n解释\n\n**2.1 样例**'),'# 第一个问题\n## 2.1 样例');
  const text='内容'.repeat(2000)+'\n# 末尾标题';
  assert.equal(summarizeTurn({id:'t',items:[{type:'agentMessage',text}]}).outline,'# 末尾标题');
});
test('new native project must be unique, local and synced',async()=>{
  const old={projectId:'old',path:'D:/old'},item={projectId:'new',path:'D:/path'};
  const run=projects=>syncCreatedProject(['old'],{call:async()=>({projects:[old,...projects]})},
    async()=>({projects:[{nativeId:'new',id:'map',nativePresent:true}]}),async()=>{});
  assert.deepEqual(await run([item]),{projectId:'map'});
  assert.deepEqual(await run([{...item,hostId:'remote'}]),{projectId:null});
  await assert.rejects(run([item,{...item,projectId:'third'}]),/多个/);
});
test('model checks do not send a question and do not confuse unknown quota with zero',async()=>{
  const check=(account,rateLimits)=>modelBlock({available:true,native:{call:async name=>{
    assert.ok(['account/read','account/rateLimits/read'].includes(name));
    return name==='account/read'?account:{rateLimits};
  }}});
  assert.match(await check({requiresOpenaiAuth:true,account:null}),/登录/);
  assert.match(await check({},{primary:{usedPercent:100}}),/额度/);
  assert.equal(await check({}), '');
  assert.equal(await check({},{primary:{usedPercent:100,resetsAt:1}}),'');
});
test('clear only note text, preserving bookmark title, marks and other annotations',()=>{
  const id='12345678-1234-1234-1234-123456789012';
  const view={favorite:true,bookmarks:[{id,label:'标题',note:'a',offset:33}],annotations:[
    {id:'1',kind:'highlight',note:'b',start:55},{id:'2',kind:'underline',note:'c'}]};
  const board={cardViews:{key:view}};
  const {bookmark}=clearNoteChange(view,{id,type:'bookmark'});
  applyReadingChange(board,'key',{},bookmark);
  assert.deepEqual(board.cardViews.key.bookmarks,[{id,label:'标题',note:'',offset:33,renamed:false}]);
  for(const {id} of view.annotations){
    const change=clearNoteChange(view,{id,type:'note'});
    assert.deepEqual(change.annotations,view.annotations.map(a=>a.id===id?{...a,note:''}:a));
  }
});
