// Load chart content through authenticated JSON, then draw in an opaque sandbox.
// A child handshake confirms rendering; an iframe load event alone is insufficient.
export function buildVisualDocument(html,nonce,request){
  if(!/^[A-Za-z0-9+/=]{20,100}$/.test(nonce||''))throw Error('图表预览凭据无效，请刷新页面');
  if(!/^[a-f0-9-]{36}$/i.test(request||''))throw Error('图表预览请求无效');
  const doc=new DOMParser().parseFromString(html,'text/html');
  for(const el of doc.querySelectorAll('base,meta[http-equiv="refresh" i],meta[http-equiv="content-security-policy" i]'))el.remove();
  for(const script of doc.querySelectorAll('script')){if(script.hasAttribute('src'))script.remove();else script.setAttribute('nonce',nonce);}
  const policy=doc.createElement('meta');policy.httpEquiv='Content-Security-Policy';policy.content=`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'`;doc.head.prepend(policy);
  const bootstrap=doc.createElement('script');bootstrap.setAttribute('nonce',nonce);bootstrap.textContent=`(()=>{const request=${JSON.stringify(request)};let failed=false;const report=(status,message='')=>parent.postMessage({type:'talk-map-visual-status',request,status,message,height:Math.ceil(document.body?.getBoundingClientRect().height||200)},'*');addEventListener('error',event=>{failed=true;report('error',String(event.message||'图表绘制错误'));});addEventListener('unhandledrejection',()=>{failed=true;report('error','图表脚本未能完成');});let ready=false;const complete=()=>{if(!failed&&!ready){ready=true;report('ready');}};addEventListener('DOMContentLoaded',complete,{once:true});addEventListener('load',complete,{once:true});})();`;policy.after(bootstrap);
  return '<!doctype html>'+doc.documentElement.outerHTML;
}

export function setupVisualPreviews({api}){
  const cache=new Map(),timers=new WeakMap();
  const frameBox=frame=>frame.closest('.visualization-preview');
  function status(frame,value,message){frame.dataset.visualStatus=value;const box=frameBox(frame);if(!box)return;box.classList.toggle('visual-loaded',value==='ready');box.classList.toggle('visual-error',value==='error');const label=box.querySelector('.visualization-loading'),retry=box.querySelector('[data-retry-visual]');if(label)label.textContent=value==='error'?(message||'图表未能显示，请重新加载'):'正在加载图表…';if(retry)retry.hidden=value!=='error';}
  async function loadFrame(frame,{url=frame.dataset.visualUrl||'',path=frame.dataset.visualPath||''}={},force=false){
    clearTimeout(timers.get(frame));frame.dataset.visualUrl=url;frame.dataset.visualPath=path;const request=crypto.randomUUID();frame.dataset.previewRequest=request;status(frame,'loading');
    timers.set(frame,setTimeout(()=>{if(frame.dataset.previewRequest===request&&frame.dataset.visualStatus!=='ready')status(frame,'error','图表加载超时，请重新加载');},10000));
    try{const key=path||url;let cached=cache.get(key);if(force||!cached||Date.now()-cached.at>30000){cached={at:Date.now(),promise:api('visualization',{url,...(path?{path}:{})})};cache.set(key,cached);cached.promise.catch(()=>{if(cache.get(key)===cached)cache.delete(key);});}const result=await cached.promise;if(!frame.isConnected||frame.dataset.previewRequest!==request)return;frame.removeAttribute('src');frame.srcdoc=buildVisualDocument(result.html,result.nonce,request);}
    catch(e){if(frame.dataset.previewRequest!==request)return;clearTimeout(timers.get(frame));status(frame,'error',e.message);}
  }
  function clearFrame(frame){clearTimeout(timers.get(frame));delete frame.dataset.previewRequest;delete frame.dataset.visualStatus;delete frame.dataset.visualPath;delete frame.dataset.visualUrl;frame.removeAttribute('srcdoc');frame.removeAttribute('src');}
  window.addEventListener('message',event=>{const message=event.data;if(message?.type!=='talk-map-visual-status'||!['ready','error'].includes(message.status))return;const frame=[...document.querySelectorAll('iframe[data-preview-request]')].find(el=>el.contentWindow===event.source&&el.dataset.previewRequest===message.request);if(!frame)return;clearTimeout(timers.get(frame));status(frame,message.status,message.status==='error'?'图表绘制失败，请重新加载':null);if(message.status==='ready'&&!frame.closest('.card,.visualization-modal')&&Number.isFinite(message.height))frame.style.height=Math.max(200,Math.min(1600,message.height+4))+'px';});
  const scan=root=>{if(root.nodeType!==1)return;if(root.matches('iframe[data-visual-path]')&&!root.dataset.previewRequest)loadFrame(root);for(const frame of root.querySelectorAll('iframe[data-visual-path]'))if(!frame.dataset.previewRequest)loadFrame(frame);};
  new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)scan(node);}).observe(document.body,{childList:true,subtree:true});scan(document.body);
  document.addEventListener('click',e=>{const button=e.target.closest('[data-retry-visual]');if(!button)return;e.preventDefault();e.stopPropagation();const frame=button.closest('.visualization-preview')?.querySelector('iframe');if(!frame)return;const key=frame.dataset.visualPath||frame.dataset.visualUrl;loadFrame(frame,undefined,true);for(const peer of document.querySelectorAll('iframe[data-preview-request]'))if(peer!==frame&&(peer.dataset.visualPath||peer.dataset.visualUrl)===key)loadFrame(peer);},true);
  return {loadFrame,clearFrame};
}
