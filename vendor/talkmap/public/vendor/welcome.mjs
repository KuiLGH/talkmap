import {tmMark} from './tm-mark.mjs';

// The public profile lives here so a personal site can replace the contact rows.
const author={
  name:'葵了个花',
  avatar:'/vendor/author-avatar.png',
  contacts:[
    {label:'WeChat',text:'KuiLGH'},
    {label:'GitHub',url:'https://github.com/KuiLGH'}
  ]
};

const changes=[
  '左侧支持项目全文搜索，新建项目可直接打开 Codex 创建窗口。',
  '小卡片优先展示两级目录，旁注可单独删除并保留原标记。',
  '客户端可检查更新，兼容版本只下载应用文件。安装前自动备份，启动失败时恢复旧程序。',
  '删除书签、高光和下划线时不再弹出确认窗口，关联笔记也会一并删除。',
  '左侧可新建 Codex 项目，双击画布空白处提问。客户端菜单可查看新版。',
  '首次启动自动尝试连接 Codex，未连接时可复制配置提示词。',
  '交互图表可以直接操作，也能单独放大。',
  'HTML 铺满阅读区，文档支持目录跳转。',
  'Ctrl + F 优先搜索收藏，图片与表格可加书签。',
  '主路追问可带入笔记，发送前可以编辑。',
  '收藏按框显示一颗星，日常启动自动进入画布。'
];

function branches(){
  return `<svg class="welcome-branches" viewBox="0 0 340 400" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true">
    <g stroke="currentColor" stroke-width="1.35">
      <path d="M-4 122H33C78 122 65 65 108 65H174C217 65 209 18 258 18H351"/>
      <path d="M114 65C167 65 151 109 202 109H256" stroke-dasharray="3 5"/>
      <path d="M-6 360H75C128 360 108 305 161 305H213C270 305 251 264 310 264H351"/>
      <path d="M160 305C226 305 197 367 268 367H350"/>
      <path d="M75 360Q111 360 111 412" stroke-dasharray="3 5"/>
    </g>
    <g fill="var(--welcome-tint)" stroke="currentColor" stroke-width="1.6">
      <circle cx="33" cy="122" r="4"/><circle cx="256" cy="109" r="4"/>
      <circle cx="75" cy="360" r="5"/><circle cx="268" cy="367" r="4"/>
      <circle cx="108" cy="65" r="7" fill="var(--top-glow)"/>
      <circle cx="213" cy="305" r="7" fill="var(--top-glow)"/>
    </g>
  </svg>`;
}

export function openingMode(previous,release,enabled,reducedMotion){
  if(previous!==release)return 'full';
  return enabled&&!reducedMotion?'brief':'skip';
}

export function setupWelcome({version,read,write}){
  const settings=document.getElementById('settings-dialog');
  const options=document.createElement('div');
  options.className='welcome-options';
  options.innerHTML=`<label><input type="checkbox">日常启动时播放短动画</label>
    <button type="button" class="secondary">欢迎页与版本更新</button>`;
  settings.querySelector('.modal-footer').before(options);
  const enabled=options.querySelector('input');
  enabled.checked=read('show-welcome',true)!==false;
  enabled.onchange=()=>write('show-welcome',enabled.checked);
  options.querySelector('button').onclick=()=>show(true);
  const build=document.querySelector('meta[name="talkmap-build"]')?.content;
  const release=(version||'unversioned')+(build?'@'+build:'');
  const reduced=document.documentElement.dataset.motion==='off'||
    matchMedia('(prefers-reduced-motion:reduce), (max-width:660px)').matches;
  const mode=openingMode(read('welcome-version',null),release,enabled.checked,reduced);
  if(mode!=='skip')show(false,mode==='brief');

  function show(replay,brief=false){
    const dialog=document.createElement('dialog');
    dialog.id='welcome-dialog';
    dialog.setAttribute('aria-labelledby','welcome-title');
    // Avoid colliding with the compact title bar's SVG gradient.
    const logo=tmMark(68).replaceAll('pine','welcome-pine');
    const brand=`
      <div class="welcome-art">
        ${brief?'':branches()}
        <h1 id="welcome-title" aria-label="Talk Map">
          <span class="welcome-emblem">${logo}${tmMark(68,true).replaceAll('pine','welcome-accent')}</span>
          <span class="welcome-word" aria-hidden="true">T<span>alk&nbsp;</span>M<span>ap</span></span>
        </h1>
      </div>`;
    if(brief){
      dialog.classList.add('welcome-brief');
      dialog.innerHTML=brand;
      const skip=()=>dialog.close();
      dialog.addEventListener('click',skip);
      dialog.addEventListener('keydown',e=>{
        e.stopPropagation();
        if(['Escape','Enter',' '].includes(e.key)){e.preventDefault();skip();}
      });
      dialog.addEventListener('animationend',e=>{
        if(e.target===dialog&&e.animationName==='welcome-brief')skip();
      });
      // Never block the canvas if the window was hidden or animations were interrupted.
      const timeout=setTimeout(skip,1650);
      dialog.onclose=()=>{clearTimeout(timeout);dialog.remove();};
      document.body.append(dialog);
      dialog.showModal();
      return;
    }
    dialog.innerHTML=brand+`
      <div class="welcome-copy">
        <h2>Hi<span>~</span></h2>
        <p>我做了 Talk Map，想帮你少花点时间翻聊天记录。它把你和 AI 的问答连成一张地图，复习时点回上次的问题，就能接着学。</p>
        <div class="welcome-profile">
          <span class="welcome-avatar" aria-hidden="true">葵</span>
          <div><strong></strong></div>
        </div>
        <p class="welcome-research">我正在研究一种「血缘式」上下文管理系统，让你能从不同分支里挑选要带进新对话的内容。如果你也感兴趣，欢迎一起做！</p>
        <footer>
          <details>
            <summary><span class="welcome-version"></span> 更新内容
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>
            </summary>
            <ul></ul>
          </details>
          <button class="welcome-enter" type="button" autofocus>${replay?'返回设置':'进入画布'}
            <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3 10h14m-6-6 6 6-6 6"/></svg>
          </button>
        </footer>
      </div>
      <button class="welcome-close" type="button" aria-label="关闭欢迎页">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="m5 5 10 10M5 15 15 5"/></svg>
      </button>`;
    const find=selector=>dialog.querySelector(selector);
    const profile=find('.welcome-profile strong');
    profile.textContent='我是'+author.name;
    if(author.avatar){
      const img=new Image();
      img.alt='';
      img.onload=()=>find('.welcome-avatar').replaceChildren(img);
      img.src=author.avatar;
    }
    for(const {label,url,text} of author.contacts){
      const row=document.createElement('div');
      row.textContent=label+'：';
      if(url){
        const link=document.createElement('a');
        link.href=url;link.target='_blank';link.rel='noopener noreferrer';
        link.textContent=text||url;
        row.append(link);
      }else row.append(text);
      profile.parentElement.append(row);
    }
    find('.welcome-version').textContent=version?'v'+version:'当前版本';
    const list=find('ul');
    for(const text of changes){
      const li=document.createElement('li');li.textContent=text;list.append(li);
    }
    const details=find('details');
    details.ontoggle=()=>{
      const copy=find('.welcome-copy');
      if(details.open&&copy.scrollHeight>copy.clientHeight)copy.scrollTop=copy.scrollHeight;
    };
    const close=()=>dialog.close();
    find('.welcome-close').onclick=find('.welcome-enter').onclick=close;
    function finish(){
      for(const animation of dialog.getAnimations({subtree:true})){
        if(animation.animationName?.startsWith('welcome-'))animation.finish();
      }
    }
    dialog.addEventListener('click',event=>{
      if(event.target===dialog){
        const r=dialog.getBoundingClientRect();
        if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)return close();
      }
      finish();
    });
    dialog.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();close();}
      else if(e.key==='Tab')finish();
      e.stopPropagation();
    });
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    if(!replay)write('welcome-version',release);
  }
}
