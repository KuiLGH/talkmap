const effortNames={none:'关闭',minimal:'极低',low:'低',medium:'中',high:'高',xhigh:'超高',max:'最高',persistent:'持续'};

const glyph=path=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
const tuning=glyph('M4 7h4m4 0h8M4 17h8m4 0h4M8 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0m4 10a2 2 0 1 0 4 0 2 2 0 1 0-4 0');
const check=glyph('m5 12 5 5L19 7');
const effortName=level=>effortNames[level]||level||'默认';

export function renderChatOptions(el,draft,kind,connected,api,save){
  const button=el.querySelector('.chat-options');
  const enabled=connected&&['new','branch','continue'].includes(kind);
  const key=kind==='continue'?'continueOptions':'newChatOptions';
  if(button.draft===draft&&button.kind===kind&&button.disabled===!enabled)return;
  button.closeMenu?.();
  button.draft=draft;
  button.kind=kind;
  button.disabled=!enabled;
  button.setAttribute('aria-haspopup','dialog');
  button.setAttribute('aria-expanded','false');
  button.innerHTML=tuning+'<span></span>'+glyph('m7 10 5 5 5-5');
  const summary=button.querySelector('span');
  let models=[];
  function update(){
    const option=draft[key],selected=models.find(m=>m.id===option?.model);
    summary.textContent=!enabled?'跟随客户端':option?.model
      ?(selected?.label||option.model)+' · '+effortName(option.thinking):'模型与思考';
    if(enabled&&kind==='branch'&&!draft.annotationRef&&!draft.retryOf)summary.textContent=(draft.autoContext?'自动实验':draft.selective?'精选新对话':'完整继承')+(draft.crossContext?' · 跨支路':'')+(option?.model?' · '+summary.textContent:' · 设置');
    button.title=!connected?'请先连接 Codex':!enabled?'当前状态不可选择模型':option?.model?summary.textContent:'选择模型和思考强度 · 默认跟随客户端';
  }
  update();
  let pull=null,dragged=false;
  button.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary)return;
    dragged=false;
    if(button.disabled||button.closeMenu)return;
    pull={y:e.clientY};
    button.setPointerCapture(e.pointerId);
  };
  button.onpointermove=e=>{
    if(!pull||!e.isPrimary)return;
    const dy=pull.y-e.clientY;
    if(!dragged&&dy>7){
      dragged=true;
      pull.sheet=open(true);
    }
    if(pull.sheet){
      const distance=Math.max(1,pull.sheet.getBoundingClientRect().height);
      pull.sheet.style.transform='translateY('+Math.max(0,100-100*Math.max(0,dy)/distance)+'%)';
    }
  };
  button.onpointerup=e=>{
    if(!pull||!e.isPrimary)return;
    const {sheet,y}=pull;pull=null;
    if(!sheet)return;
    if(y-e.clientY<22)return button.closeMenu?.();
    settle(sheet,sheet.style.transform);
  };
  button.onpointercancel=()=>{if(pull?.sheet)button.closeMenu?.();pull=null;};
  button.onclick=e=>{
    if(button.disabled||e.detail&&dragged)return;
    if(button.closeMenu)button.closeMenu();
    else open(false);
  };
  function motion(){
    return document.documentElement.dataset.motion!=='off'&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function settle(sheet,from,duration=190){
    sheet.style.transform='';
    if(from&&motion())sheet.animate([{transform:from},{transform:'translateY(0)'}],
      {duration,easing:'cubic-bezier(.19,.86,.26,1)'});
  }
  function open(pulling){
    const menu=document.createElement('div');
    const wrapper=document.createElement('div');
    wrapper.className='model-drawer';
    menu.className='model-sheet';
    menu.setAttribute('role','dialog');
    menu.setAttribute('aria-label',kind==='continue'?'本轮模型与思考强度':'新对话设置');
    menu.innerHTML=`
      <button type="button" class="sheet-grip" title="向下拖动或点击收起" aria-label="收起模型设置"></button>
      <div class="effort-panel">
        <div class="effort-head">
          <strong aria-live="polite"></strong>
          <button type="button" class="reset-effort" title="恢复默认思考强度" aria-label="恢复默认思考强度">${glyph('M3 4v6h6M3 10a9 9 0 1 1 2 8')}</button>
        </div>
        <button type="button" class="model-name" title="切换模型"><span></span>${glyph('m9 5 7 7-7 7')}</button>
        <div class="effort-track">
          <div class="effort-dots" aria-hidden="true"></div>
          <input type="range" min="0" step="1" aria-label="思考强度">
        </div>
        <p role="status"></p>
      </div>
      <div class="model-picker" hidden>
        <div class="sheet-head">
          <button type="button" class="back" aria-label="返回思考强度">${glyph('m15 5-7 7 7 7')}</button>对话模型
          <button type="button" class="reload" aria-label="刷新模型" title="刷新模型">${glyph('M4 10a8 8 0 0 1 14-3l2 3m0-6v6h-6M20 14a8 8 0 0 1-14 3l-2-3m0 6v-6h6')}</button>
        </div>
        <div class="model-list"></div><p role="status"></p>
      </div>`;
    el.querySelector('.model-drawer[inert]')?.remove();
    wrapper.append(menu);el.insertBefore(wrapper,el.querySelector('.draft-actions'));
    const find=selector=>menu.querySelector(selector);
    const panel=find('.effort-panel'),picker=find('.model-picker'),name=find('.model-name');
    const track=find('.effort-track'),slider=find('input'),dots=find('.effort-dots');
    const list=find('.model-list'),reload=find('.reload'),reset=find('.reset-effort');
    if(kind==='branch'&&!draft.annotationRef&&!draft.retryOf){
      const mode=document.createElement('button');
      mode.type='button';mode.className='model-name';mode.title='实验精选会创建独立新对话，可能遗漏内容。不适用时保留原生完整分支。';
      const auto=document.createElement('button'),side=document.createElement('button');
      for(const b of [mode,auto,side]){b.type='button';b.className='model-name';b.style.margin='2px auto 6px';}
      const paintMode=()=>{
        mode.textContent=draft.selective||draft.autoContext?'切回完整继承 · 原生分支':'完整继承 · 试用精选新对话';
        auto.textContent=draft.autoContext?'自动实验已开 · 切换精选新对话':'开启自动实验 · 原生分支或精选新对话';
        side.hidden=!(draft.selective||draft.autoContext);side.style.display=side.hidden?'none':'';
        side.textContent=draft.crossContext?'关闭跨支路公开结论':'允许精选时引用相关支路公开结论';
        for(const [b,on] of [[mode,draft.selective&&!draft.autoContext],[auto,draft.autoContext],[side,draft.crossContext]])b.setAttribute('aria-pressed',String(!!on));
      };
      const change=()=>{save();paintMode();update();};
      mode.onclick=()=>{draft.selective=!(draft.selective||draft.autoContext);draft.autoContext=false;draft.crossContext=false;change();};
      auto.onclick=()=>{draft.autoContext=!draft.autoContext;draft.selective=true;change();};
      side.onclick=()=>{if(!side.hidden){draft.crossContext=!draft.crossContext;change();}};
      auto.title='短对话或完整依赖用原生分支，长对话的局部问题可新建精选对话。仅本次草稿。';
      side.title='仅同项目相关子支路或同锚点兄弟支路的公开终答。不会附加地图笔记。';
      paintMode();panel.prepend(mode,auto,side);
    }
    let levels=[];
    // The sheet belongs to this card. It follows canvas zoom and motion without a positioning loop.
    const grip=find('.sheet-grip');
    const listeners=new AbortController(),signal=listeners.signal;
    const observer=new MutationObserver(()=>{if(!menu.isConnected)close();});
    observer.observe(el.parentElement,{childList:true});
    function close(){
      if(signal.aborted)return;
      listeners.abort();
      observer.disconnect();
      button.closeMenu=null;
      button.setAttribute('aria-expanded','false');
      wrapper.inert=true;
      const travel=menu.getBoundingClientRect().height;
      if(!travel||!motion()){
        wrapper.remove();return;
      }
      const slide=menu.animate([{transform:getComputedStyle(menu).transform},{transform:'translateY(100%)'}],
        {duration:185,easing:'cubic-bezier(.42,0,.84,.52)',fill:'forwards'});
      slide.finished.then(()=>wrapper.remove(),()=>wrapper.remove());
    }
    function dismiss(e){
      if(!button.contains(e.target)&&!menu.contains(e.target))close();
    }
    button.closeMenu=close;
    button.setAttribute('aria-expanded','true');
    document.addEventListener('pointerdown',dismiss,{capture:true,signal});
    document.addEventListener('focusin',dismiss,{signal});
    document.addEventListener('keydown',e=>{
      if(e.key!=='Escape')return;
      e.preventDefault();e.stopPropagation();
      if(!picker.hidden)return showList(false);
      close();button.focus({preventScroll:true});
    },{capture:true,signal});
    menu.addEventListener('keydown',e=>e.stopPropagation());
    menu.addEventListener('pointerdown',e=>e.stopPropagation());
    menu.addEventListener('wheel',e=>e.stopPropagation());
    menu.addEventListener('click',e=>e.stopPropagation());
    if(!pulling)settle(menu,'translateY(100%)',295);
    let startY=null;
    grip.onpointerdown=e=>{
      if(e.button!==0)return;
      grip.setPointerCapture(e.pointerId);startY=e.clientY;
    };
    grip.onpointermove=e=>{
      if(startY===null)return;
      const dy=Math.max(0,e.clientY-startY);
      menu.style.transform='translateY('+Math.min(100,100*dy/menu.getBoundingClientRect().height)+'%)';
    };
    grip.onpointerup=e=>{
      if(startY===null)return;
      const dy=e.clientY-startY;
      startY=null;
      if(Math.abs(dy)<4||dy>Math.min(46,menu.getBoundingClientRect().height*.24)){
        close();button.focus({preventScroll:true});
      }else grip.onpointercancel();
    };
    grip.onpointercancel=()=>{
      startY=null;
      settle(menu,menu.style.transform);
    };
    grip.onclick=e=>{if(e.detail===0){close();button.focus({preventScroll:true});}};
    function showList(open){
      panel.hidden=open;
      picker.hidden=!open;
      (open?list.querySelector('[aria-pressed=true]')||find('.back'):name).focus({preventScroll:true});
    }
    function modelRow(id,label){
      const row=document.createElement('button');
      row.type='button';row.dataset.value=id;row.textContent=label;
      row.insertAdjacentHTML('beforeend',check);
      row.setAttribute('aria-pressed',String((draft[key]?.model||'')===id));
      row.onclick=()=>{
        if(!id)delete draft[key];
        else if(id!==draft[key]?.model)draft[key]={model:id};
        save();update();draw();showList(false);
      };
      list.append(row);
    }
    function paint(){
      const value=draft[key]?.thinking,index=levels.indexOf(value);
      const label=value&&index<0?'不可用':effortName(value);
      find('.effort-head strong').textContent=label;
      reset.disabled=!value;
      slider.setAttribute('aria-valuetext',label);
      slider.value=index<0?0:index;
      track.classList.toggle('unset',index<0);
      track.style.setProperty('--fraction',levels.length===1 ? 0.5 : Math.max(0,index)/Math.max(1,levels.length-1));
      for(const [i,dot] of [...dots.children].entries())dot.classList.toggle('filled',i<index);
    }
    function choose(level){
      const model=draft[key]?.model;
      if(!model||level&&!levels.includes(level)||level===draft[key].thinking)return;
      draft[key]={model,...(level?{thinking:level}:{})};
      save();update();paint();panel.querySelector('p').textContent='';
    }
    function draw(){
      const saved=draft[key]||{},current=models.find(m=>m.id===saved.model);
      list.replaceChildren();
      modelRow('','跟随客户端');
      for(const m of models)modelRow(m.id,m.label||m.id);
      levels=[...new Set(current?.efforts?.filter(level=>level&&level!=='ultra')||[])];
      name.querySelector('span').textContent=current?.label||saved.model||'跟随客户端';
      const unavailable=reload.disabled?'正在读取可用模型…':!models.length?'未取得可用模型，请刷新或选择跟随客户端。':'';
      picker.querySelector('p').textContent=unavailable;
      panel.querySelector('p').textContent=unavailable||
        (saved.model&&(!current||saved.thinking&&!levels.includes(saved.thinking))?'上次的选择已不可用，请重新选择。':current&&!levels.length?'该模型的思考强度由客户端管理。':'');
      slider.disabled=!levels.length;
      slider.max=Math.max(0,levels.length-1);
      track.title=!current?'点击选择模型':!levels.length?'该模型由客户端管理思考强度':levels.map(effortName).join(' · ');
      track.classList.toggle('select-model',!current);
      dots.replaceChildren(...levels.map(()=>document.createElement('i')));
      paint();
    }
    async function load(refresh=false){
      reload.disabled=true;draw();
      try{models=(await api('newChatModels',{kind,refresh})).models||[];}catch{models=[];}
      if(signal.aborted||!menu.isConnected)return;
      reload.disabled=false;update();draw();
    }
    name.onclick=()=>showList(true);
    find('.back').onclick=()=>showList(false);
    reload.onclick=()=>load(true);
    reset.onclick=()=>choose(undefined);
    track.onclick=()=>{
      if(track.classList.contains('select-model'))showList(true);
      else if(levels.length)choose(levels[slider.valueAsNumber]);
    };
    slider.oninput=()=>choose(levels[slider.valueAsNumber]);
    slider.onkeydown=e=>{
      if(!draft[key]?.thinking&&['Home','ArrowLeft','ArrowDown','Enter',' '].includes(e.key)){
        e.preventDefault();choose(levels[0]);
      }
    };
    load();
    name.focus({preventScroll:true});
    return menu;
  }
}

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
