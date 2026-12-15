import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {createMapServer} from '../vendor/talkmap/server.mjs';
import {summarizeTurn} from '../vendor/talkmap/lib/turns.mjs';
import {applySubmissionPlacement} from '../vendor/talkmap/lib/placement.mjs';
import {mergeLivePages,projectCards} from '../vendor/talkmap/public/map-model.mjs';
import {answerSignature,alreadyRead} from '../vendor/talkmap/public/resources-model.mjs';
import {frameMembers,bindFrameMembership,cardInFrame,completeLayoutCards,translateFrameGroup,arrangeFrameCards,frameAt,fitFrameContents} from '../vendor/talkmap/public/vendor/map-frames.mjs';
import {createTrayController} from '../src/tray.cjs';

const parent={id:randomUUID(),x:0,y:0,width:1200,height:1000,color:'teal',name:'课题'};
const child={id:randomUUID(),x:50,y:100,width:470,height:460,color:'purple',name:'实验'};
const chat=randomUUID(),key=chat+':turn:one',other=chat+':turn:two',free=chat+':turn:outside';
const board=()=>({
  frames:[{...parent},{...child}],nodes:[{id:chat,title:'实验',x:100,y:175}],
  cardViews:{
    [key]:{x:100,y:175,frameId:child.id},
    [other]:{x:700,y:175,frameId:parent.id},
    [free]:{x:1300,y:175,frameId:null}
  }
});
test('阅读过的长回答在追问后切换到短预览不再未读，新回答仍为未读',()=>{
  const text='研究'.repeat(2500);
  const turn=summarizeTurn({id:'one',status:'completed',items:[{id:'response1',type:'agentMessage',text,phase:'final_answer'}]});
  const history={...turn,turnId:turn.id};
  const live=mergeLivePages({t:{turns:[turn]}},{t:{turnId:'one',answerId:'response1',execution:'desktop',status:'idle',text}});
  const saved=answerSignature({...live.t.turns[0],turnId:'one'});
  assert.equal(alreadyRead(history,saved),true);
  assert.equal(alreadyRead(history,'answer:one:137c'),true);
  assert.equal(alreadyRead({...history,answerId:'response2'},saved),false);
  for(const c of [{pending:true},{answer:''},{status:'failed'},{status:'inProgress'}])
    assert.equal(answerSignature({...history,...c}),null);
});
test('框经过外部卡片或缩小后按登记归属移动，包括没加载的历史卡片',()=>{
  const b=board();
  b.cardViews[free].x=101;
  b.cardViews[key].x=1470;
  const cards=completeLayoutCards(b,[]);
  const item=cards.find(c=>c.id===key),outside=cards.find(c=>c.id===free);
  assert.equal(cardInFrame(outside,parent),false);
  assert.equal(cardInFrame(item,child),true);
  assert.equal(cardInFrame(item,parent),true);
  assert.deepEqual(translateFrameGroup(child,b.frames,cards,20,20).cards.map(c=>c.id),[key]);
  assert.deepEqual(new Set(translateFrameGroup(parent,b.frames,cards,20,20).cards.map(c=>c.id)),new Set([key,other]));
  const fitted=fitFrameContents(b.frames,cards,b.frames);
  assert.equal(frameAt(item,fitted),child.id);
  const plan=arrangeFrameCards(b.frames,cards);
  const sorted={...b,frames:b.frames.map(f=>plan.frames.find(v=>v.id===f.id)||f)};
  for(const c of cards)assert.equal(frameAt(plan.cards.find(v=>v.id===c.id)||c,sorted.frames),b.cardViews[c.id].frameId);
});
test('新框只收取所属层的卡片，用户主动跨框、取消框、撤销都保留原归属',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'map-frame-members-'));
  const map=await createMapServer({rpc:new EventEmitter(),directory,workspace:directory,nativeProjects:[]});
  t.after(()=>new Promise(r=>map.server.close(r)));
  const projectId=map.store.project().id;
  const get=()=>map.store.board(projectId),members=id=>frameMembers(get()).get(id);
  const call=(action,p={})=>map.actions[action]({projectId,...p});
  await map.store.updateBoard(projectId,b=>{b.nodes=board().nodes;});
  await call('frameUpsert',{...parent,geometry:[{id:key,x:100,y:175},{id:other,x:700,y:175},{id:free,x:1300,y:175}]});
  await call('frameUpsert',{...child,parentFrameId:parent.id});
  assert.deepEqual(members(child.id),[key]);assert.deepEqual(members(parent.id),[other]);assert.deepEqual(members(null),[free]);
  await call('layoutEdit',{frames:[{...parent,width:1800}]});
  assert.deepEqual(members(null),[free]);
  await call('layoutEdit',{positions:[{id:chat,turnId:'one',x:1950,y:300,reassign:true}]});
  assert.ok(members(null).includes(key));
  await call('layoutUndo');assert.deepEqual(members(child.id),[key]);assert.equal(get().cardViews[key].x,100);
  await call('frameDelete',{id:child.id});assert.ok(members(parent.id).includes(key));
  await call('layoutUndo');assert.deepEqual(members(child.id),[key]);
  await call('registerCards',{cards:[{id:key,x:5000,y:9000}]});
  assert.equal(get().cardViews[key].x,100);
});
test('待回复卡片移出框后，真实轮次继承最新归属和坐标',()=>{
  const b=board(),id=randomUUID();
  b.submissions={[id]:{threadId:chat,frameId:child.id,placement:{x:100,y:140}}};
  b.cardViews[chat+':turn:pending:'+id]={x:1760,y:450,frameId:null};
  applySubmissionPlacement(b,id,'final');
  const view=b.cardViews[chat+':turn:final'];
  assert.deepEqual(view,{x:1760,y:450,frameId:null});
  assert.equal(bindFrameMembership(b,[{...view,id:chat+':turn:final'}])[0].framePath.length,0);
});
test('重试成功后失败的空轮次不占用同一位置，接续原先的主路',()=>{
  const turns=['start','failure','retry'].map(id=>({id,status:id==='failure'?'failed':'completed',hasUser:true,question:id}));
  const graph=projectCards(board().nodes,{[chat]:{turns}},{[chat+':turn:failure']:{retried:true}});
  assert.deepEqual(graph.cards.map(c=>c.turnId),['start','retry']);
  assert.equal(graph.edges[0].from,graph.cards[0].id);
});
test('托盘图标未读状态在关闭到后台后保留，读完恢复',()=>{
  let hint,image;
  class Tray extends EventEmitter{
    setToolTip(s){hint=s;}setContextMenu(){}isDestroyed(){return false;}setImage(i){image=i;}
  }
  const nativeImage={createFromPath:()=>({resize:()=>({toBitmap:()=>Buffer.alloc(4096)})}),createFromBitmap:bytes=>bytes};
  const win={isDestroyed:()=>false,hide(){},setOverlayIcon(){}};
  const controller=createTrayController({Tray,nativeImage,Menu:{buildFromTemplate:()=>[]},getWindow:()=>win,icon:'original'});
  controller.setUnread(2);controller.hide();assert.match(hint,/2 张未读卡片.*后台运行/);
  assert.ok(Buffer.isBuffer(image));controller.setUnread(0);assert.equal(image,'original');assert.doesNotMatch(hint,/未读/);
});
