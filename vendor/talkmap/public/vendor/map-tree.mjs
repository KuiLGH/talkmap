export function cardTime(card){const value=card.startedAt??card.createdAt;return typeof value==='number'&&Number.isFinite(value)?(value<1e12?value*1000:value):Date.parse(value)||null;}

// Each main continuation stays on its lane. Fork subtrees get contiguous lanes,
// so ordinary tree edges do not weave through another branch's descendants.
export function layoutConversationTree(items,edges=[],{gapX=72,gapY=56,mode='tree'}={}){
 if(!items.length)return {items:[],width:0,height:0};
 const byId=new Map(items.map(c=>[c.id,c])),index=new Map(items.map((c,i)=>[c.id,c.order??i])),compare=(a,b)=>(cardTime(a)??Infinity)-(cardTime(b)??Infinity)||index.get(a.id)-index.get(b.id)||a.id.localeCompare(b.id),priority=e=>e.kind==='next'?0:e.kind==='fork'?1:2;
 const incoming=new Map(items.map(c=>[c.id,[]]));for(const e of edges)if(['next','fork','file'].includes(e.kind)&&e.from!==e.to&&byId.has(e.from)&&byId.has(e.to))incoming.get(e.to).push(e);
 const parent=new Map(),children=new Map(items.map(c=>[c.id,[]]));
 for(const c of [...items].sort(compare)){const options=incoming.get(c.id).sort((a,b)=>priority(a)-priority(b)||compare(byId.get(a.from),byId.get(b.from)));for(const e of options){let ancestor=e.from,cycle=false;while(ancestor){if(ancestor===c.id){cycle=true;break;}ancestor=parent.get(ancestor)?.from;}if(!cycle){parent.set(c.id,e);children.get(e.from).push(e);break;}}}
 const roots=items.filter(c=>!parent.has(c.id)).sort(compare),primary=roots[0],main=[];let cursor=primary;
 while(cursor){main.push(cursor);const next=children.get(cursor.id).filter(e=>e.kind==='next').sort((a,b)=>compare(byId.get(a.to),byId.get(b.to)))[0];cursor=next?byId.get(next.to):null;}
 // These are placement hints only: never create a link between unrelated chats.
 for(const root of roots.slice(1)){const time=cardTime(root);let anchor=main[0];if(time!==null){const dated=main.filter(c=>cardTime(c)!==null);if(dated.length)anchor=dated.reduce((best,c)=>Math.abs(cardTime(c)-time)<Math.abs(cardTime(best)-time)?c:best,dated[0]);}children.get(anchor.id).push({from:anchor.id,to:root.id,kind:'independent'});}
 const row=new Map(),depth=new Map(),visited=new Set();let lastRow=0;
 function visit(c,lane,column){if(visited.has(c.id))return;visited.add(c.id);row.set(c.id,lane);depth.set(c.id,column);lastRow=Math.max(lastRow,lane);const all=children.get(c.id).sort((a,b)=>priority(a)-priority(b)||compare(byId.get(a.to),byId.get(b.to))),continuation=all.find(e=>e.kind==='next');if(continuation)visit(byId.get(continuation.to),lane,column+1);for(const e of all)if(e!==continuation)visit(byId.get(e.to),++lastRow,column+(e.kind==='independent'?0:1));}
 visit(primary,0,0);for(const c of [...items].sort(compare))if(!visited.has(c.id))visit(c,++lastRow,0);
 // Non-tree merge parents can still require an extra generation to the right.
 const dag=new Map(items.map(c=>[c.id,[]])),indegree=new Map(items.map(c=>[c.id,0])),seen=new Set();
 function add(e){if(!byId.has(e.from)||!byId.has(e.to)||e.from===e.to||seen.has(e.from+'|'+e.to))return;const pending=[e.to],visited=new Set();while(pending.length){const id=pending.pop();if(id===e.from)return;if(visited.has(id))continue;visited.add(id);pending.push(...dag.get(id).map(e=>e.to));}seen.add(e.from+'|'+e.to);dag.get(e.from).push(e);indegree.set(e.to,indegree.get(e.to)+1);}
 for(const e of parent.values())add(e);for(const list of children.values())for(const e of list)if(e.kind==='independent')add(e);for(const e of edges)if(['next','fork','file'].includes(e.kind))add(e);
 // Advance from the actual parent, not the widest unrelated item in its column.
 // A wide frame on another lane must not stretch a simple continuation's edge.
 const left=new Map(items.map(c=>[c.id,0])),queue=items.filter(c=>!indegree.get(c.id)).map(c=>c.id);for(let i=0;i<queue.length;i++)for(const e of dag.get(queue[i])){depth.set(e.to,Math.max(depth.get(e.to),depth.get(e.from)+(e.kind==='independent'?0:1)));left.set(e.to,Math.max(left.get(e.to),left.get(e.from)+(e.kind==='independent'?0:byId.get(e.from).width+gapX)));indegree.set(e.to,indegree.get(e.to)-1);if(!indegree.get(e.to))queue.push(e.to);}
 if(mode==='timeline'){const dated=[...items].sort(compare);let x=0;for(let i=0;i<dated.length;i++){const c=dated[i],prev=dated[i-1];if(prev){const delta=Math.max(0,(cardTime(c)||0)-(cardTime(prev)||0));x+=prev.width+gapX+Math.min(160,Math.log1p(delta/60000)*22);}left.set(c.id,x);}}
 const rows=[];for(const c of items)(rows[row.get(c.id)]??=[]).push(c);
 const placed=[],tops=new Map(),baselines=[],steps=[];for(let lane=0;lane<rows.length;lane++){const members=rows[lane]||[];steps[lane]=Math.max(0,...members.map(c=>c.rowStep??c.height));let baseline=Math.max(0,...members.map(c=>c.anchorY??c.height/2));if(lane)baseline=Math.max(baseline,baselines[lane-1]+steps[lane-1]/2+steps[lane]/2+gapY);
  // Only actual overlapping footprints require more vertical room. A tall frame
  // elsewhere on the main lane must not produce an empty column below a fork.
  for(const c of members){const x=left.get(c.id),anchor=c.anchorY??c.height/2;for(const p of placed)if(x<p.x+p.width+24&&x+c.width+24>p.x)baseline=Math.max(baseline,p.y+p.height+gapY+anchor);}
  baselines[lane]=baseline;for(const c of members){const y=baseline-(c.anchorY??c.height/2);tops.set(c.id,y);placed.push({...c,x:left.get(c.id),y});}
 }
 if(mode==='wrapped'){let y=0;for(const lane of rows){if(!lane)continue;const ordered=[...lane].sort((a,b)=>left.get(a.id)-left.get(b.id));let line=[],count=0;const flush=()=>{if(!line.length)return;let x=0;for(const c of line){left.set(c.id,x);tops.set(c.id,y);x+=c.width+gapX;}y+=Math.max(...line.map(c=>c.height))+gapY;line=[];count=0;};for(const c of ordered){const weight=Math.min(6,c.members?.length||1);if(count+weight>6)flush();line.push(c);count+=weight;}flush();}}
 return {items:items.map(c=>({...c,x:left.get(c.id),y:tops.get(c.id),column:depth.get(c.id),lane:row.get(c.id)})),width:Math.max(...items.map(c=>left.get(c.id)+c.width)),height:Math.max(...items.map(c=>tops.get(c.id)+c.height))};
}
