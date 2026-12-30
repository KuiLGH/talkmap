import {chronological} from '../map-model.mjs';

const clamp=(x,min=0,max=1)=>Math.max(min,Math.min(max,x));
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const byId=id=>document.getElementById(id);
const random=Math.random;
const svgNS='http://www.w3.org/2000/svg';

// Scope is supplied by archivePlan. Only native routes impose dependencies;
// hand-drawn links can point both ways or form cycles.
export function archiveOrder(cards,edges){
  const ordered=chronological(cards).reverse();
  const parents=new Map(ordered.map(c=>[c.id,[]]));
  const children=new Map(ordered.map(c=>[c.id,0]));
  for(const {kind,from,to} of edges){
    if(!['fork','next'].includes(kind)||!parents.has(from)||!parents.has(to))continue;
    parents.get(to).push(from);
    children.set(from,children.get(from)+1);
  }
  const ready=ordered.filter(c=>!children.get(c.id)).map(c=>c.id);
  const rank=new Map(ordered.map((c,i)=>[c.id,i])),result=[];
  for(const id of ready){
    result.push(id);
    for(const p of parents.get(id)){
      children.set(p,children.get(p)-1);
      if(children.get(p)===0){
        let i=ready.length;
        while(i>result.length&&rank.get(ready[i-1])>rank.get(p))i--;
        ready.splice(i,0,p);
      }
    }
  }
  // A legacy fusion can collapse two paths into a cycle. Still finish once.
  if(result.length<ordered.length){
    const done=new Set(result);
    for(const c of ordered)if(!done.has(c.id))result.push(c.id);
  }
  return result;
}

export function archiveTiming(count){
  const total=count<=1?740:count<=3?740+(count-1)*370:count<=5?1500+(count-3)*230:
    count<=10?2000+(count-5)*100:Math.min(3000,2500+(count-10)*50);
  const step=(total-740)/Math.max(1,count-1);
  return {total,step,breakup:count<=1?310:clamp(step*.82,155,310)};
}

const intersects=(r,area)=>r.right>area.left&&r.left<area.right&&r.bottom>area.top&&r.top<area.bottom;
function position(el,rect){
  Object.assign(el.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
}
function cardBounds(el){
  const body=el.getBoundingClientRect();
  const parts=[body,...[...el.querySelectorAll('.card-head,.main-followup')].map(e=>e.getBoundingClientRect()).filter(r=>r.width)];
  const left=Math.min(...parts.map(r=>r.left))-3,top=Math.min(...parts.map(r=>r.top))-3;
  const right=Math.max(...parts.map(r=>r.right))+3,bottom=Math.max(...parts.map(r=>r.bottom))+3;
  return {body,left,top,right,bottom,width:right-left,height:bottom-top};
}

function tremble(el,zoom){
  const angle=.25+random()*.2,x=(.4+random()*.4)/zoom,y=(.3+random()*.3)/zoom;
  const duration=320+random()*130;
  const frames=[[1,-.6,-1],[-.14,1,.1],[-1,.45,1],[.1,-1,.2],[1,-.6,-1]]
    .map(([a,b,c])=>({transform:'translate('+x*b+'px,'+y*c+'px) rotate('+angle*a+'deg)',easing:'ease-in-out'}));
  return el.animate(frames,{duration,iterations:Infinity,delay:-random()*duration,composite:'add'});
}

// Capture only the exposed map, after the bar and motion have settled. No
// conversation data is serialized to disk. Browser-only sessions can still wipe.
async function readPixels(area){
  const capture=window.talkmapDesktop?.archiveSnapshot;
  if(!capture)return null;
  const result=await capture({x:area.left,y:area.top,w:area.width,h:area.height});
  if(!result?.png)return null;
  const image=await createImageBitmap(new Blob([result.png],{type:'image/png'}));
  try{
    const {width,height}=image;
    const buffer=new OffscreenCanvas(width,height),ctx=buffer.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    const {data}=ctx.getImageData(0,0,width,height);
    buffer.width=buffer.height=1;
    return {data,width,height,area:result.area};
  }finally{image.close();}
}

// Each irregular row has its own phase, shared by the clipping edge and the
// exact sample release time. This keeps the dust attached to the moving front.
function prepareCard(item,pixels,area,zoom,density){
  const {box,forward}=item,{left,top,width,height,body}=box;
  const seed=random()*27,band=Math.min(width*.17,32);
  const rows=Math.ceil(height/2);
  const noise=Array.from({length:rows+1},(_,i)=>band*(.44*Math.sin(seed+i*.09)+
    .23*Math.sin(i*.28+seed*2)+.15*Math.cos(i*.65)+.32*(random()-.5)));
  const fringe=pixels?Math.min(density<3500?22:52,width*.24):0;
  const span=width+2*band+fringe;
  const clip=[];
  const local=(x,y)=>((left-body.left+x)/zoom).toFixed(2)+'px '+((top-body.top+y)/zoom).toFixed(2)+'px';
  const anchor=forward?width:0;
  item.wipe=progress=>{
    if(progress>=1){item.el.style.visibility='hidden';return;}
    clip.length=0;
    clip.push(local(anchor,0));
    for(let i=0;i<=rows;i++){
      const v=clamp(progress*span-band+noise[i],0,width);
      clip.push(local(forward?v:width-v,i*height/rows));
    }
    clip.push(local(anchor,height));
    item.el.style.clipPath='polygon('+clip.join(',')+')';
  };
  const dust=item.dust=[];
  if(!pixels)return;
  const {data,width:w,height:h,area:src}=pixels;
  // A narrow raster strip follows the wave. Pixels first lose neighbours,
  // then break free into the slower drifting field. Its cost is independent
  // of card width, even when zoomed in.
  const feather=fringe,stripWidth=Math.ceil(2*band+feather+6);
  const y0=Math.max(0,Math.ceil(area.top-top)),y1=Math.min(height,area.bottom-top);
  if(y1>y0){
    const strip=new OffscreenCanvas(stripWidth,Math.ceil(y1-y0));
    const brush=strip.getContext('2d'),frame=brush.createImageData(strip.width,strip.height);
    const rgba=new Uint32Array(frame.data.buffer),input=new Uint32Array(data.buffer,data.byteOffset,data.length/4);
    const grain=Float32Array.from({length:4096},random);
    item.fray=(ctx,progress)=>{
      const travel=progress*span-band;
      const start=Math.floor((forward?travel-feather:width-travel)-band)-2;
      rgba.fill(0);
      for(let y=0;y<strip.height;y++){
        const py=top+y0+y;
        if(py<body.top||py>body.bottom)continue;
        const sy=clamp(Math.floor((py-src.y)*h/src.height),0,h-1);
        const front=travel+noise[Math.round((y+y0)*rows/height)];
        const edge=forward?front:width-front;
        const lo=Math.max(0,Math.floor((forward?edge-feather:edge)-start)-1);
        const hi=Math.min(strip.width,Math.ceil((forward?edge:edge+feather)-start)+1);
        for(let x=lo;x<hi;x++){
          const px=left+start+x;
          if(px<body.left+1||px>=body.right-1||px<area.left||px>=area.right)continue;
          const age=clamp((forward?edge-start-x:start+x-edge)/feather);
          const g=grain[((start+x)*137+y*7919)&4095];
          if(g<age*(1.78-.78*age))continue;
          const sx=clamp(Math.floor((px-src.x)*w/src.width),0,w-1);
          const dx=Math.round(5*age*g),dy=Math.round(3*age);
          if(y>=dy&&x+dx<strip.width)rgba[(y-dy)*strip.width+x+dx]=input[sy*w+sx];
        }
      }
      brush.putImageData(frame,0,0);
      ctx.drawImage(strip,Math.round(left+start-area.left),Math.round(top+y0-area.top));
    };
  }
  const startX=Math.max(left,area.left),endX=Math.min(box.right,area.right);
  const startY=Math.max(top,area.top),endY=Math.min(box.bottom,area.bottom);
  const stride=Math.max(1,Math.sqrt((endX-startX)*(endY-startY)/density));
  for(let y=startY;y<endY;y+=stride){
    for(let x=startX;x<endX;x+=stride){
      const px=x+random()*stride,py=y+random()*stride;
      if(px>=endX||py>=endY)continue;
      const ix=clamp(Math.floor((px-src.x)*w/src.width),0,w-1),iy=clamp(Math.floor((py-src.y)*h/src.height),0,h-1);
      const i=(iy*w+ix)*4;
      const r=data[i],g=data[i+1],b=data[i+2];
      // Preserve high-contrast glyphs, borders and icons. Thin flat surfaces
      // and skip the unpainted gaps around the title and follow-up control.
      const j=i+(ix+2<w?8:0);
      const detail=Math.abs(r-data[j])+Math.abs(g-data[j+1])+Math.abs(b-data[j+2])>38;
      const outside=px<body.left||px>body.right||py<body.top||py>body.bottom;
      if(!detail&&(outside||random()<.32))continue;
      const offset=noise[Math.round((py-top)*rows/height)];
      const release=clamp(((forward?px-left:box.right-px)+band-offset+fringe*.38)/span+(random()-.55)*.08);
      dust.push({x:px-area.left,y:py-area.top,release,color:'#'+((1<<24)+(r<<16)+(g<<8)+b).toString(16).slice(1),
        vx:18+47*random(),vy:12+33*random(),phase:seed+py*.035+px*.011,spin:random()*6,
        size:random()<.025?2+random()*.65:.62+1.17*random(),alpha:detail?.98:.52+random()*.4,
        life:350+random()*230});
    }
  }
}

function drift(ctx,item,time,breakup,skip){
  const limit=740;
  for(let i=0;i<item.dust.length;i+=skip){
    const p=item.dust[i],born=p.release*breakup;
    const age=(time-born)/Math.min(limit-born,p.life);
    if(age<0||age>=1)continue;
    const sweep=age*(.63+.37*age),curl=age*6,phase=p.phase+age*4;
    const x=p.x+sweep*p.vx+curl*(Math.sin(phase)+Math.cos(p.spin+age*5));
    const y=p.y-sweep*p.vy+curl*(Math.cos(phase*.83)+Math.sin(p.spin));
    const size=p.size*(1-age*.62);
    ctx.globalAlpha=p.alpha*(1-age)*(1-age*age);
    ctx.fillStyle=p.color;
    ctx.fillRect(x-size*.5,y-size*.5,size,size*(.92+.18*Math.cos(age*6+p.spin)));
  }
  ctx.globalAlpha=1;
}

// A separate SVG preserves route classes, dashes and the world's transform.
// Only the mask changes; the original path stays available to the renderer.
function prepareLink(link,times,area){
  const {path,edge}=link;
  const a=times.get(edge.from)??Infinity,b=times.get(edge.to)??Infinity;
  const reverse=b<=a,first=Math.min(a,b),last=Math.max(a,b);
  const duration=Number.isFinite(last)?last-first:420;
  const end=first+duration,start=first+Math.min(220,duration*.52);
  const len=path.getTotalLength(),ctm=path.getScreenCTM();
  const style=getComputedStyle(path),color=style.stroke;
  const rect=path.getBBox();
  const mask=document.createElementNS(svgNS,'mask');
  mask.id='archive-mask-'+link.index;
  mask.setAttribute('maskUnits','userSpaceOnUse');
  for(const [name,value] of Object.entries({x:rect.x-16,y:rect.y-16,width:rect.width+32,height:rect.height+32}))mask.setAttribute(name,value);
  const brush=document.createElementNS(svgNS,'path');
  brush.setAttribute('d',path.getAttribute('d'));
  brush.setAttribute('style','stroke:white;stroke-width:'+Math.max(12,parseFloat(style.strokeWidth)*2)+';fill:none');
  brush.setAttribute('stroke-dasharray',len+' '+len);
  mask.append(brush);path.parentNode.append(mask);
  path.setAttribute('mask','url(#'+mask.id+')');
  const point=f=>{
    const at=path.getPointAtLength((reverse?1-f:f)*len).matrixTransform(ctm);
    return [at.x-area.left,at.y-area.top];
  };
  const trail=[];
  return (ctx,t)=>{
    if(t<start||!len)return;
    if(t>end+165){if(!path.style.visibility)path.style.visibility='hidden';return;}
    const u=clamp((t-start)/Math.max(1,end-start)),f=u*u*(3-2*u);
    brush.setAttribute('stroke-dashoffset',String((reverse?1:-1)*f*len));
    if(u===1)path.style.visibility='hidden';
    const [x,y]=point(f);
    ctx.fillStyle=color;
    if(u<1){
      trail.push({x,y,t});
      ctx.globalAlpha=.22;ctx.beginPath();ctx.arc(x,y,4,0,Math.PI*2);ctx.fill();
      ctx.globalAlpha=.95;ctx.beginPath();ctx.arc(x,y,1.8,0,Math.PI*2);ctx.fill();
    }else if(!Number.isFinite(last)&&t<end+160){
      const v=(t-end)/160;
      ctx.globalAlpha=.34*(1-v);ctx.beginPath();ctx.arc(x,y,3+6*v,0,Math.PI*2);ctx.fill();
    }
    while(trail.length&&trail[0].t<t-135)trail.shift();
    for(const dot of trail){
      const age=(t-dot.t)/135;
      ctx.globalAlpha=.72*(1-age);
      ctx.fillRect(dot.x+age*4,dot.y-age*6,1.3,1.3);
      ctx.fillRect(dot.x-age*2,dot.y+age*3,.85,.85);
    }
    ctx.globalAlpha=1;
  };
}

function playFrames(duration,draw){
  return new Promise((resolve,reject)=>{
    let raf,start,previous=0,slow=0;
    function stop(error){
      cancelAnimationFrame(raf);clearTimeout(timer);
      if(error)reject(error);else resolve();
    }
    const timer=setTimeout(()=>stop(),duration+200);
    function frame(now){
      try{
        start??=now;
        const t=now-start;
        if(t>=duration||document.hidden)return stop();
        if(t-previous>32)slow++;
        previous=t;
        draw(t,slow>=4?2:1);
        raf=requestAnimationFrame(frame);
      }catch(e){stop(e);}
    }
    raf=requestAnimationFrame(frame);
  });
}

async function dissolve(dialog,items,links,order,area,zoom,pixels){
  const canvas=document.createElement('canvas');
  canvas.className='archive-dust';
  const ratio=Math.min(devicePixelRatio,2,Math.sqrt(3500000/(area.width*area.height)));
  canvas.width=Math.ceil(area.width*ratio);canvas.height=Math.ceil(area.height*ratio);
  const ctx=canvas.getContext('2d');
  ctx.scale(ratio,ratio);position(canvas,area);dialog.append(canvas);
  const {total,step,breakup}=archiveTiming(order.length);
  const times=new Map(order.map((id,i)=>[id,i*step]));
  const paths=links.map(link=>prepareLink(link,times,area));
  const density=clamp(31000/Math.ceil(640/Math.max(1,step||740)),1100,19000);
  const list=items.map(item=>{
    const time=times.get(item.id);
    const earlier=links.find(l=>l.edge.to===item.id&&(!times.has(l.edge.from)||times.get(l.edge.from)>time));
    item.forward=!earlier&&links.some(l=>l.edge.from===item.id&&!times.has(l.edge.to));
    return Object.assign(item,{time});
  });
  try{
    // Prepare the first visible card before starting the clock. A slow
    // readback must not consume the first part of the dissolve.
    for(const item of list)if(item.time===0)prepareCard(item,pixels,area,zoom,density);
    await playFrames(total,(t,skip)=>{
      ctx.clearRect(0,0,area.width,area.height);
      for(const item of list){
        const elapsed=t-item.time;
        if(elapsed< -60||item.done)continue;
        if(!item.dust)prepareCard(item,pixels,area,zoom,density);
        if(elapsed<0)continue;
        if(!item.gone){
          item.wipe(elapsed/breakup);
          item.gone=elapsed>=breakup;
          if(!item.gone)item.fray?.(ctx,elapsed/breakup);
          else item.fray=null;
        }
        if(elapsed>=740){item.dust.length=0;item.done=true;continue;}
        drift(ctx,item,elapsed,breakup,skip);
      }
      for(const draw of paths)draw(ctx,t);
    });
  }finally{canvas.remove();canvas.width=canvas.height=1;}
}

export function archivePreview({graph,ids,view,zoom,count,chats,resource,quiet}){
  const dialog=byId('archive-dialog'),aperture=dialog.querySelector('.archive-aperture');
  const confirm=byId('archive-confirm'),cancel=byId('archive-cancel');
  const area=new DOMRect(view.start,view.vp.top,view.width,view.vp.height);
  const events=new AbortController(),options={signal:events.signal};
  const scrim=document.createElement('div'),svg=document.createElementNS(svgNS,'svg');
  const animations=[],targets=[],items=[],originals=[],links=[];
  let resolve,changed=false;
  const decision=new Promise(r=>{resolve=r;});
  function choose(yes){
    if(dialog.dataset.phase!=='preview')return;
    dialog.dataset.phase=yes?'confirming':'restoring';
    confirm.disabled=cancel.disabled=true;
    for(const a of animations){
      if(yes)a.cancel();
      else{
        // Blend the current pose back to rest without changing the stored position.
        const el=a.effect.target,pose=getComputedStyle(el).transform;
        a.cancel();
        el.animate([{transform:pose},{transform:getComputedStyle(el).transform}],{duration:130,easing:'ease-out'});
      }
    }
    resolve(yes);
  }
  function destroy(){
    events.abort();
    for(const a of animations)a.cancel();
    for(const el of targets){el.removeAttribute('data-archiving');el.style.removeProperty('visibility');el.style.removeProperty('clip-path');}
    for(const path of originals)path.removeAttribute('data-archiving');
    svg.remove();scrim.remove();aperture.classList.remove('is-on');
    dialog.querySelector('.archive-dust')?.remove();
    dialog.close();dialog.removeAttribute('data-phase');
    confirm.disabled=cancel.disabled=false;
  }
  try{
    const world=byId('world'),origin=world.getBoundingClientRect();
    scrim.className='archive-scrim'+(quiet?' quiet':'');
    position(scrim,{left:(view.vp.left-origin.left)/zoom,top:(area.top-origin.top)/zoom,width:view.vp.width/zoom,height:area.height/zoom});
    svg.classList.add('archive-links');
    world.append(scrim,svg);
    for(const el of byId('cards').children){
      if(!ids.has(el.dataset.id))continue;
      targets.push(el);el.setAttribute('data-archiving','');
    }
    for(const el of targets){
      const box=cardBounds(el);
      if(intersects(box,area))items.push({id:el.dataset.id,el,box});
    }
    const active=new Set(items.map(item=>item.id));
    const edges=byId('edges').children;
    graph.edges.forEach((edge,index)=>{
      if(!ids.has(edge.from)&&!ids.has(edge.to))return;
      const original=edges[index];
      if(!original||!intersects(original.getBoundingClientRect(),area))return;
      const path=original.cloneNode(true);
      svg.append(path);originals.push(original);original.setAttribute('data-archiving','');
      links.push({path,index,edge});
      if(ids.has(edge.from))active.add(edge.from);
      if(ids.has(edge.to))active.add(edge.to);
    });
    const order=archiveOrder(graph.cards.filter(c=>ids.has(c.id)),graph.edges).filter(id=>active.has(id));
    position(aperture,area);
    dialog.classList.toggle('quiet',quiet);
    byId('archive-description').textContent=resource?'即将归档这张资料卡片':'即将归档 '+count+' 张卡片';
    byId('archive-hint').textContent=(resource?'':chats>1?'含 '+(chats-1)+' 条分支，同步归档到 Codex · ':'同步归档整条 Codex 对话 · ')+'可随时恢复';
    dialog.style.setProperty('--bottom',Math.max(12,innerHeight-area.bottom+24)+'px');
    dialog.showModal();
    const half=dialog.querySelector('.archive-bar').offsetWidth/2+10;
    dialog.style.setProperty('--center',clamp(area.left+area.width/2,half,innerWidth-half)+'px');
    dialog.dataset.phase='preview';scrim.classList.add('is-on');aperture.classList.add('is-on');
    if(!quiet)for(const item of items)animations.push(tremble(item.el,zoom));
    confirm.addEventListener('click',()=>choose(true),options);
    cancel.addEventListener('click',()=>choose(false),options);
    dialog.addEventListener('click',e=>{
      if(e.target===dialog&&!items.some(({box:r})=>e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom))choose(false);
    },options);
    dialog.addEventListener('cancel',e=>{e.preventDefault();choose(false);},options);
    dialog.addEventListener('close',()=>{if(!dialog.open)choose(false);},options);
    window.addEventListener('keydown',e=>{
      e.stopImmediatePropagation();
      if(e.key==='Escape'){e.preventDefault();choose(false);}
    },{...options,capture:true});
    window.addEventListener('resize',()=>{changed=true;choose(false);},options);
    return {
      decision,
      async capture(){
        if(quiet||!order.length||document.hidden)return null;
        await wait(185);
        if(changed)return null;
        let timer;
        try{return await Promise.race([readPixels(area),new Promise(r=>{timer=setTimeout(()=>r(null),800);})]);}
        catch{return null;}finally{clearTimeout(timer);}
      },
      async play(pixels){
        dialog.dataset.phase='dissolving';
        if(!quiet&&!changed&&!document.hidden&&order.length){
          await dissolve(dialog,items,links,order,area,zoom,pixels);
        }
      },
      async restore(){
        dialog.dataset.phase='restoring';
        scrim.classList.remove('is-on');aperture.classList.remove('is-on');
        if(!quiet)await wait(270);
      },
      destroy
    };
  }catch(e){destroy();throw e;}
}

