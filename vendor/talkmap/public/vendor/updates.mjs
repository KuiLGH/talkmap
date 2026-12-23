export function setupUpdates(bridge,menu){
  if(!bridge?.checkUpdate)return ()=>bridge?.openReleases();
  const badge=document.createElement('button');
  badge.className='tm-update-badge';
  badge.hidden=true;
  menu.before(badge);
  const panel=document.createElement('dialog');
  panel.className='tm-update';
  panel.setAttribute('aria-labelledby','tm-update-heading');
  panel.innerHTML='<div class="modal-head"><h2 id="tm-update-heading">检查更新</h2><button class="icon-btn" aria-label="关闭">×</button></div>'+
    '<p role="status"></p><details><summary>查看更新内容</summary><pre></pre></details>'+
    '<small>更新前将自动备份地图、笔记和附件。若新版无法启动，会尝试恢复旧程序。</small>'+
    '<footer><button class="text-btn">发布页面 ↗</button><button class="secondary">稍后提醒</button><button class="primary">立即更新</button></footer>';
  document.body.append(panel);
  const [close,link,later,install]=panel.querySelectorAll('button');
  const title=panel.querySelector('h2'),status=panel.querySelector('p'),notes=panel.querySelector('details'),tip=panel.querySelector('small');
  let busy=false,latest,timer;
  function paint(info){
    latest=info;
    const available=!!info.version;
    badge.hidden=!available;
    badge.textContent='↑ 新版 '+(info.version||'');
    title.textContent=available?'发现新版本 v'+info.version:info.disabled?'离线模式':'已是最新版本';
    status.textContent='当前 v'+info.current+(info.disabled?' · 正常启动后可检查更新':available?
      info.canInstall?'  →  '+info.version+' · 仅下载 '+(info.size/1048576).toFixed(1)+' MB':' · 此版本需下载完整安装包':'');
    notes.hidden=!info.notes;
    notes.open=false;
    panel.querySelector('pre').textContent=info.notes||'';
    tip.hidden=!info.canInstall;
    later.textContent=available?'稍后提醒':'关闭';
    install.hidden=!available;
    install.textContent=info.canInstall?'立即更新':'下载完整安装包 ↗';
    link.hidden=available&&!info.canInstall;
  }
  function failure(error){
    title.textContent='暂时无法更新';
    status.textContent=error.message.replace(/^Error invoking remote method.*?: Error: /,'');
    install.hidden=notes.hidden=tip.hidden=true;
    later.textContent='关闭';
    link.hidden=false;
  }
  function schedule(ms){
    clearTimeout(timer);
    timer=setTimeout(()=>check(true),ms);
  }
  async function check(auto=false){
    if(busy||panel.open)return;
    busy=true;
    if(!auto){
      title.textContent='正在检查更新…';
      status.textContent='';
      notes.hidden=tip.hidden=install.hidden=true;
      later.textContent='关闭';
      panel.showModal();
    }
    try{paint(await bridge.checkUpdate(auto));}
    catch(error){if(!auto)failure(error);}
    finally{busy=false;schedule(86400000);}
  }
  badge.onclick=()=>{if(!busy&&latest){paint(latest);panel.showModal();}};
  close.onclick=()=>panel.close();
  later.onclick=()=>{
    if(later.textContent==='稍后提醒'){badge.hidden=true;schedule(4*3600000);}
    panel.close();
  };
  link.onclick=()=>bridge.openReleases();
  panel.oncancel=e=>{if(install.disabled)e.preventDefault();};
  install.onclick=async()=>{
    if(!latest.canInstall)return bridge.openReleases();
    busy=true;
    for(const b of [close,link,later,install])b.disabled=true;
    status.textContent='正在下载并验证签名…';
    try{
      if(await bridge.installUpdate(latest.version))status.textContent='正在重启，请稍候…';
      else paint(latest);
    }catch(error){failure(error);}
    finally{
      busy=false;
      for(const b of [close,link,later,install])b.disabled=false;
    }
  };
  schedule(8000);
  return ()=>check(false);
}
