import {bindingPrompt,guideState} from './vendor/connection-guide.mjs';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
import {setupUpdates} from './vendor/updates.mjs';
const bridge=window.talkmapDesktop;
async function api(action,params={}){const token=sessionStorage.getItem('talk-map-token'),r=await fetch('/api/'+action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(params)}),data=await r.json();if(!r.ok)throw Error(data.error||'操作失败');return data;}
const menu=document.createElement('details');menu.className='map-menu workspace-menu desktop-menu';menu.innerHTML='<summary aria-label="客户端菜单">客户端</summary><div><small>运行模式 · 客户端连接</small><button data-desktop="engine">Codex 连接与迁移结果</button><button data-desktop="import">导入离线地图备份</button><hr><button data-desktop="releases">检查更新</button><button data-desktop="data">打开 Talk Map 数据目录</button><small>地图与缓存保存在本机 · 模型直连暂未启用</small></div>';document.querySelector('.header-right').prepend(menu);
document.title='Talk Map · 客户端模式';
const dialog=document.createElement('dialog');dialog.id='desktop-engine-dialog';dialog.innerHTML='<div class="modal-head"><h2>Codex 客户端连接</h2><button aria-label="关闭连接设置" class="icon-btn">×</button></div><div class="desktop-engine-body"></div><p class="muted">追问继续原客户端聊天；支路在 Codex 中建立独立聊天。关闭 Talk Map 不会停止 Codex 中的回答。</p><div class="desktop-engine-actions"><button data-engine="connect" class="secondary">连接 / 刷新</button><button data-engine="launch" class="primary">打开 Codex</button></div><p class="error" role="status"></p>';document.body.append(dialog);dialog.querySelector('.modal-head button').onclick=()=>dialog.close();
const checkUpdates=setupUpdates(bridge,menu);
function notify(message){const e=document.getElementById('toast');e.textContent=message;e.hidden=false;setTimeout(()=>e.hidden=true,8000);}
const guide=document.createElement('section');
guide.className='codex-guide';
guide.innerHTML='<strong></strong><ol><li>打开并登录 Codex 桌面客户端，新建一个聊天。</li><li>复制下方提示词，粘贴到聊天中并发送。</li><li>看到验证成功后，回到这里点击「连接 / 刷新」。</li></ol><button type="button" class="primary">复制配置提示词</button><span role="status"></span><details><summary>预览提示词</summary><textarea readonly aria-label="配置提示词"></textarea></details><small>提示词含本机路径。验证会读取当前会话，不会发送测试问题。</small>';
dialog.querySelector('.desktop-engine-body').after(guide);
guide.hidden=true;
const preview=guide.querySelector('textarea'),feedback=guide.querySelector('span');
guide.querySelector('button').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(preview.value);
    feedback.textContent='已复制，请粘贴到 Codex';
  }catch{
    guide.querySelector('details').open=true;
    preview.focus();preview.select();
    feedback.textContent='请按 Ctrl+C 复制';
  }
};
const later=document.createElement('button');
later.className='secondary';later.textContent='暂不连接';
later.onclick=()=>dialog.close();
dialog.querySelector('.desktop-engine-actions').append(later);
let metadata;
async function status(probe=false){
  const s=await api('desktopStatus',{probe}),m=s.migration;
  wasConnected=s.connected&&!s.offline;
  const mode=guideState(s);
  const show=mode==='missing'||mode==='bind';
  if(s.connected&&!navigator.onLine)s.modelBlock='网络已断开，请恢复网络后点击「连接 / 刷新」。';
  const explain=s.offline?'当前为离线模式，若要提问请从托盘退出后正常启动 TalkMap。':s.modelBlock;
  if(show && bridge && !metadata)metadata=await bridge.paths().catch(()=>null);
  guide.hidden=!show||!metadata?.binding;
  later.hidden=!show&&!explain;
  dialog.querySelector('[data-engine="launch"]').hidden=mode!=='bind';
  dialog.querySelector('[data-engine="connect"]').hidden=mode==='offline';
  if(!guide.hidden){
    guide.querySelector('strong').textContent=mode==='missing'?'未检测到 Codex，请先安装桌面客户端':'连接你的 Codex';
    if(!preview.value)preview.value=bindingPrompt(metadata.binding);
  }
  dialog.querySelector('.desktop-engine-body').innerHTML='<p><b>'+esc(explain?'当前无法提问':s.connected?'已连接 Codex 客户端':'当前离线，可继续阅读本地地图')+'</b></p><p class="muted">'+esc(explain||s.reason||'使用 Codex 客户端现有登录与会话，无需单独登录。')+'</p><small>Talk Map 数据：'+esc(s.profile)+'</small><p>新对话可在提问卡片中选择模型和思考强度，默认跟随 Codex。续聊沿用原对话设置。</p>'+(m?'<hr><p><b>插件迁移已完成</b></p><p>'+m.counts.projects+' 个项目条目 · '+m.counts.frames+' 个框 · '+m.counts.notes+' 条标注<br>'+m.completeThreads+' 条会话快照 · '+m.publicTurns+' 轮公开问答 · '+m.attachments.files+' 个附件</p><p class="muted">原会话编号、卡片连线和笔记已保留。'+(m.failures.length?'另有 '+m.failures.length+' 条历史会话暂不可读，记录在迁移报告中。':'')+'</p>':'');return s;}
dialog.querySelector('.desktop-engine-actions').onclick=async e=>{const b=e.target.closest('[data-engine]');if(!b)return;b.disabled=true;const error=dialog.querySelector('.error');error.textContent='';try{await api(b.dataset.engine==='connect'?'desktopConnect':'launchDesktop');await status(true);}catch(e){error.textContent=e.message;}finally{b.disabled=false;}};
menu.addEventListener('click',async e=>{const button=e.target.closest('[data-desktop]');if(!button)return;menu.open=false;button.disabled=true;try{const action=button.dataset.desktop;if(action==='engine'){dialog.showModal();await status(true);}if(action==='data')await bridge?.openData();if(action==='releases')await checkUpdates();if(action==='import'){if(!bridge)throw Error('请从桌面客户端导入备份');const r=await bridge.importMap();if(r){dispatchEvent(new CustomEvent('desktop-project',{detail:r}));notify('已导入离线副本；原客户端会话与地图不会被覆盖。');}}}catch(e){notify(e.message);}finally{button.disabled=false;}});
const banner=document.createElement('div');banner.className='desktop-beta-banner';banner.textContent='客户端连接模式 · 数据保存在本机';document.querySelector('.sidebar')?.append(banner);
setInterval(()=>{if(dialog.open&&!dialog.querySelector('button:disabled'))status().catch(()=>{});},4000);
dialog.addEventListener('close',()=>{
  feedback.textContent='';guide.querySelector('details').open=false;
});

let checkingConnection=false,wasConnected=false,monitoring=false;
export async function firstConnection(){
  if(!bridge||checkingConnection||dialog.open)return;
  checkingConnection=true;
  try{
    for(let open;(open=document.querySelector('dialog[open]'));){
      if(open===dialog)return;
      await new Promise(done=>open.addEventListener('close',done,{once:true}));
    }
    const s=await api('desktopStatus',{waitForStartup:true,probe:true});
    wasConnected=s.connected&&!s.offline;
    if(s.fixture||(s.connected&&navigator.onLine&&!s.modelBlock&&!s.offline))return;
    const latest=await status();
    wasConnected=latest.connected&&!latest.offline;
    if(wasConnected&&navigator.onLine&&!latest.modelBlock)return;
    if(!document.querySelector('dialog[open]'))dialog.showModal();
  }finally{checkingConnection=false;monitoring=true;}
}
const recheck=()=>firstConnection().catch(()=>{});
bridge?.onReopen?.(recheck);
if(bridge){
  window.addEventListener('offline',recheck);
  let pending=false;
  setInterval(async()=>{
    if(!monitoring||checkingConnection||pending||document.hidden)return;
    pending=true;
    try{
      const s=await api('connectionHeartbeat');
      if(s.skipStartup||typeof s.connected!=='boolean')return;
      const lost=wasConnected&&!s.connected;
      wasConnected=s.connected;
      if(lost)recheck();
    }catch{}finally{pending=false;}
  },5000);
}
document.getElementById('reconnect-desktop').onclick=()=>{dialog.showModal();status(true).catch(e=>dialog.querySelector('.error').textContent=e.message);};
