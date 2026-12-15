// In client mode only Codex selects the model and reasoning effort.
export function setupUsageUI({api}){
  const usage=document.getElementById('usage-windows');
  const status=document.getElementById('usage-status');
  const refresh=document.getElementById('usage-refresh');
  const quick=document.getElementById('usage-quick');
  const canvas=document.getElementById('canvas-usage');
  let job=null;

  function render(info){
    const windows=info.usage?.windows||[];
    usage.replaceChildren();
    canvas?.replaceChildren();
    for(const win of windows){
      const row=document.createElement('div');
      row.className='usage-window';
      const line=document.createElement('div'),name=document.createElement('span'),remaining=document.createElement('strong');
      const percent=Math.round(win.remainingPercent)+'%';
      name.textContent=win.label;
      remaining.textContent=percent+' 剩余';
      line.append(name,remaining);
      const bar=document.createElement('progress');
      bar.max=100;
      bar.value=win.remainingPercent;
      bar.setAttribute('aria-label',win.bucket+' '+win.label+'剩余额度');
      row.title=win.resetsAt?'重置时间：'+new Date(win.resetsAt*1000).toLocaleString('zh-CN'):win.bucket;
      row.append(line,bar);
      usage.append(row);
      if(canvas){
        const label=document.createElement('div');
        label.textContent=win.label+' · 剩余 '+percent;
        if(Number.isFinite(win.remainingPercent))label.style.setProperty('--remaining',Math.max(0,Math.min(100,win.remainingPercent))+'%');
        label.title=row.title;
        canvas.append(label);
      }
    }
    if(quick){
      const first=windows[0];
      quick.textContent=first?Math.round(first.remainingPercent)+'%':'—';
      quick.title=first?first.label+'剩余额度':'客户端暂未提供额度';
    }
    if(canvas&&!canvas.childElementCount)canvas.textContent='额度暂不可用';
    status.textContent=info.usage?.available?'账号共享额度 · 自动更新':info.usageError?'额度暂不可用 · 可点击刷新':'客户端未提供额度数据';
    status.title=info.usageError||'悬停额度查看重置时间';
  }
  function load(force=false){
    if(job)return job;
    refresh.disabled=true;
    job=api('executionInfo',{force}).then(render).catch(e=>{
      status.textContent='额度暂不可用';
      status.title=e.message;
    }).finally(()=>{job=null;refresh.disabled=false;});
    return job;
  }
  refresh.onclick=()=>load(true);
  const whenVisible=()=>{if(!document.hidden)load();};
  setInterval(whenVisible,60000);
  document.addEventListener('visibilitychange',whenVisible);
  load();
}
