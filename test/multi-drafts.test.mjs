import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCards} from '../vendor/talkmap/public/map-model.mjs';
import {projectResourceEdges} from '../vendor/talkmap/public/resources-model.mjs';
import {draftId,readDrafts,nextDraftPosition,draftDropTarget,combineDrafts,recoverAnswers} from '../vendor/talkmap/public/vendor/draft-workspace.mjs';

const editor=(id,x=10)=>({kind:'continue',threadId:id,turnId:'one',sourceId:id+':turn:one',
  requestId:'ask-'+id,text:'问题'+id,x,y:50,width:560,height:440,frameId:'frame-'+id});
const projected=d=>({...d,draft:true,id:draftId(d)});

test('旧合路直接连接到合路首轮，保留其他手动线，翻页时不误连后续追问',()=>{
  const nodes=[{id:'a',x:0,y:0},{id:'b',x:0,y:400},{id:'m',x:460,y:0,parentId:'b',
    mergeSources:[{id:'a',turnId:'1'},{id:'b',turnId:'1'}],mergeTurnId:'1'}];
  const legacy={id:'legacy',kind:'link',from:'a',fromTurnId:'1',to:'b',toTurnId:'1'};
  const board={nodes,edges:[legacy,{...legacy,id:'manual',fromTurnId:'2'}]};
  const pages=Object.fromEntries(nodes.map(n=>[n.id,{turns:['1','2'].map(id=>({id,question:'问',hasUser:true,status:'completed'}))}]));
  const graph=projectCards(nodes,pages);
  projectResourceEdges(board,graph.cards,graph.edges);
  assert.deepEqual(graph.edges.filter(e=>e.merge).map(e=>[e.from,e.to]),[
    ['a:turn:1','m:turn:1'],['b:turn:1','m:turn:1']
  ]);
  assert.deepEqual(graph.edges.filter(e=>e.kind==='link').map(e=>e.id),['manual']);
  assert.equal(board.edges.length,2);
  pages.m={turns:pages.m.turns.slice(1),nextCursor:'earlier'};
  assert.ok(!projectCards(nodes,pages).edges.some(e=>e.merge));
});

test('旧版单草稿和暂存引用一起恢复，独立保存位置和内容',()=>{
  const a=editor('a'),b=editor('b');
  const drafts=readDrafts({...a,suspended:b});
  assert.equal(drafts.size,2);
  const first=drafts.get(draftId(a)),second=drafts.get(draftId(b));
  first.text='已编辑';
  assert.equal(second.text,b.text);
  assert.ok(second.y>=first.y+first.height);
  assert.ok(nextDraftPosition(a,drafts.values()).y>=second.y+second.height);
  assert.deepEqual(readDrafts(JSON.parse(JSON.stringify([...drafts.values()]))),drafts);
  assert.equal(readDrafts(null).size,0);
});

test('合路只接收不同对话的未发送草稿，保留目标位置、两段问题和去重附件',()=>{
  const a=editor('a'),b={...editor('b',180),kind:'branch'};
  a.attachments=[{id:'f1'}];b.attachments=[{id:'f1'},{id:'f2'}];
  const drop=d=>draftDropTarget(projected(a),[projected(d)],()=>false);
  assert.equal(drop(b).id,draftId(b));
  for(const d of [editor('a'),editor('b',410),{...b,retryOf:'t'},{...b,fileOrigin:{}},{...b,failure:'失败'},{...b,kind:'new'}])assert.equal(drop(d),null);
  assert.equal(draftDropTarget(projected(a),[projected(b)],d=>d.threadId==='b'),null);
  const merged=combineDrafts(a,b,id=>id);
  assert.deepEqual(merged.mergeSources,[{id:'a',turnId:'one'},{id:'b',turnId:'one'}]);
  assert.deepEqual(merged.sourceIds,[a.sourceId,b.sourceId]);
  assert.equal(merged.fusionOrigin,undefined);
  assert.equal(merged.text,'问题a\n\n问题b');
  assert.deepEqual(merged.attachments,[{id:'f1'},{id:'f2'}]);
  assert.equal(merged.x,b.x);
  assert.equal(merged.frameId,b.frameId);
  assert.throws(()=>combineDrafts({...a,text:'a'.repeat(4000)},b,String),/4000/);
  assert.throws(()=>combineDrafts({...a,attachments:Array.from({length:8},(_,id)=>({id}))},b,String),/8 个/);
  assert.equal(a.text,'问题a');
});

function scenario(){
  const drafts=readDrafts(editor('existing')),cards=[],waiting={},live={},handled=new Set();
  const board={submissions:{},cardViews:{},nodes:[]};
  for(const id of ['a','b']){
    const turnId='two',key='ask-'+id,cardId=id+':turn:'+turnId;
    board.nodes.push({id});
    board.submissions[key]={phase:'sent',threadId:id,turnId,previousTurnId:'one'};
    board.cardViews[cardId]={x:id==='a'?200:850,y:900,frameId:'blue'};
    cards.push({id:cardId,threadId:id,turnId,latest:true,status:'failed',question:id,x:0,y:0});
    waiting[key]={...editor(id),acceptedThread:id,attachments:[{id:'file-'+id}]};
  }
  return {drafts,waiting,handled,board,cards,live,locked:()=>false};
}

test('多轮同时失败分别原位恢复，可独立关闭，重复轮询不覆盖输入',()=>{
  const state=scenario(),{restored,finished}=recoverAnswers(state);
  assert.equal(state.drafts.size,3);
  assert.deepEqual(restored.map(d=>[d.x,d.y,d.frameId,d.text,d.attachments[0].id]),[
    [200,900,'blue','问题a','file-a'],[850,900,'blue','问题b','file-b']]);
  assert.deepEqual(finished,['ask-a','ask-b']);
  restored[0].text='编辑后';state.waiting={};
  state.handled.add(restored[1].recoveryKey);state.drafts.delete(draftId(restored[1]));
  assert.equal(recoverAnswers(state).restored.length,0);
  assert.equal(state.drafts.get(draftId(restored[0])).text,'编辑后');
  assert.equal(state.drafts.size,2);
});

test('等待绑定和无本地快照时也识别失败，不能误恢复同一线程的其他轮次',()=>{
  const state=scenario();
  delete state.board.submissions['ask-a'].turnId;
  state.board.submissions['ask-a'].text='a';
  delete state.board.submissions['ask-b'];
  const result=recoverAnswers(state);
  assert.deepEqual(result.restored.map(d=>d.text),['问题a','b']);
  assert.equal(state.board.submissions['ask-a'].turnId,undefined);
  const active=scenario();
  active.cards[0].status='inProgress';active.cards[1].status='interrupted';
  active.live.a={status:'failed',turnId:'old'};
  assert.equal(recoverAnswers(active).restored.length,0);
});

test('补充失败只恢复一次，处于发送中的另一张草稿不受影响',()=>{
  const state=scenario();
  Object.assign(state.board.submissions['ask-a'],{supplement:true,previousTurnId:'two'});
  state.locked=id=>id==='ask-b';
  const {restored}=recoverAnswers(state);
  assert.equal(restored.length,1);assert.equal(restored[0].retryOf,undefined);
  assert.equal(recoverAnswers(state).restored.length,0);
});

test('分支发送被拒绝后仍使用原请求标识，不产生第二个分支',()=>{
  const state=scenario();
  state.waiting={};state.cards=[];
  state.board.submissions={fork:{threadId:'b',kind:'branch',phase:'created',error:'额度不足',
    text:'待发送',sourceThreadId:'a',sourceTurnId:'one',placement:{x:50,y:30}}};
  const {restored}=recoverAnswers(state);
  assert.equal(restored[0].requestId,'fork');
  assert.equal(restored[0].sourceId,'a:turn:one');
  assert.equal(restored[0].text,'待发送');
});
