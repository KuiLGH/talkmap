const {randomUUID}=require('node:crypto');

// A unique site per document. Consume the URL once and keep uploaded code
// outside the application origin, storage, preload and network.
// Runs in an opaque, network-isolated child. Exchange only heading labels
// and numeric indices. Keep DOM references inside the document.
function previewNavigation(){
  const headings='h1,h2,h3,h4,h5,h6,[role="heading"]';
  const send=data=>parent.postMessage({type:'tm-outline',...data},'*');
  setInterval(()=>parent.postMessage('tm-preview-alive','*'),1000);
  let targets=[],signature='',last='',raf=0,delay,topInset=0;
  function report(){
    raf=0;
    if(!targets.length)return;
    const top=i=>targets[i].getBoundingClientRect().top;
    function above(y){
      let a=0,b=targets.length-1;
      while(a<b){
        const mid=(a+b+1)>>1;
        if(top(mid)<=y)a=mid;else b=mid-1;
      }
      return a;
    }
    const first=above(topInset+36),end=above(innerHeight-4);
    const active=scrollY>0&&scrollY+innerHeight>=document.documentElement.scrollHeight-2?targets.length-1:first;
    const key=[first,end,active].join();
    if(key!==last){last=key;send({first,end,active});}
  }
  function schedule(){if(!raf)raf=requestAnimationFrame(report);}
  function index(){
    const rows=[];
    targets=[];
    function add(el,label,depth){
      const text=label.replace(/\s+/g,' ').trim().slice(0,140);
      if(!text||!el.getClientRects().length||rows.length>=1200)return;
      targets.push(el);rows.push({text,depth});
    }
    for(const el of document.querySelectorAll(headings)){
      if(el.closest('nav,[hidden],[aria-hidden="true"]'))continue;
      add(el,el.innerText||el.textContent,Number(el.getAttribute('aria-level')||el.tagName[1])||1);
    }
    if(!rows.length){
      for(const link of document.querySelectorAll('a[href^="#"]')){
        const target=document.getElementById(link.getAttribute('href').slice(1));
        if(target&&!targets.includes(target))add(target,link.textContent,1);
      }
    }
    topInset=0;
    for(const el of document.querySelectorAll('nav,header,[role="navigation"]')){
      if(!['sticky','fixed'].includes(getComputedStyle(el).position))continue;
      const box=el.getBoundingClientRect();
      if(box.height<innerHeight*.35&&box.width>innerWidth*.5)topInset=Math.max(topInset,box.height);
    }
    const next=JSON.stringify(rows);
    if(next!==signature){signature=next;last='';send({rows});}
    schedule();
  }
  function refresh(){clearTimeout(delay);delay=setTimeout(index,180);}
  addEventListener('DOMContentLoaded',()=>{
    index();
    new MutationObserver(changes=>{
      // Ignore chart redraws and live counters outside headings.
      const selector=headings+',a[href^="#"]';
      const relevant=node=>node.nodeType===1&&(node.matches(selector)||node.querySelector(selector));
      if(changes.some(c=>(c.target.nodeType===1?c.target:c.target.parentElement)?.closest(selector)||
          (c.type==='attributes'&&relevant(c.target))||
          [...c.addedNodes,...c.removedNodes].some(relevant)))refresh();
    }).observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden','open']});
  });
  addEventListener('resize',refresh);
  addEventListener('load',index);
  addEventListener('scroll',schedule,true);
  addEventListener('message',e=>{
    if(e.source!==parent||e.data?.type!=='tm-jump'||!Number.isInteger(e.data.index))return;
    const el=targets[e.data.index];if(!el)return;
    el.style.scrollMarginTop=(topInset+12)+'px';
    el.scrollIntoView({block:'start',behavior:'instant'});
    schedule();
  });
}
function installPreview(win,ipcMain,trusted,health){
  const pages=new Map(),wc=win.webContents;
  ipcMain.handle('desktop:preview-page',(event,html,passive)=>{
    trusted(event);
    if(typeof html!=='string'||html.length>12*1024*1024||pages.size>=4)throw Error('网页过大或有过多预览等待加载');
    const url='tm-preview://'+randomUUID()+'.invalid/';
    pages.set(url,{html,passive});
    setTimeout(()=>pages.delete(url),15000).unref();
    return url;
  });
  wc.session.protocol.handle('tm-preview',request=>{
    const page=pages.get(request.url);
    if(!page)return new Response('',{status:404});
    pages.delete(request.url);
    const {html,passive}=page,nonce=randomUUID();
    const scripts=passive?"'nonce-"+nonce+"'":"'unsafe-inline' blob: data:";
    const beat='<script nonce="'+nonce+'">('+previewNavigation.toString()+')()</script>';
    const out=/^\s*<!doctype[^>]*>/i.test(html)?html.replace(/^\s*<!doctype[^>]*>/i,m=>m+beat):beat+html;
    return new Response(out,{headers:{
      'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"sandbox allow-scripts; default-src 'none'; script-src "+scripts+"; style-src 'unsafe-inline' data:; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'"
    }});
  });
  wc.on('will-frame-navigate',event=>{
    if(!event.isMainFrame&&event.frame?.url.startsWith('tm-preview:'))event.preventDefault();
  });
  // Avoid polling process metrics when no HTML file is open.
  const monitor=setInterval(()=>{
    if(wc.isDestroyed()||wc.isCrashed())return;
    const frames=wc.mainFrame.frames.filter(f=>!f.detached&&f.url.startsWith('tm-preview:'));
    if(!frames.length)return;
    const metrics=require('electron').app.getAppMetrics();
    for(const f of frames){
      const pid=f.osProcessId;
      if(!pid||pid===wc.getOSProcessId())continue;
      const mem=metrics.find(m=>m.pid===pid)?.memory;
      if(mem?.workingSetSize>512*1024){
        health('html-memory-limit',{pid,workingSetKB:mem.workingSetSize});
        wc.send('desktop:preview-limit',f.url);
      }
    }
  },2000);
  monitor.unref();
  wc.once('destroyed',()=>{clearInterval(monitor);pages.clear();});
}
module.exports={installPreview};
