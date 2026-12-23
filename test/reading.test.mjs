import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {applyReadingChange,readingIndex,visibleNotes} from '../vendor/talkmap/public/vendor/reading-model.mjs';
import {createMapServer} from '../vendor/talkmap/server.mjs';

const bookmark={id:randomUUID(),label:'示例',quote:'示例',block:3,offset:12,ratio:.2};
const note={id:randomUUID(),kind:'highlight',note:'实验记录',scope:'answer',quote:'示例',prefix:'',suffix:'',start:10};

test('书签按项目存入地图，重启可读，删除书签保留笔记，非法位置被拒绝',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'talkmap-reading-'));
  const start=()=>createMapServer({rpc:new EventEmitter(),directory,workspace:directory,nativeProjects:[]});
  const stop=m=>new Promise(resolve=>m.server.close(resolve));
  let map=await start();
  t.after(()=>stop(map));
  const id=map.store.project().id;
  await map.store.updateBoard(id,b=>{b.nodes.push({id:'chat',title:'实验'});});
  const write=params=>map.actions.cardView({projectId:id,id:'chat',turnId:'first',...params});
  assert.equal((await write({bookmark})).reading,true);
  await assert.rejects(write({bookmark:{...bookmark,offset:-1}}),/书签位置/);
  await write({annotations:[note]});
  await stop(map);map=await start();
  const records=()=>readingIndex(map.store.board(id),[]);
  assert.equal(records()[0].favorite,true);
  assert.deepEqual(records()[0].links.map(a=>a.type),['bookmark','note']);
  await write({bookmark:{id:bookmark.id,remove:true}});
  assert.deepEqual(records()[0].links.map(a=>a.label),['实验记录']);
  await write({favorite:false});
  assert.equal(records()[0].favorite,false);
  await write({annotations:[note]});
  assert.equal(records()[0].favorite,false);
  await write({annotations:[{...note,note:'新笔记'}]});
  assert.equal(records()[0].favorite,true);
  await assert.rejects(write({projectId:'missing',bookmark}));
});

test('目录索引保留未写笔记的标记和书签原文，笔记正文独立于摘录',()=>{
  const board={nodes:[{id:'chat'}]},key='chat:turn:1';
  const mark={...note,kind:'underline',note:''};
  applyReadingChange(board,key,{annotations:[mark]});
  const [plain]=readingIndex(board,[]);
  assert.equal(plain.favorite,false);
  assert.deepEqual(plain.links,[]);
  assert.equal(plain.excerpts[0].quote,mark.quote);
  applyReadingChange(board,key,{annotations:[note]},{...bookmark,excerpt:'示例的完整原文'});
  applyReadingChange(board,key,{},{id:bookmark.id,rename:true,label:'新名字'});
  const [updated]=readingIndex(board,[]);
  assert.equal(updated.links[0].excerpt,'示例的完整原文');
  assert.equal(updated.links[0].label,'新名字');
  assert.equal(updated.links[1].label,note.note);
  assert.equal(updated.excerpts[0].quote,note.quote);
  assert.equal(updated.excerpts[0].hasNote,true);
});

test('按页标注与书签都归到原资料卡片',()=>{
  const b={documents:[{id:'doc',title:'课件'}]};
  applyReadingChange(b,'doc:turn:page:7',{annotations:[note]});
  assert.equal(b.cardViews.doc.favorite,true);
  applyReadingChange(b,'doc:turn:page:2',{},bookmark);
  const list=readingIndex(b,[]);
  assert.equal(list.length,1);
  assert.deepEqual(list[0].links.map(a=>a.page),[7,2]);
});

test('合并后从收藏打开所属卡片，拆分后笔记仍保留在来源问答',()=>{
  const b={nodes:[{id:'a'},{id:'b'}],cardViews:{'a:turn:1':{fusionMembers:[{id:'a',turnId:'1'},{id:'b',turnId:'2'}]}}};
  applyReadingChange(b,'b:turn:2',{annotations:[note]});
  let [entry]=readingIndex(b,[]);
  assert.ok(entry.favorite);assert.equal(entry.id,'a:turn:1');assert.equal(entry.links[0].source,'b:turn:2');
  delete b.cardViews['a:turn:1'].fusionMembers;
  assert.equal(readingIndex(b,[]).find(e=>e.links.length).id,'b:turn:2');
});

test('同屏多条边注以原文顺序避让，略过视口外的标记',()=>{
  const rows=visibleNotes([-50,20,24,400,410,640].map(y=>({y,height:64})),150,520);
  assert.deepEqual(rows.map(r=>r.y),[20,24,400,410]);
  assert.equal(rows[0].start,150);assert.ok(rows.at(-1).end<=520);
  for(let i=1;i<rows.length;i++)assert.ok(rows[i].start>=rows[i-1].end+9);
});

import {cardFrameStyle,frameTint,reservedFor,FRAME_COLORS,validateFrame,frameHex,customFrameKey} from '../vendor/talkmap/public/vendor/map-frames.mjs';
import {DEFAULTS,resolvePreferences} from '../vendor/talkmap/public/map-model.mjs';
test('三层框顺序与 DOM 排列无关，聚焦子框仍保留父框底色',()=>{
  const outer={id:'a',color:'green',x:0,y:0,width:1600,height:1600};
  const middle={id:'b',color:'blue',x:50,y:50,width:1200,height:1200};
  const child={id:'c',name:'最内层',color:'plum',x:100,y:100,width:900,height:900};
  const frames=[middle,child,outer],card={x:200,y:200,width:400,height:350};
  const normal=cardFrameStyle(card,frames);
  assert.equal(normal.color,FRAME_COLORS.plum);assert.equal(normal.frameName,'最内层');
  assert.equal(cardFrameStyle({...card,x:1900},frames).frameName,'');
  assert.equal(frameTint(child,frames,child).replace('transparent','var(--canvas)'),normal.surface);
  assert.equal(normal.surface.match(/color-mix/g).length,3);
  assert.equal(frameTint(middle,frames,outer).match(/color-mix/g).length,1);
  outer.hidden=true;
  assert.equal(cardFrameStyle(card,frames).surface.match(/color-mix/g).length,2);
});
test('句子浅金、支路蓝作为默认色，框色板避开与支路相近的晴蓝',()=>{
  assert.equal(DEFAULTS.topGlow,'#ffe88a');
  assert.equal(DEFAULTS.freeGlow,'#4386ed');
  assert.equal(Object.keys(FRAME_COLORS).length,18);
  assert.equal(Object.keys(FRAME_COLORS).filter(k=>reservedFor(k,DEFAULTS)).length,1);
  assert.equal(reservedFor('blue',DEFAULTS),'无框高光');
  const prefs={topGlow:FRAME_COLORS.blue.toUpperCase(),freeGlow:FRAME_COLORS.coral};
  assert.equal(reservedFor('blue',prefs),'顶层高光');
  assert.equal(reservedFor('coral',prefs),'无框高光');
  assert.equal(reservedFor('green',prefs),'');
});
test('目录默认使用圆角树线，保留两种备选样式，未知值回退默认',()=>{
  assert.equal(resolvePreferences().outlineStyle,'tree');
  for(const outlineStyle of ['tree','focus','sections']){
    assert.equal(resolvePreferences({outlineStyle}).outlineStyle,outlineStyle);
  }
  assert.equal(resolvePreferences({outlineStyle:'unknown'}).outlineStyle,'tree');
});
test('仅迁移早期版本的默认值，逐项保留自选颜色和其他设置',()=>{
  assert.deepEqual(resolvePreferences(),DEFAULTS);
  assert.deepEqual(resolvePreferences({freeGlow:'#d02670',topGlow:'#e5af22'}),DEFAULTS);
  assert.deepEqual(resolvePreferences({topGlow:'#5846b6',freeGlow:'#d02670',theme:'dark'}),{...DEFAULTS,topGlow:'#5846b6',theme:'dark'});
  const saved=resolvePreferences({freeGlow:'#124578',topGlow:'#e5af22'});
  assert.equal(saved.freeGlow,'#124578');
  assert.equal(saved.topGlow,DEFAULTS.topGlow);
  saved.topGlow='#e5af22';
  assert.deepEqual(resolvePreferences(saved),saved);
});
test('书签改名不改位置、顺序、收藏与创建时间，拒绝空名和无效目标',()=>{
  const b={nodes:[{id:'t'}]},key='t:turn:1';
  applyReadingChange(b,key,{},bookmark,400);
  applyReadingChange(b,key,{}, {...bookmark,id:randomUUID(),offset:101},500);
  applyReadingChange(b,key,{favorite:false});
  const before=structuredClone(b);
  const rename=label=>applyReadingChange(b,key,{}, {id:bookmark.id,rename:true,label});
  assert.throws(()=>rename('  '),/名称/);
  assert.throws(()=>rename('x'.repeat(121)),/名称/);
  assert.throws(()=>applyReadingChange(b,key,{}, {id:randomUUID(),rename:true,label:'新名字'}),/不存在/);
  rename('  关键结论 ');
  before.cardViews[key].bookmarks[0].label='关键结论';
  assert.deepEqual(b,before);
  assert.equal(readingIndex(b,[])[0].links[0].label,'关键结论');
});
test('自定义框色随地图保存，色号兼容简写，导入的异常色值不会写入样式',async t=>{
  assert.equal(customFrameKey(' #Ab7 '),'#aabb77');
  assert.equal(customFrameKey('4589FF'),'blue');
  assert.equal(customFrameKey('Abc456'),'#abc456');
  assert.equal(reservedFor('#4589FF',DEFAULTS),'无框高光');
  assert.equal(reservedFor('#FFE88A',DEFAULTS),'顶层高光');
  assert.equal(reservedFor('#4386ED',DEFAULTS),'无框高光');
  const frame={id:randomUUID(),name:'手工配色',x:12,y:12,width:800,height:800,color:'#8C6682'};
  for(const color of ['#abc','__proto__','#000000;display:none','abc123','var(--ink)',null,' #777777',[]]){
    assert.equal(frameHex(color),null);
    assert.throws(()=>validateFrame({...frame,color}),/颜色/);
  }
  const directory=await mkdtemp(join(tmpdir(),'talkmap-colour-'));
  const start=()=>createMapServer({rpc:new EventEmitter(),directory,workspace:directory,nativeProjects:[]});
  const stop=m=>new Promise(resolve=>m.server.close(resolve));
  let map=await start();
  t.after(()=>stop(map));
  const projectId=map.store.project().id;
  await map.actions.frameUpsert({...frame,projectId});
  await stop(map);map=await start();
  const [f]=map.store.board(projectId).frames;
  assert.equal(f.color,'#8c6682');
  assert.ok(frameTint(f,[f]).includes('#8c6682'));
  assert.equal(cardFrameStyle({x:28,y:24},[f]).color,'#8c6682');
});

test('图表书签与笔记保留原文，主路草稿只带入本卡的笔记',async()=>{
  const {notePrompt}=await import('../vendor/talkmap/public/vendor/reading-model.mjs');
  const id='chat:turn:3',board={nodes:[{id:'chat'}]};
  const b={...bookmark,media:{tag:'img',index:1},excerpt:'图片 2'};
  applyReadingChange(board,id,{annotations:[{...note,caption:'自定目录'}]},b);
  applyReadingChange(board,id,{}, {id:b.id,edit:true,label:'新标题',note:'留意接线'});
  assert.equal(readingIndex(board,[])[0].links[0].media.index,1);
  assert.equal(notePrompt({id},board.cardViews).text,'原文「示例」\n我的笔记：实验记录\n\n原文「图片 2」\n我的笔记：留意接线\n\n');
  assert.equal(notePrompt({id:'other'},board.cardViews).text,'');
  assert.throws(()=>applyReadingChange(board,id,{}, {...b,media:{tag:'script',index:1}}));
});
test('普通拖入归最小子框，普通拖出保持原归属，不能横跨到兄弟框',async()=>{
  const {entryPath}=await import('../vendor/talkmap/public/vendor/map-frames.mjs');
  const frames=[{x:0,y:0,width:1000,height:900,id:'root'},{x:30,y:30,width:450,height:500,id:'a'},{x:510,y:30,width:450,height:500,id:'b'}];
  const c={x:40,y:60,width:300,height:270,framePath:[]};
  assert.deepEqual(entryPath(c,frames),['root','a']);
  c.framePath=['root'];assert.deepEqual(entryPath(c,frames),['root','a']);
  c.framePath=['root','a'];c.x=600;assert.deepEqual(entryPath(c,frames),['root','a']);
  c.x=-600;assert.deepEqual(entryPath(c,frames),['root','a']);
});
test('搜索能找到小卡片摘要之后的回答',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'talkmap-find-'));
  const rpc=new EventEmitter();
  rpc.call=async()=>({data:[{id:'q',items:[{type:'userMessage',content:[{type:'text',text:'问'}]},{type:'agentMessage',text:'x'.repeat(3200)+'终点'}]}]});
  const map=await createMapServer({rpc,directory,workspace:directory,nativeProjects:[]});
  t.after(()=>new Promise(resolve=>map.server.close(resolve)));
  const projectId=map.store.project().id;
  await map.store.updateBoard(projectId,b=>b.nodes.push({id:'chat'}));
  const result=await map.actions.searchTurns({projectId,id:'chat',query:'终点'});
  assert.equal(result.hits[0].id,'q');
});
