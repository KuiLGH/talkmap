import {layoutConversationTree,cardTime} from './map-tree.mjs';
import {setupFrameNavigation} from './frame-navigation.mjs';
// Existing keys (including "gold", historically lake blue) remain valid in saved maps.
const palette={
  blue:['晴蓝','#4589ff'],gold:['湖蓝','#1192e8'],indigo:['靛蓝','#4d60c8'],purple:['藤紫','#a56eff'],plum:['梅紫','#914da5'],orchid:['兰紫','#c05dac'],
  mint:['薄荷','#28ae87'],teal:['青绿','#009d9a'],pine:['松柏','#24735d'],green:['草绿','#24a148'],olive:['青橄榄','#718933'],cyan:['深青','#167490'],
  coral:['珊瑚','#da6b55'],orange:['陶橙','#df7629'],rose:['玫瑰','#d8527c'],berry:['莓红','#b63652'],clay:['陶棕','#9f6950'],gray:['岩灰','#697077']
};
export const FRAME_COLORS=Object.freeze(Object.fromEntries(Object.entries(palette).map(([key,[,hex]])=>[key,hex])));
// A saved frame carries its own colour. The local palette is just a list of shortcuts.
export function frameHex(key){
  if(typeof key!=='string')return null;
  if(Object.hasOwn(FRAME_COLORS,key))return FRAME_COLORS[key];
  return /^#[0-9a-f]{6}$/i.test(key)?key.toLowerCase():null;
}
export function customFrameKey(value){
  const digits=typeof value==='string'?value.trim().replace(/^#/,'').toLowerCase():'';
  const hex=frameHex('#'+(digits.length===3?[...digits].map(v=>v+v).join(''):digits));
  if(!hex)return null;
  return Object.keys(FRAME_COLORS).find(k=>FRAME_COLORS[k]===hex)||hex;
}
const paintColor=key=>frameHex(key)||FRAME_COLORS.gray;
export function reservedFor(key,preferences){
  const hex=frameHex(key);
  if(!hex)return '';
  // Sky blue and the branch blue look alike at overview scale.
  const matches=color=>hex===color?.toLowerCase()||hex===FRAME_COLORS.blue&&color?.toLowerCase()==='#4386ed';
  return [matches(preferences.topGlow)?'顶层高光':'',
    matches(preferences.freeGlow)?'无框高光':''].filter(Boolean).join('、');
}
const byArea=(a,b)=>b.width*b.height-a.width*a.height;
const mixFrame=(under,ink)=>'color-mix(in srgb,'+ink+' 8%,'+under+')';
// Isolating a child hides its ancestors in the DOM. Keep their translucent layers
// under that child only, so its colour is identical in overview and focus.
export function frameTint(frame,frames,selected){
  const base=frame.id===selected?.id
    ?frames.filter(f=>!f.hidden&&frameContains(f,frame)).sort(byArea).reduce((under,f)=>mixFrame(under,paintColor(f.color)),'transparent')
    :'transparent';
  return mixFrame(base,paintColor(frame.color));
}
export function frameContains(a,b){return a.id!==b.id&&b.x>=a.x&&b.y>=a.y&&b.x+b.width<=a.x+a.width&&b.y+b.height<=a.y+a.height&&(a.width*a.height>b.width*b.height);}
export function frameInView(frame,selected){return !selected||frame.id===selected.id||frameContains(selected,frame);}
function centerInside(c,f){const x=c.x+(c.width||360)/2,y=c.y+(c.height||320)/2;return x>=f.x&&x<=f.x+f.width&&y>=f.y&&y<=f.y+f.height;}
export function entryPath(card,frames){
  const path=card.framePath||[],owner=frames.find(f=>f.id===path.at(-1));
  const target=frames.filter(f=>!f.hidden&&(!owner||frameContains(owner,f))&&centerInside(card,f)).sort(byArea).at(-1);
  return target?frames.filter(f=>!f.hidden&&(f===target||frameContains(f,target))).sort(byArea).map(f=>f.id):path;
}
export function frameAt(card,frames=[]){
  return frames.filter(f=>!f.hidden&&centerInside(card,f)).sort(byArea).at(-1)?.id??null;
}
// One direct owner per card. Build the ancestor chain from the same tree as the frame menu.
export function bindFrameMembership(board,cards){
  const frames=(board.frames||[]).filter(f=>!f.hidden),paths=new Map();
  for(const {id,parentId} of frameHierarchy(frames))paths.set(id,[...(paths.get(parentId)||[]),id]);
  for(const c of cards){
    const v=board.cardViews?.[c.id];
    const id=c.draft?c.frameId:v&&Object.hasOwn(v,'frameId')?v.frameId:frameAt(c,frames);
    c.framePath=paths.get(id)||[];
  }
  return cards;
}
export function cardInFrame(c,f){return c.framePath?c.framePath.includes(f.id):centerInside(c,f);}
export function frameMembers(board,{recursive=false,cards=[]}={}){
  const members=new Map((board.frames||[]).filter(f=>!f.hidden).map(f=>[f.id,[]]));
  members.set(null,[]);
  for(const card of completeLayoutCards(board,cards)){
    if(card.draft||card.loading||card.unavailable)continue;
    const path=card.framePath;
    if(recursive&&path.length)for(const id of path)members.get(id).push(card.id);
    else members.get(path.at(-1)??null).push(card.id);
  }
  return members;
}
const inside=(c,f)=>c.x>=f.x-.01&&c.y>=f.y-.01&&c.x+(c.width||360)<=f.x+f.width+.01&&c.y+(c.height||320)<=f.y+f.height+.01;

// Old submissions stored the frame at send time, even if the user later drew
// a subframe. Reconcile once, before any layout or visibility filtering.
export function repairLegacyFrameMembership(board){
  if(board.membershipVersion>=2)return;
  board.membershipVersion=2;
  const frames=(board.frames||[]).filter(f=>!f.hidden);
  if(!frames.length)return;
  const cards=completeLayoutCards(board,[]),views=board.cardViews||{};
  const hierarchy=frameHierarchy(frames),byId=new Map(frames.map(f=>[f.id,f]));
  const previous=new Map();
  for(const u of board.layoutUndo||[]){
    for(const item of u.frames||[]){
      if(!item.value||u.positions?.length||u.membership?.length)previous.delete(item.id);
      else previous.set(item.id,item.value);
    }
  }
  // Only recognise an old automatic shrink with the exact content padding.
  // Never rewind card positions or a deliberate move of a frame.
  for(const f of frames){
    const old=previous.get(f.id);
    if(!old||!inside(f,old)||old.width*old.height<=f.width*f.height)continue;
    const parentId=hierarchy.find(h=>h.id===f.id)?.parentId;
    if(!parentId)continue;
    const fitted=fitFrameContents(frames,cards,[],[],[f.id]).find(v=>v.id===f.id);
    if(fitted&&['x','y','width','height'].some(k=>Math.abs(fitted[k]-f[k])>.1))continue;
    if(!cards.some(c=>c.framePath.at(-1)===f.id&&inside(c,f)))continue;
    const lost=cards.some(c=>!inside(c,f)&&inside(c,old)&&c.framePath.at(-1)===parentId);
    if(!lost)continue;
    for(const k of ['x','y','width','height'])f[k]=old[k];
    // Keep ancestors large enough for the restored child without moving cards.
    let child=f;
    for(let id=parentId;id;id=hierarchy.find(h=>h.id===id)?.parentId){
      const parent=byId.get(id),prior=previous.get(id);
      if(!inside(child,parent)){
        if(prior&&inside(child,prior)&&inside(parent,prior)){
          for(const k of ['x','y','width','height'])parent[k]=prior[k];
        }else Object.assign(parent,containItems(parent,[child]));
      }
      child=parent;
    }
  }
  for(const c of cards){
    const v=views[c.id],owner=byId.get(v.frameId);
    if(!Object.hasOwn(v,'frameId'))v.frameId=frameAt(c,frames);
    else if(owner){
      const nested=frames.filter(f=>frameContains(owner,f)&&inside(c,f)).sort(byArea);
      if(nested.length)v.frameId=nested.at(-1).id;
    }
  }
}
function containItems(frame,items){
  let {x,y}=frame,right=x+frame.width,bottom=y+frame.height;
  for(const c of items){
    if(c.x<x-.01)x=c.x-24;
    if(c.y<y-.01)y=c.y-60;
    if(c.x+c.width>right+.01)right=c.x+c.width+24;
    if(c.y+c.height>bottom+.01)bottom=c.y+c.height+24;
  }
  return x===frame.x&&y===frame.y&&right===frame.x+frame.width&&bottom===frame.y+frame.height?
    frame:{...frame,x,y,width:right-x,height:bottom-y};
}
export function registerCards(board,cards=[]){
  board.cardViews??={};
  const ids=new Set([...(board.nodes||[]),...(board.documents||[])].map(n=>n.id));
  for(const c of cards){
    if(typeof c.id!=='string'||c.id.length>512||!ids.has(c.id.split(':turn:')[0])||![c.x,c.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6))continue;
    const view=board.cardViews[c.id]??={};
    if(!Object.hasOwn(view,'frameId')){
      view.x??=c.x;view.y??=c.y;
      view.frameId=frameAt(view,board.frames);
    }
  }
}
export function updateMembership(board,added,removed,drops,undo){
  const frames=board.frames||[],previous=frames.filter(f=>!added.has(f.id)),remaining=frames.filter(f=>!removed.includes(f.id)&&!f.hidden);
  undo.membership=[];
  for(const [key,v] of Object.entries(board.cardViews||{})){
    if(!Number.isFinite(v.x)||!Number.isFinite(v.y))continue;
    if(!Object.hasOwn(v,'frameId'))v.frameId=frameAt(v,previous);
    const prior=v.frameId,owner=previous.find(f=>f.id===prior);
    if(drops.has(key)){
      const drop=drops.get(key),card={...v,...drop};
      if(drop.reassign)v.frameId=frameAt(card,remaining);
      else if(owner){
        const child=remaining.filter(f=>frameContains(owner,f)&&inside(card,f)).sort(byArea).at(-1);
        if(child)v.frameId=child.id;
      }
    }
    else if(removed.includes(prior))v.frameId=owner?remaining.filter(f=>frameContains(f,owner)).sort(byArea).at(-1)?.id??null:null;
    else if(added.size){
      const id=frameAt(v,remaining.filter(f=>added.has(f.id)&&(!owner||frameContains(owner,f))));
      if(id)v.frameId=id;
    }
    if(v.frameId!==prior)undo.membership.push({key,frameId:prior});
  }
}
export function frameHierarchy(frames=[]){const visible=frames.filter(f=>!f.hidden),parents=new Map(visible.map(f=>[f.id,visible.filter(p=>frameContains(p,f)).sort((a,b)=>a.width*a.height-b.width*b.height||a.id.localeCompare(b.id))[0]?.id||null]));const result=[];function append(parent,depth){for(const f of visible.filter(f=>parents.get(f.id)===parent)) {result.push({...f,parentId:parent,depth});append(f.id,depth+1);}}append(null,0);return result;}
export function frameViewCamera(items,width,height){if(!items.length)return null;const left=Math.min(...items.map(c=>c.x))-18,top=Math.min(...items.map(c=>c.y))-40,right=Math.max(...items.map(c=>c.x+(c.width||360)))+18,bottom=Math.max(...items.map(c=>c.y+(c.height||320)))+18;const zoom=Math.max(.000001,Math.min(1,(width-72)/(right-left),(height-90)/(bottom-top)));return {x:(width-(right-left)*zoom)/2-left*zoom,y:(height-(bottom-top)*zoom)/2-top*zoom,zoom};}
export function validateFrame(p){if(typeof p.id!=='string'||!/^[a-f0-9-]{36}$/i.test(p.id)||typeof p.name!=='string'||!p.name.trim()||p.name.length>80||!frameHex(p.color)||![p.x,p.y,p.width,p.height].every(Number.isFinite)||Math.abs(p.x)>1e6||Math.abs(p.y)>1e6||p.width<80||p.height<60||p.width>1e6||p.height>1e6)throw Error('区域名称、颜色或范围无效');return {id:p.id,name:p.name.trim(),color:p.color.startsWith('#')?customFrameKey(p.color):p.color,x:p.x,y:p.y,width:p.width,height:p.height,hidden:false};}

export function constrainNewFrame(rect,parent){if(!parent)return rect;const x=Math.max(parent.x+2,rect.x),y=Math.max(parent.y+2,rect.y);return {...rect,x,y,width:Math.max(0,Math.min(parent.x+parent.width-2,rect.x+rect.width)-x),height:Math.max(0,Math.min(parent.y+parent.height-2,rect.y+rect.height)-y)};}

// Layout always includes filtered/off-page cards. DOM visibility is never membership.
export function completeLayoutCards(board,cards){
 const views=board.cardViews||{},threads=new Set((board.nodes||[]).map(n=>n.id));
 const documents=new Set((board.documents||[]).filter(d=>d.canvas!==false).map(n=>n.id));
 const fused=new Set();
 for(const [owner,v] of Object.entries(views)){
   for(const m of v.fusionMembers||[]){
     const id=m.id+':turn:'+m.turnId;if(id!==owner)fused.add(id);
   }
 }
 const result=[],known=new Set();
 for(const c of cards){
   if(known.has(c.id)||fused.has(c.id)||views[c.id]?.hidden||views[c.id]?.retried)continue;
   result.push(c);known.add(c.id);
 }
 for(const [id,v] of Object.entries(views)){
   if(v.hidden||v.retried||known.has(id)||fused.has(id)||!Number.isFinite(v.x)||!Number.isFinite(v.y))continue;
   const split=id.indexOf(':turn:'),threadId=split<0?id:id.slice(0,split),turnId=split<0?null:id.slice(split+6);
   if(turnId?!threads.has(threadId):!documents.has(threadId)&&!threads.has(threadId))continue;
   result.push({id,threadId,turnId,x:v.x,y:v.y,width:v.width||360,height:v.height||320,layoutOnly:true});
 }
 return bindFrameMembership(board,result);
}

export function fitFrameContents(frames,cards,changes=[],carried=[],ids=null){
 const original=new Map(frames.map(f=>[f.id,f])),result=new Map(frames.map(f=>[f.id,{...f}])),moves=new Map(carried.map(c=>[c.id,c]));for(const f of changes)result.set(f.id,{...f});
 const selected=ids?new Set(ids):new Set(changes.map(f=>f.id));for(const f of frames)if([...selected].some(id=>original.has(id)&&frameContains(f,original.get(id))))selected.add(f.id);
 const hierarchy=frameHierarchy(frames),children=new Map();for(const f of hierarchy)if(f.parentId){const list=children.get(f.parentId)||[];list.push(f.id);children.set(f.parentId,list);}
 for(const f of [...hierarchy].sort((a,b)=>b.depth-a.depth)){if(!selected.has(f.id))continue;const items=cards.filter(c=>!c.loading&&!c.unavailable&&(cardInFrame(c,f)||c.draft&&cardInFrame(c,result.get(f.id)))).map(c=>moves.get(c.id)||c);for(const id of children.get(f.id)||[])items.push(result.get(id));if(!items.length)continue;
 const x=Math.min(...items.map(c=>c.x))-24,y=Math.min(...items.map(c=>c.y))-60,right=Math.max(...items.map(c=>c.x+c.width))+24,bottom=Math.max(...items.map(c=>c.y+c.height))+24;result.set(f.id,{...result.get(f.id),x,y,width:Math.max(80,right-x),height:Math.max(60,bottom-y)});}
 return [...result.values()].filter(f=>{const old=original.get(f.id);return !old||['x','y','width','height','color','name'].some(k=>old[k]!==f[k]);});
}
export function layoutWithAutoFit(frames,cards,changes,carried=[],enabled=true){return planFrameLayout(frames,cards,enabled?fitFrameContents(frames,cards,changes,carried):changes,carried);}
export function translateFrameGroup(frame,frames,cards,dx,dy){
 const translated=frames.filter(f=>!f.hidden&&(f.id===frame.id||frameContains(frame,f))).map(f=>({...f,x:f.x+dx,y:f.y+dy})),target=translated.find(f=>f.id===frame.id),carried=new Map();
 for(const c of cards.filter(c=>cardInFrame(c,frame))){carried.set(c.id,{...c,x:c.x+dx,y:c.y+dy});for(const m of c.fusionCards||[])if(!carried.has(m.id))carried.set(m.id,{...m,x:m.x+dx,y:m.y+dy});}
 for(const parent of frames.filter(f=>!f.hidden&&frameContains(f,frame))){const x=Math.min(parent.x,target.x-24),y=Math.min(parent.y,target.y-40),right=Math.max(parent.x+parent.width,target.x+target.width+24),bottom=Math.max(parent.y+parent.height,target.y+target.height+24);if(x!==parent.x||y!==parent.y||right!==parent.x+parent.width||bottom!==parent.y+parent.height)translated.push({...parent,x,y,width:right-x,height:bottom-y});}
 return {frames:translated,cards:[...carried.values()]};
}
export function resizeFrame(f,edge,dx,dy){let left=f.x,top=f.y,right=f.x+f.width,bottom=f.y+f.height;if(edge.includes('left'))left=Math.min(right-80,left+dx);if(edge.includes('right'))right=Math.max(left+80,right+dx);if(edge.includes('top'))top=Math.min(bottom-60,top+dy);if(edge.includes('bottom'))bottom=Math.max(top+60,bottom+dy);return {...f,x:left,y:top,width:right-left,height:bottom-top};}

export function resizeFrameFamily(frame,frames,cards,proposed){
 const shrinking=proposed.x>frame.x||proposed.y>frame.y||proposed.x+proposed.width<frame.x+frame.width||proposed.y+proposed.height<frame.y+frame.height;
 if(!shrinking)return {frames:[proposed],cards:[]};
 const originals=new Map(frames.map(f=>[f.id,f])),family=frameHierarchy(frames).filter(f=>f.id===frame.id||frameContains(frame,f)),children=new Map(family.map(f=>[f.id,[]])),owned=new Map(family.map(f=>[f.id,[]])),limits=new Map(),padding=new Map();
 for(const f of family)if(children.has(f.parentId))children.get(f.parentId).push(f);
 for(const c of cards){const owner=family.filter(f=>cardInFrame(c,f)).sort((a,b)=>a.width*a.height-b.width*b.height)[0];if(!owner)continue;owned.get(owner.id).push(c);padding.set(c.id,{left:Math.min(24,Math.max(0,c.x-owner.x)),top:Math.min(60,Math.max(0,c.y-owner.y)),right:Math.min(24,Math.max(0,owner.x+owner.width-c.x-c.width)),bottom:Math.min(24,Math.max(0,owner.y+owner.height-c.y-c.height))});}
 const insets=new Map();for(const f of family){const parent=originals.get(f.parentId);if(parent)insets.set(f.id,{left:Math.min(12,f.x-parent.x),top:Math.min(12,f.y-parent.y),right:Math.min(12,parent.x+parent.width-f.x-f.width),bottom:Math.min(12,parent.y+parent.height-f.y-f.height)});}
 // Descendant content travels as a group once its empty margin is used up.
 for(const f of [...family].sort((a,b)=>b.depth-a.depth)){
  const items=owned.get(f.id).map(c=>{const p=padding.get(c.id);return {left:c.x-p.left,top:c.y-p.top,right:c.x+c.width+p.right,bottom:c.y+c.height+p.bottom};});let width=80,height=60;
  for(const child of children.get(f.id)){const v=limits.get(child.id),p=insets.get(child.id);width=Math.max(width,v.width+p.left+p.right);height=Math.max(height,v.height+p.top+p.bottom);if(v.bounds)items.push({left:v.bounds.left-p.left,top:v.bounds.top-p.top,right:v.bounds.right+p.right,bottom:v.bounds.bottom+p.bottom});}
  const bounds=items.length?{left:Math.min(...items.map(v=>v.left)),top:Math.min(...items.map(v=>v.top)),right:Math.max(...items.map(v=>v.right)),bottom:Math.max(...items.map(v=>v.bottom))}:null;
  limits.set(f.id,{bounds,width:Math.max(width,bounds?bounds.right-bounds.left:0),height:Math.max(height,bounds?bounds.bottom-bounds.top:0)});
 }
 const near=(a,b)=>Math.abs(a-b)<.000001,rootMin={width:80,height:60};for(const c of owned.get(frame.id)){const p=padding.get(c.id);rootMin.width=Math.max(rootMin.width,c.width+p.left+p.right);rootMin.height=Math.max(rootMin.height,c.height+p.top+p.bottom);}for(const c of children.get(frame.id)){const v=limits.get(c.id),p=insets.get(c.id);rootMin.width=Math.max(rootMin.width,v.width+p.left+p.right);rootMin.height=Math.max(rootMin.height,v.height+p.top+p.bottom);}
 function collision(next){
  const rect=c=>({left:c.x,top:c.y-32,right:c.x+c.width,bottom:c.y+c.height}),sweep=cards.map(c=>{const n=next.get(c.id)||c,a=rect(c),b=rect(n);return {c,n,a,b,dx:n.x-c.x,dy:n.y-c.y,left:Math.min(a.left,b.left)-20,right:Math.max(a.right,b.right)+20,top:Math.min(a.top,b.top)-20,bottom:Math.max(a.bottom,b.bottom)+20};}).sort((a,b)=>a.left-b.left),active=[];
  for(const item of sweep){for(let i=active.length-1;i>=0;i--)if(active[i].right<item.left)active.splice(i,1);for(const other of active){if(item.top>other.bottom||item.bottom<other.top||near(item.dx,other.dx)&&near(item.dy,other.dy))continue;const a=item.a,b=other.a,an=item.b,bn=other.b,separations=[];if(a.right<=b.left)separations.push(an.right+Math.min(20,b.left-a.right)<=bn.left+.000001);if(b.right<=a.left)separations.push(bn.right+Math.min(20,a.left-b.right)<=an.left+.000001);if(a.bottom<=b.top)separations.push(an.bottom+Math.min(20,b.top-a.bottom)<=bn.top+.000001);if(b.bottom<=a.top)separations.push(bn.bottom+Math.min(20,a.top-b.bottom)<=an.top+.000001);if(separations.length&&!separations.some(Boolean))return true;}active.push(item);}return false;
 }
 function attempt(t){
  const rect={...frame,x:frame.x+(proposed.x-frame.x)*t,y:frame.y+(proposed.y-frame.y)*t,width:frame.width+(proposed.width-frame.width)*t,height:frame.height+(proposed.height-frame.height)*t},changedFrames=new Map(),changedCards=new Map();if(rect.width<rootMin.width-.000001||rect.height<rootMin.height-.000001)return null;
  function place(f,next,dx=0,dy=0,isRoot=false){
   const limit=limits.get(f.id);if(!isRoot&&limit.bounds){const b=limit.bounds;dx+=Math.max(next.x-(b.left+dx),Math.min(0,next.x+next.width-(b.right+dx)));dy+=Math.max(next.y-(b.top+dy),Math.min(0,next.y+next.height-(b.bottom+dy)));}
   changedFrames.set(f.id,{...originals.get(f.id),...next});
   for(const c of owned.get(f.id)){const p=padding.get(c.id),x=isRoot?Math.max(next.x+p.left,Math.min(c.x,next.x+next.width-p.right-c.width)):c.x+dx,y=isRoot?Math.max(next.y+p.top,Math.min(c.y,next.y+next.height-p.bottom-c.height)):c.y+dy;changedCards.set(c.id,{...c,x,y});}
   for(const child of children.get(f.id)){const p=insets.get(child.id),min=limits.get(child.id),minX=next.x+p.left,minY=next.y+p.top,maxX=next.x+next.width-p.right,maxY=next.y+next.height-p.bottom;if(maxX-minX<min.width-.000001||maxY-minY<min.height-.000001)return false;
    let x=Math.max(child.x+dx,minX),y=Math.max(child.y+dy,minY),right=Math.min(child.x+child.width+dx,maxX),bottom=Math.min(child.y+child.height+dy,maxY);if(right-x<min.width){if(proposed.x>frame.x)right=x+min.width;else x=right-min.width;}if(bottom-y<min.height){if(proposed.y>frame.y)bottom=y+min.height;else y=bottom-min.height;}const w=right-x,h=bottom-y;x=Math.max(minX,Math.min(x,maxX-w));y=Math.max(minY,Math.min(y,maxY-h));if(!place(child,{x,y,width:w,height:h},dx,dy))return false;
   }return true;
  }
  if(!place(family.find(f=>f.id===frame.id),rect,0,0,true))return null;
  const units=[...owned.get(frame.id).map(c=>({id:c.id,card:c,old:{x:c.x,y:c.y-32,width:c.width,height:c.height+32}})),...children.get(frame.id).map(f=>({id:f.id,frame:f,old:f}))];
  const current=u=>u.card?{...changedCards.get(u.id),y:changedCards.get(u.id).y-32,height:u.card.height+32}:changedFrames.get(u.id);
  function shift(u,axis,delta){if(u.card){const c=changedCards.get(u.id);changedCards.set(u.id,{...c,[axis]:c[axis]+delta});return;}for(const f of family.filter(f=>f.id===u.id||frameContains(u.frame,f))){const value=changedFrames.get(f.id);changedFrames.set(f.id,{...value,[axis]:value[axis]+delta});for(const c of owned.get(f.id)){const value=changedCards.get(c.id);changedCards.set(c.id,{...value,[axis]:value[axis]+delta});}}}
  const axes=[];if(proposed.x>frame.x)axes.push(['x',1]);else if(proposed.x+proposed.width<frame.x+frame.width)axes.push(['x',-1]);if(proposed.y>frame.y)axes.push(['y',1]);else if(proposed.y+proposed.height<frame.y+frame.height)axes.push(['y',-1]);
  // A moving child pushes its parent's cards, which can push the next row in turn.
  for(let pass=0;pass<3;pass++){let pushed=false;for(const [axis,sign] of axes){const size=axis==='x'?'width':'height',other=axis==='x'?'y':'x',otherSize=axis==='x'?'height':'width',sorted=[...units].sort((a,b)=>sign>0?a.old[axis]-b.old[axis]:(b.old[axis]+b.old[size])-(a.old[axis]+a.old[size]));for(let i=0;i<sorted.length;i++){const u=sorted[i],a=current(u),active=sign>0?a[axis]+a[size]>u.old[axis]+u.old[size]+.000001:a[axis]<u.old[axis]-.000001;if(!active)continue;for(let j=i+1;j<sorted.length;j++){const v=sorted[j],b=current(v),oldGap=sign>0?v.old[axis]-u.old[axis]-u.old[size]:u.old[axis]-v.old[axis]-v.old[size];if(oldGap<0||a[other]>=b[other]+b[otherSize]+20||a[other]+a[otherSize]+20<=b[other])continue;const gap=Math.min(20,oldGap),delta=sign>0?a[axis]+a[size]+gap-b[axis]:a[axis]-gap-b[axis]-b[size];if(sign*delta>.000001){shift(v,axis,delta);pushed=true;}}}}if(!pushed)break;}
  function clipChildren(f,parent){for(const child of children.get(f.id)){const n=changedFrames.get(child.id),p=insets.get(child.id),x=Math.max(n.x,parent.x+p.left),y=Math.max(n.y,parent.y+p.top),right=Math.min(n.x+n.width,parent.x+parent.width-p.right),bottom=Math.min(n.y+n.height,parent.y+parent.height-p.bottom);if(right-x<80-.000001||bottom-y<60-.000001)return false;const value={...n,x,y,width:right-x,height:bottom-y};changedFrames.set(child.id,value);if(!clipChildren(child,value))return false;}for(const c of owned.get(f.id)){const n=changedCards.get(c.id),p=padding.get(c.id);if(n.x-p.left<parent.x-.000001||n.y-p.top<parent.y-.000001||n.x+n.width+p.right>parent.x+parent.width+.000001||n.y+n.height+p.bottom>parent.y+parent.height+.000001)return false;}return true;}
  if(!clipChildren(family.find(f=>f.id===frame.id),rect)||collision(changedCards))return null;
  // Geometry-based membership must not reassign a parent's card to a moving child.
  for(const f of family)if(f.id!==frame.id){const n=changedFrames.get(f.id);for(const c of cards)if(!cardInFrame(c,f)&&cardInFrame(changedCards.get(c.id)||c,n))return null;}
  return {frames:changedFrames,cards:changedCards};
 }
 let best=attempt(1);if(!best){let low=0,high=1;for(let i=0;i<22;i++){const mid=(low+high)/2,candidate=attempt(mid);if(candidate){low=mid;best=candidate;}else high=mid;}if(low<.000001)return {frames:[],cards:[]};}
 const moved=[];for(const c of best.cards.values()){const old=cards.find(v=>v.id===c.id);if(Math.abs(c.x-old.x)<.001&&Math.abs(c.y-old.y)<.001)continue;moved.push(c);for(const member of c.fusionCards||[])if(member.id!==c.id)moved.push({...member,x:member.x+c.x-old.x,y:member.y+c.y-old.y});}
 return {frames:[...best.frames.values()].filter(f=>{const old=originals.get(f.id);return ['x','y','width','height'].some(k=>Math.abs(f[k]-old[k])>.001);}),cards:moved};
}

export function arrangeFrameCards(frames,cards,{autoFit=true,edges=[],mode='tree'}={}){
 const hierarchy=frameHierarchy(frames),children=new Map(hierarchy.map(f=>[f.id,[]])),owned=new Map(hierarchy.map(f=>[f.id,[]])),free=[],nextFrames=new Map(),nextCards=new Map(),originalCards=new Map(cards.flatMap(c=>[c,...(c.fusionCards||[])]).map(c=>[c.id,c])),cardIndex=new Map(cards.map((c,i)=>[c.id,i]));
 for(const f of hierarchy)if(f.parentId)children.get(f.parentId).push(f);
 for(const c of cards){const owner=hierarchy.filter(f=>cardInFrame(c,f)).sort((a,b)=>a.width*a.height-b.width*b.height)[0];if(owner)owned.get(owner.id).push(c);else free.push(c);}
 function moveCard(c,x,y){nextCards.set(c.id,{...c,x,y});for(const member of c.fusionCards||[])if(member.id!==c.id)nextCards.set(member.id,{...member,x:member.x+x-c.x,y:member.y+y-c.y});}
 function shiftGroup(f,dx,dy){for(const member of hierarchy.filter(v=>v.id===f.id||frameContains(f,v))){const current=nextFrames.get(member.id);nextFrames.set(member.id,{...current,x:current.x+dx,y:current.y+dy});for(const c of owned.get(member.id)){const current=nextCards.get(c.id);moveCard(c,current.x+dx,current.y+dy);}}}
 const members=new Map();for(const f of [...hierarchy].sort((a,b)=>b.depth-a.depth))members.set(f.id,[...owned.get(f.id),...children.get(f.id).flatMap(c=>members.get(c.id))]);
 function cardUnit(c){return {...c,id:c.id,card:c,members:[c.id],height:c.height+36,rowStep:c.height+36,anchorY:36+c.height/2,order:cardIndex.get(c.id)};}
 function frameUnit(f){const contents=members.get(f.id),first=[...contents].sort((a,b)=>(cardTime(a)??Infinity)-(cardTime(b)??Infinity)||cardIndex.get(a.id)-cardIndex.get(b.id))[0];return {...nextFrames.get(f.id),id:'region:'+f.id,frame:f,members:contents.map(c=>c.id),startedAt:first?.startedAt,createdAt:first?.createdAt,rowStep:first?first.height+36:Math.min(nextFrames.get(f.id).height,356),anchorY:first?nextCards.get(first.id).y+first.height/2-nextFrames.get(f.id).y:nextFrames.get(f.id).height/2,order:first?cardIndex.get(first.id):cards.length+hierarchy.findIndex(c=>c.id===f.id)};}
 function tree(items){const owners=new Map(items.flatMap(item=>item.members.map(id=>[id,item.id]))),mapped=edges.filter(e=>owners.has(e.from)&&owners.has(e.to)&&owners.get(e.from)!==owners.get(e.to)).map(e=>({...e,from:owners.get(e.from),to:owners.get(e.to)}));return layoutConversationTree(items,mapped,{mode});}
 function position(layout,left,top){for(const item of layout.items)if(item.card)moveCard(item.card,left+item.x,top+item.y+36);else{const current=nextFrames.get(item.frame.id);shiftGroup(item.frame,left+item.x-current.x,top+item.y-current.y);}}
 // Frame boundaries are compound tree nodes: no card crosses into another category.
 for(const f of [...hierarchy].sort((a,b)=>b.depth-a.depth)){
  const items=[...owned.get(f.id).map(cardUnit),...children.get(f.id).map(frameUnit)];if(!items.length){nextFrames.set(f.id,{...frames.find(v=>v.id===f.id)});continue;}
  const layout=tree(items);position(layout,f.x+24,f.y+60);nextFrames.set(f.id,{...frames.find(v=>v.id===f.id),width:Math.max(autoFit?80:f.width,layout.width+48),height:Math.max(autoFit?60:f.height,layout.height+84)});
 }
 const groups=[...hierarchy.filter(f=>!f.parentId).map(frameUnit),...free.map(cardUnit)];if(groups.length){const left=Math.min(...hierarchy.filter(f=>!f.parentId).map(f=>f.x),...free.map(c=>c.x)),top=Math.min(...hierarchy.filter(f=>!f.parentId).map(f=>f.y),...free.map(c=>c.y-36));position(tree(groups),left,top);}
 return {frames:[...nextFrames.values()].filter(f=>{const old=frames.find(v=>v.id===f.id);return ['x','y','width','height'].some(k=>f[k]!==old[k]);}),cards:[...nextCards.values()].filter(c=>{const old=originalCards.get(c.id);return old&&(c.x!==old.x||c.y!==old.y);})};
}

export function expandCardFrames(frames,before,after){return frames.filter(f=>!f.hidden&&cardInFrame(before,f)).map(f=>{const x=Math.min(f.x,after.x-24),y=Math.min(f.y,after.y-40),right=Math.max(f.x+f.width,after.x+after.width+24),bottom=Math.max(f.y+f.height,after.y+after.height+24);return {...f,x,y,width:right-x,height:bottom-y};}).filter(f=>{const old=frames.find(v=>v.id===f.id);return ['x','y','width','height'].some(k=>f[k]!==old[k]);});}
export function pushFrameOutsiders(before,after,cards,protectedIds=null){
 const gap=20,outsiders=cards.filter(c=>!c.draft&&!(protectedIds?protectedIds.has(c.id):cardInFrame(c,before))),working=new Map(outsiders.map(c=>[c.id,{...c}])),groups=[[],[],[],[]],directions=[{axis:'x',sign:1,growth:after.x+after.width-before.x-before.width},{axis:'x',sign:-1,growth:before.x-after.x},{axis:'y',sign:1,growth:after.y+after.height-before.y-before.height},{axis:'y',sign:-1,growth:before.y-after.y}];
 for(const c of outsiders){if(c.x>=after.x+after.width+gap||c.x+c.width<=after.x-gap||c.y>=after.y+after.height+gap||c.y+c.height<=after.y-gap)continue;const choices=[{x:after.x+after.width+gap,y:c.y},{x:after.x-c.width-gap,y:c.y},{x:c.x,y:after.y+after.height+gap},{x:c.x,y:after.y-c.height-gap}];let eligible=directions.map((d,i)=>i).filter(i=>directions[i].growth>0);if(!eligible.length)eligible=[0,1,2,3];const side=eligible.sort((a,b)=>Math.hypot(choices[a].x-c.x,choices[a].y-c.y)-Math.hypot(choices[b].x-c.x,choices[b].y-c.y))[0];groups[side].push({id:c.id,...choices[side]});}
 for(let side=0;side<4;side++){if(!groups[side].length)continue;const {axis,sign}=directions[side],other=axis==='x'?'y':'x',size=axis==='x'?'width':'height',otherSize=axis==='x'?'height':'width',active=new Set();for(const seed of groups[side]){const c=working.get(seed.id);c[axis]=sign>0?Math.max(c[axis],seed[axis]):Math.min(c[axis],seed[axis]);active.add(c.id);}const order=[...outsiders].sort((a,b)=>sign*(a[axis]-b[axis])||a.id.localeCompare(b.id));for(let i=0;i<order.length;i++){const a=working.get(order[i].id);if(!active.has(a.id))continue;for(let j=i+1;j<order.length;j++){const b=working.get(order[j].id);if(a[other]>=b[other]+b[otherSize]+gap||a[other]+a[otherSize]+gap<=b[other])continue;const next=sign>0?a[axis]+a[size]+gap:a[axis]-b[size]-gap;if(sign>0?b[axis]<next:b[axis]>next){b[axis]=next;active.add(b.id);}}}}
 return outsiders.map(c=>working.get(c.id)).filter(c=>{const old=cards.find(v=>v.id===c.id);return c.x!==old.x||c.y!==old.y;});
}

export function planFrameLayout(frames,cards,changes,carried=[]){
 if(!changes.length)return {frames:[],cards:carried};
 const originals=new Map(frames.map(f=>[f.id,f])),changed=new Map(changes.map(f=>[f.id,f])),carriedMap=new Map(carried.map(c=>[c.id,c]));
 const eligible=frames.filter(f=>!f.hidden&&!changes.some(a=>a.id===f.id||frameContains(originals.get(a.id)||a,f)||frameContains(f,originals.get(a.id)||a))),roots=eligible.filter(f=>!eligible.some(p=>frameContains(p,f)));
 const units=roots.map(f=>({id:'frame:'+f.id,x:f.x,y:f.y,width:f.width,height:f.height,frame:f,children:frames.filter(v=>!v.hidden&&(v.id===f.id||frameContains(f,v))),cards:[]}));
 for(const c of cards){if(carriedMap.has(c.id))continue;const owner=units.filter(u=>u.frame&&cardInFrame(c,u.frame)).sort((a,b)=>a.width*a.height-b.width*b.height)[0];if(owner)owner.cards.push(c);else if(!changes.some(f=>cardInFrame(c,originals.get(f.id)||f)))units.push({...c,id:'card:'+c.id,card:c});}
 // A group's collision bounds include its cards, even when an old layout left a card on its edge.
 for(const u of units.filter(u=>u.frame)){const left=Math.min(u.x,...u.cards.map(c=>c.x)),top=Math.min(u.y,...u.cards.map(c=>c.y)),right=Math.max(u.x+u.width,...u.cards.map(c=>c.x+c.width)),bottom=Math.max(u.y+u.height,...u.cards.map(c=>c.y+c.height));u.x=left;u.y=top;u.width=right-left;u.height=bottom-top;}
 let working=units.map(u=>({...u}));for(const f of changes){const before=originals.get(f.id);if(!before)continue;const pushed=pushFrameOutsiders(before,f,working,new Set()),targets=new Map(pushed.map(u=>[u.id,u]));working=working.map(u=>targets.get(u.id)||u);}
 const resultFrames=new Map(changes.map(f=>[f.id,f])),resultCards=new Map(carried.map(c=>[c.id,c]));
 for(const u of working){const old=units.find(v=>v.id===u.id),dx=u.x-old.x,dy=u.y-old.y;if(!dx&&!dy)continue;if(u.frame){for(const f of u.children)resultFrames.set(f.id,{...f,x:f.x+dx,y:f.y+dy});for(const c of u.cards){resultCards.set(c.id,{...c,x:c.x+dx,y:c.y+dy});for(const m of c.fusionCards||[])if(!resultCards.has(m.id))resultCards.set(m.id,{...m,x:m.x+dx,y:m.y+dy});}}else resultCards.set(u.card.id,{...u.card,x:u.card.x+dx,y:u.card.y+dy});}
 // A pushed card stays in its own frame. Propagate changed bounds from leaves
 // to roots, including when the collision only moved cards and no child frame.
 const movedByOwner=new Map();
 for(const c of cards){
   const moved=resultCards.get(c.id);
   if(!moved||c.draft)continue;
   const owner=c.framePath?.at(-1)??(c.framePath?null:frameAt(c,frames));
   if(!owner)continue;
   if(!movedByOwner.has(owner))movedByOwner.set(owner,[]);
   movedByOwner.get(owner).push(moved);
 }
 for(const f of frameHierarchy(frames).reverse()){
   const base=resultFrames.get(f.id)||originals.get(f.id);
   const bounded=containItems(base,movedByOwner.get(f.id)||[]);
   if(bounded!==base)resultFrames.set(f.id,bounded);
   if(resultFrames.has(f.id)&&f.parentId){
     if(!movedByOwner.has(f.parentId))movedByOwner.set(f.parentId,[]);
     movedByOwner.get(f.parentId).push(bounded);
   }
 }
 return {frames:[...resultFrames.values()],cards:[...resultCards.values()]};
}
export function placeFrameDraft(frames,parent,draft,selected=null){const region=parent?frames.filter(f=>!f.hidden&&cardInFrame(parent,f)).sort((a,b)=>a.width*a.height-b.width*b.height)[0]:selected;if(!region)return {card:draft,frames:[],frameId:null};const children=frames.filter(f=>!f.hidden&&f.id!==region.id&&!frameContains(f,region));let card={...draft,x:Math.max(region.x+24,draft.x),y:Math.max(region.y+40,draft.y)};for(let pass=0;pass<=children.length;pass++){const hit=children.find(f=>card.x<f.x+f.width+24&&card.x+card.width+24>f.x&&card.y<f.y+f.height+24&&card.y+card.height+24>f.y);if(!hit)break;card.x=hit.x+hit.width+24;}const seed=parent||{x:region.x,y:region.y,width:region.width,height:region.height};return {card,frameId:region.id,frames:expandCardFrames(frames,seed,card)};}
export function cardFrameStyle(card,frames=[]){
  const layers=frames.filter(f=>!f.hidden&&cardInFrame(card,f)).sort(byArea);
  const surface=layers.reduce((under,f)=>mixFrame(under,paintColor(f.color)),'var(--canvas)');
  const frame=layers.at(-1);
  return {frameId:frame?.id??null,frameName:frame?.name||'',color:frame?paintColor(frame.color):'var(--free-glow,#4386ed)',surface};
}

export function setupFrames({getBoard,getProject,getGlowColors=()=>({}),getCards,point,getZoom,getCamera,api,refresh,onFocus,getAutoFit=()=>true,isLayoutSaving=()=>false,onSettled=()=>{},onPositions=()=>{},onCarryCommit=()=>{},onUndo=()=>{},read,write,toast}){
  const $=id=>document.getElementById(id),viewport=$('viewport'),layer=$('frames'),tabs=$('region-views');
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let project,active=null,drawing=false,gesture=null,editing=null,lastHTML='',hierarchySignature='',cachedHierarchy=[],labelHTML=null,labelZoom=null,pushPreview=new Map(),framePreview=new Set(),previewBaseline=null,settling=false,motionTimer,fitTimer;
  const navigation=setupFrameNavigation(tabs,{onFocus:id=>focus(id),colorOf:paintColor});
  const measureCanvas=document.createElement('canvas');measureCanvas.width=measureCanvas.height=1;const textMeasure=measureCanvas.getContext('2d');
  function captionNaturalWidth(caption){let width=10;for(const button of caption.querySelectorAll('button')){const style=getComputedStyle(button);textMeasure.font=style.font||style.fontWeight+' '+style.fontSize+' '+style.fontFamily;width+=textMeasure.measureText(button.textContent).width+(parseFloat(style.paddingLeft)||0)+(parseFloat(style.paddingRight)||0)+4;}return width;}
  const frames=()=>getBoard().frames||[];
  function sync(){if(project===getProject())return;endPush();clearTimeout(fitTimer);if(gesture&&viewport.hasPointerCapture(gesture.pointerId))viewport.releasePointerCapture(gesture.pointerId);project=getProject();active=read('frame-focus:'+project,null);drawing=false;gesture=null;editing=null;if(dialog.open)dialog.close();lastHTML=null;hierarchySignature=null;cachedHierarchy=[];labelHTML=null;labelZoom=null;layer.innerHTML='';navigation.reset();viewport.classList.remove('frame-drawing');$('draw-frame').setAttribute('aria-pressed','false');}
  function current(){sync();return frames().find(f=>!f.hidden&&f.id===active)||null;}
  function clear(){active=null;write('frame-focus:'+getProject(),null);}
  function focus(id,{isolate=true}={}){sync();const target=frames().find(f=>!f.hidden&&f.id===id)||null;if(isolate){active=target?.id||null;write('frame-focus:'+project,active);}onFocus(target);render();}
  function setDrawing(value){drawing=value;viewport.classList.toggle('frame-drawing',value);$('draw-frame').setAttribute('aria-pressed',String(value));if(value)toast('在画布拖出矩形；Esc 取消。可以在已有区域内画子框。');}
  function render(){sync();if(active&&!frames().some(f=>f.id===active&&!f.hidden))clear();const signature=JSON.stringify(frames());if(signature!==hierarchySignature){cachedHierarchy=frameHierarchy(frames());hierarchySignature=signature;}const hierarchy=cachedHierarchy,selected=current();
    const nodes=hierarchy.filter(f=>frameInView(f,selected)).map(f=>gesture?.id===f.id?{...f,...gesture.rect}:f);if(gesture?.type==='draw')nodes.push({...gesture.rect,id:'preview',name:'新区域',color:'blue',preview:true});
    const html=nodes.sort(byArea).map(f=>'<section class="canvas-frame '+(f.id===active?'frame-active ':'')+(f.preview?'frame-preview':'')+'" data-frame="'+esc(f.id)+'" style="left:'+f.x+'px;top:'+f.y+'px;width:'+f.width+'px;height:'+f.height+'px;--frame-color:'+paintColor(f.color)+';background-color:'+frameTint(f,frames(),selected)+'">'+(f.preview?'':'<div class="frame-caption"><button class="frame-title" data-frame-move="'+f.id+'" title="点击聚焦；拖动标题移动区域；双击编辑">'+esc(f.name)+'</button><button class="frame-edit" data-frame-edit="'+f.id+'" aria-label="编辑区域 '+esc(f.name)+'">⋯</button></div>'+['top','right','bottom','left'].map(side=>'<div class="frame-border '+side+'" data-frame-resize="'+f.id+'" data-frame-edge="'+side+'"></div>').join('')+'<button class="frame-resize" data-frame-resize="'+f.id+'" data-frame-edge="bottom-right" aria-label="调整区域 '+esc(f.name)+' 大小"></button>')+'</section>').join('');
    if(html!==lastHTML){layer.innerHTML=html;lastHTML=html;labelHTML=null;}
    navigation.render(hierarchy,active,f=>frameInView(f,selected));
    $('scope-all').setAttribute('aria-pressed',String(!selected));$('scope-all').textContent='全部视角';layoutLabels();
  }
  function layoutLabels(){
    const camera=getCamera(),vr=viewport.getBoundingClientRect(),deck=document.getElementById('detail-deck'),dr=deck&&!deck.hidden?deck.getBoundingClientRect():null,z=getZoom(),right=Math.min(vr.right,dr?.left??vr.right)-vr.left;
    const signature=[lastHTML,camera.x,camera.y,z,vr.width,vr.height,right].join('|');if(labelHTML===signature)return;labelHTML=signature;
    const items=[...layer.querySelectorAll('.canvas-frame:not(.frame-preview)')].map(el=>({el,caption:el.querySelector('.frame-caption'),x:parseFloat(el.style.left),y:parseFloat(el.style.top),w:parseFloat(el.style.width),h:parseFloat(el.style.height)}));const placed=[];
    for(const v of items){
      const l=v.x*z+camera.x,t=v.y*z+camera.y,r=l+v.w*z,b=t+v.h*z,visible=r>0&&l<right&&b>0&&t<vr.height;
      v.caption.hidden=!visible;if(!visible)continue;
      // Measure the text itself: measuring an already wrapped flex item shrinks it on each zoom.
      const cw=Math.min(captionNaturalWidth(v.caption)*z,Math.max(40,right-16));
      v.caption.style.width=cw/z+'px';v.caption.style.maxWidth=cw/z+'px';const ch=v.caption.offsetHeight*z;
      let x=Math.max(8,Math.min(l+6,right-cw-8)),y=Math.max(8,t+6);
      for(let pass=0;pass<items.length;pass++){if(!placed.some(p=>x<p.x+p.w+4&&x+cw+4>p.x&&y<p.y+p.h+4&&y+ch+4>p.y))break;y+=ch+4;}
      y=Math.min(y,vr.height-ch-8);v.caption.style.right='auto';v.caption.style.left=((x-camera.x)/z-v.x)+'px';v.caption.style.top=((y-camera.y)/z-v.y)+'px';placed.push({x,y,w:cw,h:ch});
    }
  }

  const dialog=document.createElement('dialog');
  dialog.id='frame-dialog';
  dialog.innerHTML=`<form id="frame-form">
    <div class="modal-head"><h2>区域设置</h2><button type="button" class="icon-btn" data-frame-cancel aria-label="关闭区域设置">×</button></div>
    <label>区域名称<input id="frame-name" class="field" maxlength="80" required></label>
    <fieldset class="frame-palette">
      <legend>边框与名称颜色</legend>
      ${Object.entries(FRAME_COLORS).map(([key,color])=>'<label><input type="radio" name="frame-color" value="'+key+'" required><span style="--frame-color:'+color+'"></span><small>'+palette[key][0]+'</small></label>').join('')}
    </fieldset>
    <div class="reserved-hint" hidden></div>
    <section class="frame-diy" aria-label="自定义颜色">
      <div class="diy-control">
        <label for="frame-code">自定义颜色</label>
        <div class="diy-sample">
          <input type="color" id="frame-picker" aria-label="选择自定义颜色" title="选取颜色">
          <input type="text" id="frame-code" aria-label="十六进制颜色编码" maxlength="7" placeholder="#6699CC" spellcheck="false" autocomplete="off">
        </div>
        <button type="button" id="frame-add-color">添加并选用</button>
      </div>
      <div class="frame-custom" hidden></div>
      <div class="diy-hint" role="status"></div>
    </section>
    <details class="frame-help"><summary>区域操作说明</summary><p>拖动标题移动整个区域，拖动边沿调整范围。缩小时会推动子框和卡片，出现重叠前自动停止。新建子框不能超出母框。按 Ctrl + Z 撤销，可在设置中关闭自动收紧。</p></details>
    <p class="error" id="frame-error" role="status"></p>
    <div class="modal-footer"><button type="button" class="secondary" id="frame-export">导出框内卡片地图 JSON</button><button type="button" class="text-btn" id="frame-delete">删除区域框</button><button type="button" class="secondary" data-frame-cancel>取消</button><button class="primary" type="submit">保存区域</button></div>
  </form>`;
  document.body.append(dialog);
  const custom=dialog.querySelector('.frame-custom'),code=$('frame-code'),picker=$('frame-picker');
  const paletteKey='custom-frame-colors';
  let savedColors=[],colorChanged=false;
  const selectedKey=()=>dialog.querySelector('[name="frame-color"]:checked')?.value;
  function colorStatus(message,error=false){
    const hint=dialog.querySelector('.diy-hint');
    hint.textContent=message;hint.classList.toggle('invalid',error);
    code.setAttribute('aria-invalid',String(error));
  }
  function previewColor(key){
    picker.value=paintColor(key);code.value=picker.value.toUpperCase();colorChanged=false;
    colorStatus('输入 HEX 色号或点击色块选色，已添加的颜色可在本机各项目复用。');
  }
  function refreshPalette(key){
    const original=editing.frame.color;
    const colors=[...new Set([...savedColors,original,key])].filter(k=>frameHex(k)&&k.startsWith('#'));
    custom.hidden=!colors.length;
    custom.replaceChildren();
    for(const hex of colors){
      const item=document.createElement('div');
      // Only validated six-digit colours are used in the style or markup.
      const name=hex.toUpperCase();
      item.innerHTML='<label><input type="radio" name="frame-color" value="'+hex+'"><span style="--frame-color:'+hex+'"></span><small>'+name+'</small></label>';
      if(savedColors.includes(hex)){
        const remove=document.createElement('button');
        remove.type='button';remove.title='从常用色移除，保留已用此色的区域';
        remove.setAttribute('aria-label','移除常用色 '+name);remove.textContent='×';
        remove.onclick=()=>{
          const selected=selectedKey();
          savedColors=savedColors.filter(v=>v!==hex);write(paletteKey,savedColors);
          refreshPalette(selected===hex?original:selected);
          colorStatus('已从常用色移除，已有区域的配色保留。');
        };
        item.append(remove);
      }
      custom.append(item);
    }
    const prefs=getGlowColors(),inputs=[...dialog.querySelectorAll('[name="frame-color"]')];
    for(const input of inputs){
      const reserved=reservedFor(input.value,prefs),name=palette[input.value]?.[0]||input.value.toUpperCase();
      input.disabled=!!reserved;
      input.parentElement.title=reserved?name+'已用于'+reserved:name;
      input.parentElement.querySelector('small').textContent=reserved?'已占用':name;
      input.setAttribute('aria-label',input.parentElement.title);
    }
    const choice=inputs.find(i=>i.value===key&&(!i.disabled||!editing.isNew&&original===key))||inputs.find(i=>!i.disabled);
    choice.checked=true;previewColor(choice.value);
    const hint=dialog.querySelector('.reserved-hint');
    hint.hidden=!inputs.some(i=>i.disabled);
    hint.textContent=choice.disabled?'本框保留原色。更换后，已用于高光的颜色将不可选。':'划线色块已用于卡片高光。';
  }
  function useColor(){
    const key=customFrameKey(code.value),reserved=key&&reservedFor(key,getGlowColors());
    if(!key||reserved){
      colorStatus(reserved?'该颜色已用于'+reserved+'，请换一个色号。':'请输入 3 位或 6 位十六进制色号，例如 #6699CC。',true);
      code.focus();return false;
    }
    const exists=!key.startsWith('#')||savedColors.includes(key);
    if(!exists){
      savedColors.unshift(key);write(paletteKey,savedColors);
    }
    refreshPalette(key);
    colorStatus((exists?'已选用已有颜色 ':'已添加并选用 ')+code.value);
    return true;
  }
  dialog.addEventListener('change',e=>{
    if(e.target.name==='frame-color')previewColor(e.target.value);
  });
  $('frame-add-color').onclick=useColor;
  picker.oninput=()=>{
    code.value=picker.value.toUpperCase();colorChanged=true;colorStatus('点击「添加并选用」或按 Enter 保存颜色。');
  };
  code.oninput=()=>{
    const key=customFrameKey(code.value);
    if(key)picker.value=paintColor(key);
    colorChanged=!!code.value.trim();
    colorStatus('支持 #RGB 和 #RRGGBB，可省略 #。');
  };
  code.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();useColor();}};
  function edit(frame,isNew=false,parentId=null){
    editing={frame:{...frame},isNew,parentId,project:getProject()};
    $('frame-name').value=frame.name;
    const stored=read(paletteKey,[]);
    savedColors=[...new Set((Array.isArray(stored)?stored:[]).map(customFrameKey).filter(k=>k?.startsWith('#')))];
    refreshPalette(frame.color);
    $('frame-delete').hidden=isNew;$('frame-export').hidden=isNew;$('frame-error').textContent='';
    dialog.querySelector('.frame-help').open=false;
    dialog.showModal();dialog.scrollTop=0;$('frame-name').focus();$('frame-name').select();
  }
  dialog.querySelectorAll('[data-frame-cancel]').forEach(b=>b.onclick=()=>dialog.close());
  $('frame-form').onsubmit=async event=>{
    event.preventDefault();
    if(colorChanged&&!useColor())return;
    const context=editing,button=event.submitter||dialog.querySelector('[type=submit]');
    button.disabled=true;
    try{
      const f=validateFrame({...context.frame,name:$('frame-name').value,color:selectedKey()});
      if((context.isNew||f.color!==context.frame.color)&&reservedFor(f.color,getGlowColors())){
        throw Error('该颜色已用于卡片高光，请换一种颜色');
      }
      await api('frameUpsert',{...f,...(context.isNew?{geometry:getCards().filter(c=>!c.draft&&!c.loading&&!c.unavailable).map(({id,x,y})=>({id,x,y}))}:{}),...(context.isNew&&context.parentId?{parentFrameId:context.parentId}:{})},context.project);
      dialog.close();await refresh();
      if(getProject()===context.project){
        render();
        if(context.isNew){focus(active);scheduleFit(active);}
      }
    }catch(e){$('frame-error').textContent=e.message;}
    finally{button.disabled=false;}
  };
  $('frame-export').onclick=async()=>{const context=editing;if(!context||context.isNew)return;try{const data=await api('frameExport',{id:context.frame.id},context.project),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=url;a.download=context.frame.name.replace(/[<>:"/\\|?*]/g,'_')+'-地图.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){toast(e.message);}};
  $('frame-delete').onclick=async()=>{const context=editing;try{await api('frameDelete',{id:context.frame.id},context.project);dialog.close();await refresh();if(active===context.frame.id)focus(null);toast('区域框已移除，卡片和子框保留',async()=>{await api('frameUpsert',context.frame,context.project);await refresh();});}catch(e){$('frame-error').textContent=e.message;}};
  $('draw-frame').onclick=()=>{sync();setDrawing(!drawing);};
  layer.addEventListener('dblclick',e=>{const el=e.target.closest('[data-frame-move]');if(el){const f=frames().find(f=>f.id===el.dataset.frameMove);if(f)edit(f);e.stopPropagation();}});
  layer.addEventListener('click',e=>{const b=e.target.closest('[data-frame-edit]');if(b){const f=frames().find(f=>f.id===b.dataset.frameEdit);if(f)edit(f);}e.stopPropagation();});
  layer.addEventListener('keydown',e=>{const el=e.target.closest('[data-frame-move]');if(el&&['Enter',' '].includes(e.key)){e.preventDefault();focus(el.dataset.frameMove,{isolate:false});}});
  viewport.addEventListener('pointerdown',e=>{if(settling||isLayoutSaving()){e.preventDefault();e.stopImmediatePropagation();return;}sync();if(e.button!==0||e.target.closest('[data-frame-edit]'))return;const handle=e.target.closest('[data-frame-move],[data-frame-resize]');if(!drawing&&!handle)return;e.preventDefault();e.stopImmediatePropagation();endPush();const start=point(e),id=handle?.dataset.frameResize||handle?.dataset.frameMove,f=frames().find(f=>f.id===id);gesture={type:drawing?'draw':handle?.dataset.frameResize?'resize':'move',id,edge:handle?.dataset.frameEdge||'bottom-right',cards:getCards().map(c=>({...c})),frames:frames().map(f=>({...f})),start,drawParent:drawing?frames().filter(f=>!f.hidden&&start.x>f.x&&start.x<f.x+f.width&&start.y>f.y&&start.y<f.y+f.height).sort((a,b)=>a.width*a.height-b.width*b.height)[0]:null,rect:drawing?{x:start.x,y:start.y,width:0,height:0}:{...f},original:f?{...f}:null,screen:{x:e.clientX,y:e.clientY},pointerId:e.pointerId,moved:false,project:getProject()};viewport.setPointerCapture(e.pointerId);render();},true);
  viewport.addEventListener('pointermove',e=>{if(!gesture)return;e.preventDefault();e.stopImmediatePropagation();const g=gesture,p=point(e),dx=p.x-g.start.x,dy=p.y-g.start.y;if(!g.moved&&Math.hypot(e.clientX-g.screen.x,e.clientY-g.screen.y)<5)return;g.moved=true;if(g.type==='draw')g.rect={x:Math.min(g.start.x,p.x),y:Math.min(g.start.y,p.y),width:Math.abs(dx),height:Math.abs(dy)};else if(g.type==='resize')g.rect=resizeFrame(g.original,g.edge,dx,dy);else g.rect={...g.original,x:g.original.x+dx,y:g.original.y+dy};if(g.type==='draw')g.rect=constrainNewFrame(g.rect,g.drawParent);const el=layer.querySelector('[data-frame="'+(g.type==='draw'?'preview':g.id)+'"]');if(el){el.style.left=g.rect.x+'px';el.style.top=g.rect.y+'px';el.style.width=g.rect.width+'px';el.style.height=g.rect.height+'px';}if(g.type!=='draw'){g.group=g.type==='move'?translateFrameGroup(g.original,g.frames,g.cards,g.rect.x-g.original.x,g.rect.y-g.original.y):g.type==='resize'?resizeFrameFamily(g.original,g.frames,g.cards,g.rect):null;g.plan=planFrameLayout(g.frames,g.cards,g.group.frames,g.group.cards);if(g.type==='resize'){g.rect=g.plan.frames.find(f=>f.id===g.id)||{...g.original};}const direct=new Set((g.group?.cards||[]).map(c=>c.id));g.pushed=g.plan.cards.filter(c=>!direct.has(c.id));paintFrameChanges(g.type==='resize'&&!g.plan.frames.some(f=>f.id===g.id)?[...g.plan.frames,g.rect]:g.plan.frames,new Set((g.group?.frames||[g.rect]).map(f=>f.id)),g.frames);paintPush(g.pushed,g.cards);for(const c of g.group?.cards||[]){const node=document.querySelector('#cards [data-id="'+c.id+'"]');if(node){node.classList.remove('layout-yield');node.style.left=c.x+'px';node.style.top=c.y+'px';}}onPositions(g.plan.cards);labelHTML=null;layoutLabels();}},true);
  async function finish(e,cancel=false){if(!gesture)return;e?.preventDefault();e?.stopImmediatePropagation();const g=gesture;gesture=null;lastHTML='';if(viewport.hasPointerCapture(g.pointerId))viewport.releasePointerCapture(g.pointerId);settling=true;try{if(cancel||g.project!==getProject()){onPositions([]);endPush(true);render();await refresh();return;}
    if(g.type==='draw'){setDrawing(false);render();if(g.rect.width>=80&&g.rect.height>=60)edit({...g.rect,id:crypto.randomUUID(),name:'区域 '+(frames().filter(f=>!f.hidden).length+1),color:'blue'},true,g.drawParent?.id);else toast('区域太小，请拖出更大的矩形');}
    else if(g.moved){if(g.plan&&!g.plan.frames.length&&!g.plan.cards.length){endPush();render();return;}try{await api('layoutEdit',{...(g.plan?.cards.some(c=>c.draft)?{clientUndo:{draftId:g.cards.find(c=>c.draft).requestId,x:g.cards.find(c=>c.draft).x,y:g.cards.find(c=>c.draft).y}}:{}),frames:g.plan?.frames||[g.rect],positions:(g.plan?.cards||[]).filter(c=>!c.draft).map(c=>({id:c.threadId,turnId:c.turnId,x:c.x,y:c.y}))},g.project);if(g.plan)onCarryCommit(g.plan.cards);await refresh();await refresh();}catch(e){toast(e.message);endPush(true);await refresh();}onPositions([]);endPush();render();}else if(g.type==='move')focus(g.id,{isolate:false});}finally{settling=false;onSettled();}
  }
  viewport.addEventListener('pointerup',e=>{finish(e).catch(e=>toast(e.message));},true);viewport.addEventListener('pointercancel',e=>{finish(e,true);},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&(drawing||gesture)){e.preventDefault();e.stopImmediatePropagation();finish(null,true);setDrawing(false);}else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey&&!gesture&&!dialog.open&&!document.activeElement.matches('input,textarea,[contenteditable="true"]')){e.preventDefault();e.stopImmediatePropagation();api('layoutUndo',{},getProject()).then(result=>{onUndo(result);return refresh();}).catch(e=>toast(e.message));}else if(e.key.toLowerCase()==='r'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing&&!document.querySelector('dialog[open]')&&!document.activeElement.matches('input,textarea,[contenteditable="true"]')){e.preventDefault();setDrawing(!drawing);}},true);
  window.addEventListener('blur',()=>{finish(null,true);setDrawing(false);});
  function paintPush(next,originals){clearTimeout(motionTimer);const targets=new Map(next.map(c=>[c.id,c]));for(const [id,v] of pushPreview)if(!targets.has(id))targets.set(id,v);for(const [id,c] of targets){const node=document.querySelector('#cards [data-id="'+id+'"]');if(!node)continue;if(!pushPreview.has(id))pushPreview.set(id,{...(originals.find(v=>v.id===id)||c)});node.classList.add('layout-yield');node.style.left=c.x+'px';node.style.top=c.y+'px';}}
  function endPush(cancel=false){if(cancel){paintPush([],[]);paintFrameChanges([]);}framePreview.clear();pushPreview.clear();previewBaseline=null;onPositions([]);clearTimeout(motionTimer);motionTimer=setTimeout(()=>document.querySelectorAll('.layout-yield').forEach(el=>el.classList.remove('layout-yield')),180);}
  function paintFrameChanges(changes,direct=new Set(),originals=frames()){const targets=new Map(changes.map(f=>[f.id,f]));for(const id of framePreview)if(!targets.has(id)){const f=originals.find(v=>v.id===id);if(f)targets.set(id,f);}for(const [id,f] of targets){const el=layer.querySelector('[data-frame="'+id+'"]');if(!el)continue;el.classList.toggle('frame-layout-yield',!direct.has(id));for(const k of ['x','y','width','height'])el.style[{x:'left',y:'top',width:'width',height:'height'}[k]]=f[k]+'px';}framePreview=new Set(changes.map(f=>f.id));lastHTML='';labelHTML=null;}
  function beginPush(excludeId=null){endPush();previewBaseline={project:getProject(),excludeId,frames:frames().map(f=>({...f})),dragged:getCards().find(c=>c.id===excludeId)?{...getCards().find(c=>c.id===excludeId)}:null,cards:getCards().filter(c=>!c.draft&&c.id!==excludeId).map(c=>({...c,fusionCards:c.fusionCards?.map(v=>({...v}))}))};}
  function preview(changes,excludeId=null){if(!previewBaseline||previewBaseline.project!==getProject()||previewBaseline.excludeId!==excludeId)beginPush(excludeId);const originalCards=previewBaseline.cards,current=getCards().find(c=>c.id===excludeId),fitCards=previewBaseline.dragged&&current?[...originalCards,{...previewBaseline.dragged,framePath:entryPath(current,previewBaseline.frames)}]:originalCards,plan=layoutWithAutoFit(previewBaseline.frames,fitCards,changes,current?[current]:[],getAutoFit());paintPush(plan.cards.filter(c=>c.id!==excludeId),originalCards);paintFrameChanges(plan.frames,new Set(changes.map(f=>f.id)),previewBaseline.frames);onPositions(plan.cards);layoutLabels();return plan;}

  // A refresh, page load, project switch or draft close is never a shrink gesture.
  // Only an explicit request (or editing the affected frame) schedules a fit.
  function scheduleFit(target){
    sync();clearTimeout(fitTimer);
    if(!target||!getAutoFit()||!frames().length)return;
    const scope=getProject();
    fitTimer=setTimeout(async()=>{
      if(scope!==getProject()||gesture||settling||dialog.open||isLayoutSaving()||!getAutoFit())return;
      const currentProject=scope,geometry=getCards();
      const pending=geometry.filter(c=>c.loading||c.unavailable||c.pending);
      const ids=frames().filter(f=>!f.hidden&&(target===true||f.id===target)&&!pending.some(c=>cardInFrame(c,f))).map(f=>f.id);
      if(!ids.length)return;
      const changes=fitFrameContents(frames(),geometry,[],[],ids).filter(f=>ids.includes(f.id));
      if(!changes.length)return;
    const plan=planFrameLayout(frames(),geometry,changes);settling=true;try{await api('layoutEdit',{frames:plan.frames,positions:plan.cards.filter(c=>!c.draft).map(c=>({id:c.threadId,turnId:c.turnId,x:c.x,y:c.y}))},currentProject);if(currentProject===getProject())onCarryCommit(plan.cards);await refresh();await refresh();}catch(e){toast(e.message);}finally{settling=false;onSettled();}
   },300);
  }
  return {scheduleFit,render,current,clear,focus,layoutLabels,preview,beginPush,endPush,busy:()=>!!gesture||settling||dialog.open};
}
