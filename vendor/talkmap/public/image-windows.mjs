// Non-modal image viewers: one decoded image per window. Neighbours are URLs only.
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const glyphs={
  picture:'<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.6"/><path d="m3.5 17 4-4 3.5 3.5 5.5-6 4.5 5"/>',
  dock:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16M6 12h6m-3-3 3 3-3 3"/>',
  park:'<path d="M4 5h16M12 20V9m-5 5 5-5 5 5"/>',
  expand:'<path d="M4 10V4h6m4 0h6v6M4 14v6h6m4 0h6v-6"/>',
  restore:'<path d="M10 4v6H4m16 0h-6V4M4 14h6v6m4 0v-6h6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  prev:'<path d="m14.5 5-7 7 7 7"/>',next:'<path d="m9.5 5 7 7-7 7"/>',
  minus:'<path d="M5 12h14"/>',plus:'<path d="M5 12h14M12 5v14"/>',
  fit:'<rect x="6.5" y="8.5" width="11" height="7" rx="1"/><path d="M3 8V5h4m10 0h4v3M3 16v3h4m10 0h4v-3"/>',
  rotate:'<path d="M6 7a8 8 0 1 1-1.6 8M6 2v5h5"/><rect x="9" y="9" width="6" height="6" rx="1" transform="rotate(45 12 12)"/>',
  tone:'<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="currentColor" stroke="none"/>',
  resize:'<path d="m6 19 13-13m-5 13 5-5"/>'
};
const icon=name=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+'</svg>';
const button=(key,label,text='',shortcut='')=>'<button type="button" data-photo="'+key+'" aria-label="'+label+'" title="'+label+(shortcut?' · '+shortcut:'')+'">'+(glyphs[key]?icon(key):'')+(text?'<span>'+text+'</span>':'')+'</button>';

function markup(){
  return `<header class="photo-head">
    <div class="photo-symbol">${icon('picture')}</div>
    <div class="photo-caption"><strong></strong><small></small></div>
    <div class="photo-pages" role="group" aria-label="本轮图片">
      ${button('prev','上一张','','←')}<output></output>${button('next','下一张','','→')}
    </div>
    ${button('dock','移入右侧抽屉','移入抽屉')}
    ${button('park','移至顶栏','移至顶栏')}
    <i class="photo-rule"></i>
    ${button('expand','最大化预览','','F')}${button('close','关闭预览','','Esc')}
  </header>
  <div class="image-window-body" tabindex="0" aria-label="图片浏览区，滚轮缩放，双击切换大小，放大后拖动查看">
    <div class="photo-state" role="status"><span></span>${button('retry','重新加载','重新加载')}</div>
  </div>
  <div class="image-window-controls" role="toolbar" aria-label="图片工具">
    <div class="photo-modes">${button('fit','适应窗口','适应','0')}${button('actual','原始尺寸','1:1','1')}</div>
    <div class="photo-zoom">${button('minus','缩小','','−')}<output aria-label="缩放比例"></output>${button('plus','放大','','+')}</div>
    <div class="photo-actions">${button('rotate','顺时针旋转 90°','','R')}${button('tone','切换图片底色')}</div>
  </div>
  <div class="photo-drop-hint" hidden>${icon('dock')}松开移入右侧抽屉</div>
  <div data-edge="right"></div><div data-edge="bottom"></div><div data-edge="corner" title="拖动调整窗口大小">${icon('resize')}</div>`;
}

// A fit is recomputed after window resize or rotation. Manual zoom stays at the
// selected pixel ratio and preserves the point beneath the cursor.
export function imageView(width,height,viewWidth,viewHeight,turns=0){
  const [w,h]=turns%2?[height,width]:[width,height];
  const fit=Math.min(Math.max(1,viewWidth-24)/w,Math.max(1,viewHeight-24)/h,2);
  const minimum=Math.min(fit,.05),maximum=Math.max(8,fit*8);
  function constrain(scale,x,y){
    const limitX=Math.max(0,(w*scale-viewWidth)/2),limitY=Math.max(0,(h*scale-viewHeight)/2);
    return {scale,x:clamp(x,-limitX,limitX),y:clamp(y,-limitY,limitY),canPan:limitX>0||limitY>0};
  }
  function zoom(view,target,px=0,py=0){
    const scale=clamp(target,minimum,maximum),factor=scale/view.scale;
    return constrain(scale,px+(view.x-px)*factor,py+(view.y-py)*factor);
  }
  return {fit,minimum,maximum,constrain,zoom};
}

function gallery(source,safeImage){
  const element=typeof source==='string'?null:source;
  const current=safeImage(element?element.getAttribute('src'):source);
  if(!current)return null;
  const scope=element?.closest('.turn-detail,[data-reader-root],.card-body');
  const images=new Map();
  for(const node of scope?.querySelectorAll('img[data-zoom-image]')||[element]){
    const url=safeImage(node?node.getAttribute('src'):current);
    if(!url||images.has(url))continue;
    const alt=(node?.alt||node?.title||'').trim().replace(/\s+/g,' ');
    const title=!alt||/^(聊天图片|图片|image|codex-clipboard-[\da-f-]+\.png)$/i.test(alt)?'图片预览':alt;
    images.set(url,{url,title});
  }
  if(!images.has(current))images.set(current,{url:current,title:'图片预览'});
  const items=[...images.values()];
  return {items,index:items.findIndex(item=>item.url===current)};
}

export function setupImageWindows({safeImage,onDock}){
  const windows=new Set();
  let top=100;
  function open(source){
    const collection=gallery(source,safeImage);
    if(!collection)return;
    const {items}=collection;
    let index=collection.index;
    const opener=document.activeElement;
    const win=document.createElement('section');
    win.className='image-window';
    win.setAttribute('role','dialog');
    win.setAttribute('aria-label','图片浮窗');
    win.tabIndex=-1;
    win.innerHTML=markup();
    const $=selector=>win.querySelector(selector),control=name=>$('[data-photo="'+name+'"]');
    const head=$('.photo-head'),body=$('.image-window-body'),foot=$('.image-window-controls');
    const title=$('.photo-caption strong'),dimensions=$('.photo-caption small'),state=$('.photo-state'),hint=$('.photo-drop-hint');
    const zoomLabel=$('.photo-zoom output'),page=$('.photo-pages output');
    const stagger=(windows.size%5)*22;
    let picture=null,view=null,geometry=null,turns=0,mode='fit',restore=null;
    let gesture=null,initial=true,raf=0,disposed=false;
    const events=new AbortController();
    const frameTop=()=>parseFloat(getComputedStyle(document.body).getPropertyValue('--desktop-titlebar-height'))||0;
    const bounds=()=>{
      const top=frameTop()+8;
      return {left:8,top,width:innerWidth-16,height:innerHeight-top-8};
    };
    function place(rect,b=bounds()){
      const width=clamp(rect.width,Math.min(320,b.width),b.width),height=clamp(rect.height,Math.min(240,b.height),b.height);
      Object.assign(win.style,{width:width+'px',height:height+'px',
        left:clamp(rect.left,b.left,innerWidth-width-8)+'px',top:clamp(rect.top,b.top,innerHeight-height-8)+'px'});
    }
    function autoSize(w,h){
      const b=bounds(),chrome=head.offsetHeight+foot.offsetHeight+2;
      // Keep both the conversation and the project sidebar accessible when there is room.
      const area=document.getElementById('viewport')?.getBoundingClientRect();
      const leftReader=document.getElementById('floating-reader')?.getBoundingClientRect().right||0;
      const rightReader=document.getElementById('detail-deck')?.getBoundingClientRect().left||innerWidth;
      let x0=Math.max(area?.left||0,leftReader),x1=rightReader;
      if(x1-x0<480)x0=leftReader;
      if(x1-x0<480){
        x0=source?.closest?.('#floating-reader')?leftReader:0;
        x1=x0?innerWidth:rightReader;
      }
      if(x1-x0<480){x0=0;x1=innerWidth;}
      const maxW=Math.min(840,x1-x0-40,b.width*.84);
      const maxH=Math.min(800,b.height*.85);
      const ratio=Math.min((maxW-26)/w,(maxH-chrome-24)/h,Math.max(1,560/w));
      const width=Math.round(Math.min(maxW,Math.max(440,w*ratio+26)));
      const height=Math.round(Math.min(maxH,Math.max(300,h*ratio+chrome+24)));
      const y0=Math.max(b.top,area?.top||0);
      place({width,height,left:Math.min(x1-width-8,(x0+x1-width)/2+stagger),top:y0+(innerHeight-y0-height)/2+stagger});
    }
    function maximize(){
      initial=false;
      if(restore){place(restore);restore=null;}
      else {restore=win.getBoundingClientRect();place(bounds());}
      win.classList.toggle('photo-expanded',!!restore);
      const btn=control('expand'),label=restore?'恢复窗口':'最大化预览';
      btn.title=label+' · F';btn.setAttribute('aria-label',label);
      btn.innerHTML=icon(restore?'restore':'expand');
    }
    function positionImage(){
      picture.style.transform='translate(-50%, -50%) translate('+view.x+'px,'+view.y+'px) rotate('+turns*90+'deg) scale('+view.scale+')';
    }
    function draw(){
      if(!view||!picture)return;
      positionImage();
      body.dataset.pan=view.canPan?'yes':'no';
      const value=view.scale*100;
      zoomLabel.textContent=(value<10?+value.toFixed(1):Math.round(value))+'%';
      control('fit').setAttribute('aria-pressed',String(mode==='fit'));
      control('actual').setAttribute('aria-pressed',String(mode!=='fit'&&Math.abs(view.scale-1)<.001));
      control('minus').disabled=view.scale<=geometry.minimum+.000001;
      control('plus').disabled=view.scale>=geometry.maximum-.000001;
    }
    function measure(){
      if(!picture?.naturalWidth||disposed)return;
      geometry=imageView(picture.naturalWidth,picture.naturalHeight,body.clientWidth,body.clientHeight,turns);
      view=mode==='fit'||!view?geometry.constrain(geometry.fit,0,0):geometry.constrain(view.scale,view.x,view.y);
      draw();
    }
    function zoom(target,event){
      if(!view)return;
      const rect=body.getBoundingClientRect();
      const px=event?event.clientX-rect.left-rect.width/2:0,py=event?event.clientY-rect.top-rect.height/2:0;
      mode='manual';
      view=geometry.zoom(view,target,px,py);
      draw();
    }
    function fit(){mode='fit';measure();}
    function rotate(){
      if(!view)return;
      turns=(turns+1)%4;
      view={...view,x:-view.y,y:view.x};
      measure();
    }
    function discardPicture(){
      if(!picture)return;
      picture.onload=picture.onerror=null;
      picture.removeAttribute('src');
      picture.remove();
      picture=null;
    }
    function load(next){
      if(next<0||next>=items.length||disposed)return;
      index=next;
      const item=items[index];
      turns=0;mode='fit';view=geometry=null;
      discardPicture();
      body.dataset.pan='no';
      const img=picture=new Image();
      img.draggable=false;
      img.alt=item.title;
      img.decoding='async';
      img.referrerPolicy='no-referrer';
      title.textContent=title.title=item.title;
      dimensions.textContent='正在载入图片';
      state.hidden=false;state.querySelector('span').textContent='正在载入…';
      control('retry').hidden=true;
      zoomLabel.textContent='—';
      for(const btn of foot.querySelectorAll('button:not([data-photo="tone"])'))btn.disabled=true;
      $('.photo-pages').hidden=items.length<2;
      page.textContent=(index+1)+' / '+items.length;
      control('prev').disabled=index===0;
      control('next').disabled=index===items.length-1;
      img.onload=()=>{
        if(picture!==img||disposed)return;
        dimensions.textContent=img.naturalWidth+' × '+img.naturalHeight+' px';
        if(initial&&!restore){autoSize(img.naturalWidth,img.naturalHeight);initial=false;}
        state.hidden=true;
        for(const btn of foot.querySelectorAll('button'))btn.disabled=false;
        body.prepend(img);measure();
      };
      img.onerror=()=>{
        if(picture!==img||disposed)return;
        dimensions.textContent='图片不可用';
        state.querySelector('span').textContent='图片未能载入，请检查原文件或网络连接。';
        control('retry').hidden=false;
      };
      img.src=item.url;
    }

    const observer=new ResizeObserver(measure);
    function close(){
      if(disposed)return;
      disposed=true;
      const focused=win.contains(document.activeElement);
      observer.disconnect();
      events.abort();
      cancelAnimationFrame(raf);
      discardPicture();
      windows.delete(close);
      win.remove();
      if(focused&&opener?.isConnected)opener.focus({preventScroll:true});
    }
    function dock(park=false){
      const {url,title}=items[index];
      close();
      onDock(url,title,park);
    }
    function changeTone(){
      const dark=body.classList.contains('photo-dark')||(!body.classList.contains('photo-light')&&
        getComputedStyle(body).getPropertyValue('--photo-is-dark').trim()==='1');
      body.classList.toggle('photo-dark',!dark);
      body.classList.toggle('photo-light',dark);
    }
    const actions={
      close,dock:()=>dock(),park:()=>dock(true),expand:maximize,rotate,fit,tone:changeTone,
      prev:()=>load(index-1),next:()=>load(index+1),retry:()=>load(index),
      plus:()=>view&&zoom(view.scale*1.25),minus:()=>view&&zoom(view.scale/1.25),actual:()=>zoom(1)
    };
    win.addEventListener('click',e=>{
      const button=e.target.closest('[data-photo]');
      if(!button||button.disabled)return;
      actions[button.dataset.photo]();
      // The last gallery arrow becomes disabled. Keep Esc and the other arrow in this window.
      if(!disposed&&(button.disabled||button.hidden))win.focus({preventScroll:true});
    });
    win.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(e.altKey||e.ctrlKey||e.metaKey)return;
      const key={escape:'close',arrowleft:'prev',arrowright:'next','+':'plus','=':'plus','-':'minus','0':'fit','1':'actual',r:'rotate',f:'expand'}[e.key.toLowerCase()];
      if(!key)return;
      e.preventDefault();
      if(gesture){if(key==='close')endGesture();return;}
      if(!e.repeat||key==='plus'||key==='minus'){
        actions[key]();
        if(!disposed&&!win.contains(document.activeElement))win.focus({preventScroll:true});
      }
    });
    head.addEventListener('dblclick',e=>{if(!e.target.closest('button'))maximize();});
    body.addEventListener('dblclick',e=>{
      if(!view||e.target.closest('button'))return;
      if(mode==='fit')zoom(geometry.fit<.95?1:geometry.fit*2,e);
      else fit();
    });
    win.addEventListener('wheel',e=>{
      e.preventDefault();
      e.stopPropagation();
      if(gesture||!view||!body.contains(e.target))return;
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?body.clientHeight:1);
      zoom(view.scale*Math.exp(-clamp(delta,-240,240)*.002),e);
    },{passive:false});

    win.addEventListener('pointerdown',e=>{
      win.style.zIndex=++top;
      if(gesture||e.button!==0||e.target.closest('button'))return;
      win.focus({preventScroll:true});
      const edge=e.target.closest('[data-edge]')?.dataset.edge;
      const type=edge?'size':head.contains(e.target)&&!restore?'move':body.contains(e.target)&&view?.canPan?'pan':null;
      if(!type)return;
      e.preventDefault();
      // Keep clicks on the actual drag surface so double-clicks survive capture.
      const surface=type==='move'?head:type==='pan'?body:win;
      surface.setPointerCapture(e.pointerId);
      gesture={type,edge,surface,bounds:bounds(),id:e.pointerId,x:e.clientX,y:e.clientY,rect:win.getBoundingClientRect(),view};
      win.dataset.drag=type;
    });
    win.addEventListener('pointermove',e=>{
      const g=gesture;
      if(!g||e.pointerId!==g.id)return;
      const dx=e.clientX-g.x,dy=e.clientY-g.y,r=g.rect;
      if(g.type==='move'){
        if(!g.moved&&Math.hypot(dx,dy)<4)return;
        g.moved=true;initial=false;
        place({left:r.left+dx,top:r.top+dy,width:r.width,height:r.height},g.bounds);
        hint.hidden=e.clientX<innerWidth-70;
        win.classList.toggle('dock-ready',!hint.hidden);
      }else if(g.type==='size'){
        initial=false;
        place({left:r.left,top:r.top,
          width:Math.min(innerWidth-r.left-8,r.width+(g.edge==='bottom'?0:dx)),
          height:Math.min(innerHeight-r.top-8,r.height+(g.edge==='right'?0:dy))},g.bounds);
      }else if(g.type==='pan'&&view){
        view=geometry.constrain(g.view.scale,g.view.x+dx,g.view.y+dy);
        positionImage();
      }
    });
    function endGesture(e){
      if(!gesture||(e&&gesture.id!==e.pointerId))return;
      const {type,moved,surface,id}=gesture;
      gesture=null;
      if(surface.hasPointerCapture(id))surface.releasePointerCapture(id);
      delete win.dataset.drag;
      win.classList.remove('dock-ready');
      hint.hidden=true;
      if(type==='move'&&moved&&e?.type==='pointerup'&&e.clientX>=innerWidth-70)dock();
    }
    for(const name of ['pointerup','pointercancel','lostpointercapture'])win.addEventListener(name,endGesture);
    window.addEventListener('resize',()=>{
      cancelAnimationFrame(raf);
      raf=requestAnimationFrame(()=>place(restore?bounds():win.getBoundingClientRect()));
    },{signal:events.signal});

    windows.add(close);
    document.body.append(win);
    win.style.zIndex=++top;
    autoSize(680,406);
    observer.observe(body);
    win.focus({preventScroll:true});
    load(index);
  }
  return {open,closeAll(){for(const close of windows)close();}};
}
