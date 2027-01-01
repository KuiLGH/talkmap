import {frameAt,frameHex,frameHierarchy} from './map-frames.mjs';

// The map derives parentage from strict rectangle containment. Never trust
// imported parentId chains, names or a stale card.framePath as ownership.
export function savedTree(board,cards,entries){
  const frames=Array.isArray(board.frames)?board.frames:[];
  const counts=new Map();
  for(const f of frames)if(f&&!f.hidden&&typeof f.id==='string'&&f.id.trim())
    counts.set(f.id,(counts.get(f.id)||0)+1);
  const visible=frames.filter(f=>f&&!f.hidden&&counts.get(f.id)===1&&
    [f.x,f.y,f.width,f.height,f.width*f.height].every(Number.isFinite)&&f.width>0&&f.height>0);
  const groups=new Map(),roots=[],loose=[],owner=new Map();
  if(entries.length){
    for(const f of frameHierarchy(visible)){
      const parent=groups.get(f.parentId);
      const group={id:f.id,name:typeof f.name==='string'&&f.name.trim()?f.name:'未命名框',
        color:frameHex(f.color)||frameHex('gray'),depth:f.depth,parent,count:0,children:[]};
      groups.set(f.id,group);
    }
  }
  const byId=new Map(cards.map(c=>[c.id,c]));
  for(const e of entries){
    if(owner.has(e.id))continue;
    const view=board.cardViews?.[e.id],position=byId.get(e.id)??view;
    const id=view&&Object.hasOwn(view,'frameId')?view.frameId:
      position&&Number.isFinite(position.x)&&Number.isFinite(position.y)?frameAt(position,visible):null;
    const group=groups.get(id);
    owner.set(e.id,group?.id??null);
    if(!group){loose.push(e.id);continue;}
    // Parents are already built in map order. Attach only paths with a hit.
    for(let g=group;g;g=g.parent){
      if(!g.count)(g.parent?.children??roots).push(g);
      g.count++;
    }
  }
  const active=[...groups.values()].filter(g=>g.count);
  // A parent may move or change colour even when all direct owners stay put.
  const signature=active.map(g=>[g.id,g.parent?.id,g.name,g.color]);
  for(const g of active)delete g.parent;
  return {roots,loose,owner,signature};
}

export function savedLinks(entry){
  const links=entry.links.slice();
  for(const mark of entry.excerpts){
    if(mark.hasNote)continue;
    const label=mark.caption||mark.quote;
    if(label)links.push({...mark,label});
  }
  return links;
}
