// Load chart content through authenticated JSON, then draw in an opaque sandbox.
// A child handshake confirms rendering; an iframe load event alone is insufficient.
export function buildVisualDocument(html,nonce,request,inline=false){
  if(!/^[A-Za-z0-9+/=]{20,100}$/.test(nonce||''))throw Error('图表预览凭据无效，请刷新页面');
  if(!/^[a-f0-9-]{36}$/i.test(request||''))throw Error('图表预览请求无效');
  const doc=new DOMParser().parseFromString(html,'text/html');
  for(const el of doc.querySelectorAll('base,meta[http-equiv="refresh" i],meta[http-equiv="content-security-policy" i]'))el.remove();
  for(const script of doc.querySelectorAll('script')){if(script.hasAttribute('src'))script.remove();else script.setAttribute('nonce',nonce);}
  // Give otherwise unstyled controls a visible selection without overriding chart authors.
  const controls=doc.createElement('style');
  controls.textContent=`
    :where(.viz-controls button){cursor:pointer;color:inherit;font:inherit;font-size:13px;padding:4px 10px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:7px;background:transparent}
    :where(.viz-controls button:hover){background:color-mix(in srgb,currentColor 6%,transparent)}
    :where(.viz-controls button[aria-pressed=true]){border-color:var(--viz-series-1,#3979cf);background:color-mix(in srgb,var(--viz-series-1,#3979cf) 12%,transparent)}
    :where(.viz-controls button:disabled){cursor:default;opacity:.55}
  `;
  doc.head.prepend(controls);
  if(inline){
    // Only remove the default viewer surround. Keep the chart's own layout and colours.
    const style=doc.createElement('style');
    style.textContent=`
      body{display:flow-root;padding:0;background:transparent;--muted-foreground:color-mix(in srgb,var(--foreground) 68%,transparent)}
      :where(.viz-row,.viz-controls){display:flex;align-items:center;flex-wrap:wrap;gap:6px 14px}
      :where(.viz-controls .form-label){display:flex;align-items:center;gap:6px;flex-wrap:wrap;flex:1 1 230px;min-width:0}
      :where(.viz-controls .form-range){flex:1 1 100px;min-width:72px;max-width:100%;accent-color:var(--viz-series-1)}
      :where(.text-small){font-size:13px}
      :where(.text-muted){color:var(--muted-foreground)}
    `;
    doc.head.append(style);
  }
  const policy=doc.createElement('meta');policy.httpEquiv='Content-Security-Policy';policy.content=`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'`;doc.head.prepend(policy);
  const bootstrap=doc.createElement('script');
  bootstrap.setAttribute('nonce',nonce);
  bootstrap.textContent='('+startChart.toString()+')('+JSON.stringify(request)+','+Boolean(inline)+')';
  policy.after(bootstrap);
  return '<!doctype html>'+doc.documentElement.outerHTML;
}

// This function runs in the isolated chart document. Measure the content, not
// the iframe viewport, so a chart can also shrink after the pane gets wider.
function startChart(request,inline){
  let failed=false,ready=false,observer,lastHeight=0;
  let viewport=0,width=0,feedback=0;
  const report=(status,height)=>parent.postMessage({type:'talk-map-visual-status',request,status,height},'*');
  function fail(){
    if(failed)return;
    failed=true;
    observer?.disconnect();
    report('error');
  }
  function measure(){
    if(failed||!document.body)return;
    const rect=document.body.getBoundingClientRect();
    if(!rect.width)return;
    const height=Math.ceil(Math.max(rect.height,document.body.scrollHeight));
    // Some charts size themselves in vh. Stop a viewport/height feedback
    // loop without preventing a later content or reader width change.
    const follows=innerWidth===width&&innerHeight===lastHeight&&innerHeight!==viewport;
    feedback=follows&&height!==lastHeight?feedback+1:0;
    viewport=innerHeight;
    width=innerWidth;
    if(height===lastHeight||feedback>5)return;
    lastHeight=height;
    report('resize',height);
  }
  function complete(){
    if(failed||ready)return;
    ready=true;
    report('ready');
    if(!inline)return;
    observer=new ResizeObserver(measure);
    observer.observe(document.body);
    measure();
  }
  addEventListener('error',fail);
  addEventListener('unhandledrejection',fail);
  addEventListener('DOMContentLoaded',complete,{once:true});
  addEventListener('load',()=>{complete();if(inline)measure();},{once:true});
}

export function setupVisualPreviews({api}){
  const cache=new Map(),timers=new WeakMap();
  const frameBox=frame=>frame.closest('.visualization-preview');
  function status(frame,value,message){frame.dataset.visualStatus=value;const box=frameBox(frame);if(!box)return;box.classList.toggle('visual-loaded',value==='ready');box.classList.toggle('visual-error',value==='error');const label=box.querySelector('.visualization-loading'),retry=box.querySelector('[data-retry-visual]');if(label)label.textContent=value==='error'?(message||'图表未能显示，请重新加载'):'正在加载图表…';if(retry)retry.hidden=value!=='error';}
  async function loadFrame(frame,{url=frame.dataset.visualUrl||'',path=frame.dataset.visualPath||''}={},force=false){
    const inline=!!frame.closest('[data-reader-root]');
    if(inline)frame.removeAttribute('tabindex');
    clearTimeout(timers.get(frame));frame.dataset.visualUrl=url;frame.dataset.visualPath=path;const request=crypto.randomUUID();frame.dataset.previewRequest=request;status(frame,'loading');
    timers.set(frame,setTimeout(()=>{if(frame.dataset.previewRequest===request&&frame.dataset.visualStatus!=='ready')status(frame,'error','图表加载超时，请重新加载');},10000));
    try{const key=path||url;let cached=cache.get(key);if(force||!cached||Date.now()-cached.at>30000){cached={at:Date.now(),promise:api('visualization',{url,...(path?{path}:{})})};cache.set(key,cached);cached.promise.catch(()=>{if(cache.get(key)===cached)cache.delete(key);});}const result=await cached.promise;if(!frame.isConnected||frame.dataset.previewRequest!==request)return;frame.removeAttribute('src');frame.srcdoc=buildVisualDocument(result.html,result.nonce,request,inline);}
    catch(e){if(frame.dataset.previewRequest!==request)return;clearTimeout(timers.get(frame));status(frame,'error',e.message);}
  }
  function clearFrame(frame){clearTimeout(timers.get(frame));delete frame.dataset.previewRequest;delete frame.dataset.visualStatus;delete frame.dataset.visualPath;delete frame.dataset.visualUrl;frame.removeAttribute('srcdoc');frame.removeAttribute('src');}
  window.addEventListener('message',event=>{
    const message=event.data;
    if(message?.type!=='talk-map-visual-status'||!['ready','error','resize'].includes(message.status))return;
    const frame=[...document.querySelectorAll('iframe[data-preview-request]')].find(el=>
      el.contentWindow===event.source&&el.dataset.previewRequest===message.request);
    if(!frame)return;
    if(message.status==='resize'){
      if(frame.dataset.visualStatus!=='ready'||!frame.closest('[data-reader-root]')||!Number.isFinite(message.height))return;
      // Bound the layout cost of pathological documents. Oversize content remains scrollable.
      const height=Math.max(1,Math.min(16384,Math.ceil(message.height)))+'px';
      if(frame.style.height!==height)frame.style.height=height;
      return;
    }
    clearTimeout(timers.get(frame));
    status(frame,message.status,message.status==='error'?'图表绘制失败，请重新加载':null);
  });
  const scan=root=>{if(root.nodeType!==1)return;if(root.matches('iframe[data-visual-path]')&&!root.dataset.previewRequest)loadFrame(root);for(const frame of root.querySelectorAll('iframe[data-visual-path]'))if(!frame.dataset.previewRequest)loadFrame(frame);};
  new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)scan(node);}).observe(document.body,{childList:true,subtree:true});scan(document.body);
  document.addEventListener('click',e=>{const button=e.target.closest('[data-retry-visual]');if(!button)return;e.preventDefault();e.stopPropagation();const frame=button.closest('.visualization-preview')?.querySelector('iframe');if(!frame)return;const key=frame.dataset.visualPath||frame.dataset.visualUrl;loadFrame(frame,undefined,true);for(const peer of document.querySelectorAll('iframe[data-preview-request]'))if(peer!==frame&&(peer.dataset.visualPath||peer.dataset.visualUrl)===key)loadFrame(peer);},true);
  return {loadFrame,clearFrame};
}
