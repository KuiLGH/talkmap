const {protocol,app,BrowserWindow,ipcMain,dialog,shell,Menu,Tray,nativeImage}=require('electron');
const {installPreview}=require('./html-preview.cjs');
protocol.registerSchemesAsPrivileged([{scheme:'tm-preview',privileges:{standard:true,secure:true}}]);
app.commandLine.appendSwitch('site-per-process');
const {spawn,execFile}=require('node:child_process');
const {join}=require('node:path');
const {mkdirSync,openSync,writeFileSync,readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const {sendWorker}=require('./lifecycle.cjs');
const {createDiagnostics,isRemoteFrameRequest}=require('./diagnostics.cjs');
const {createTrayController}=require('./tray.cjs');
const {dataDirectory}=require('./data-paths.cjs');
const root=join(__dirname,'..'),data=dataDirectory({root,executable:app.isPackaged?process.execPath:null});
mkdirSync(data,{recursive:true});for(const folder of ['temp','crashes','logs','ui'])mkdirSync(join(data,folder),{recursive:true});
app.setPath('temp',join(data,'temp'));app.setPath('crashDumps',join(data,'crashes'));app.setPath('sessionData',join(data,'ui'));app.setAppLogsPath(join(data,'logs'));
const appId='TalkMap.Desktop.Beta';
app.setName('TalkMap');app.setPath('userData',join(data,'ui'));app.setAppUserModelId(appId);
if(!app.requestSingleInstanceLock()){app.quit();}else{
const health=createDiagnostics(join(data,'logs'));
health('startup',{version:app.getVersion(),pid:process.pid});
function memorySnapshot(event){try{health(event,{processes:app.getAppMetrics().map(p=>({pid:p.pid,type:p.type,workingSetKB:p.memory.workingSetSize,privateKB:p.memory.privateBytes,cpuPercent:p.cpu.percentCPUUsage}))});}catch{}}
app.on('child-process-gone',(_event,details)=>{health('child-process-gone',{type:details.type,reason:details.reason,exitCode:details.exitCode});memorySnapshot('memory-after-child-exit');});
let win,worker,runtime,trayController,quitting=false;const pending=new Map();
function saveWindow(){try{if(!win||win.isDestroyed())return;const b=win.getBounds();writeFileSync(join(data,'window.json'),JSON.stringify({width:b.width,height:b.height}));}catch(error){health('window-save-failed',{code:error.code});}}
function requestQuit(){if(quitting)return;quitting=true;saveWindow();health('explicit-quit');if(win&&!win.isDestroyed())win.hide();if(!worker||worker.exitCode!==null){app.quit();return;}sendWorker(worker,{type:'shutdown'});setTimeout(()=>app.exit(0),5000).unref();}
function rpc(type,extra={}){return new Promise((resolve,reject)=>{const requestId=randomUUID(),timer=setTimeout(()=>{pending.delete(requestId);reject(Error('客户端后台响应超时'));},60000);pending.set(requestId,{resolve,reject,timer});sendWorker(worker,{type,requestId,...extra},error=>{clearTimeout(timer);pending.delete(requestId);reject(error);});});}
function trusted(event){if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||new URL(event.senderFrame.url).origin!==runtime.origin)throw Error('拒绝来自非客户端页面的请求');}
async function external(url,authOnly=false){const u=new URL(url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('链接地址不受支持');if(authOnly&&!['openai.com','chatgpt.com'].some(host=>u.hostname===host||u.hostname.endsWith('.'+host)))throw Error('登录地址不是受支持的官方域名');return shell.openExternal(u.href);}
async function createWindow(){
  let saved={};try{saved=JSON.parse(readFileSync(join(data,'window.json')));}catch{}
  win=new BrowserWindow({width:Math.max(980,saved.width||1400),height:Math.max(660,saved.height||900),show:false,minWidth:760,minHeight:520,titleBarStyle:'hidden',titleBarOverlay:{color:'#272822',symbolColor:'#e3e8df',height:44},title:'Talk Map 测试版',backgroundColor:'#f4f4f2',icon:join(root,'assets','talkmap.ico'),webPreferences:{preload:join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,partition:'persist:talkmap-desktop-beta'}});
  if(process.platform==='win32' && app.isPackaged){
    win.setAppDetails({appId,appIconPath:process.execPath,appIconIndex:0,
      relaunchCommand:'"'+process.execPath+'"',relaunchDisplayName:'TalkMap'});
  }
  installPreview(win,ipcMain,trusted,health);
  Menu.setApplicationMenu(null);win.webContents.setWindowOpenHandler(({url})=>{external(url).catch(()=>{});return {action:'deny'};});
  win.webContents.on('will-navigate',(event,url)=>{if(new URL(url).origin!==runtime.origin){event.preventDefault();external(url).catch(()=>{});}});
  win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  // Backstop for stale UI code: external websites cannot become in-app frames.
  win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,callback)=>callback({cancel:isRemoteFrameRequest(details,runtime.origin)}));
  win.webContents.on('will-attach-webview',event=>event.preventDefault());
  win.on('unresponsive',()=>{health('window-unresponsive');memorySnapshot('memory-unresponsive');});
  win.on('responsive',()=>health('window-responsive'));
  const memoryTimer=setInterval(()=>{if(!win.isDestroyed()&&win.isVisible())memorySnapshot('memory');},30000);memoryTimer.unref();win.once('closed',()=>clearInterval(memoryTimer));
  win.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&!input.alt&&((input.control||input.meta)&&input.key.toLowerCase()==='r'||input.key==='F5')){event.preventDefault();win.webContents.reload();}});
  let opened=false;
  win.on('restore',()=>{if(opened&&!quitting)win.webContents.send('desktop:reopened');});
  win.on('show',()=>{
    if(opened&&!quitting)win.webContents.send('desktop:reopened');
    opened=true;
  });
  win.once('ready-to-show',()=>{if(!process.argv.includes('--hidden-test'))win.show();});
  trayController=createTrayController({Tray,Menu,nativeImage,icon:join(root,'assets','talkmap.ico'),getWindow:()=>win,onQuit:requestQuit,onBackground:()=>{saveWindow();health('hidden-to-tray');}});
  win.on('close',event=>{if(quitting)return;event.preventDefault();trayController.hide();});
  win.webContents.on('render-process-gone',(_event,details)=>{health('render-process-gone',{reason:details.reason,exitCode:details.exitCode});memorySnapshot('memory-after-render-exit');if(!quitting)dialog.showMessageBox({type:'error',message:'界面进程已退出，关闭后重开可恢复已保存地图。诊断记录保存在数据目录的 logs 中。'});});
  await win.loadURL(runtime.url);
  memorySnapshot('memory-ready');
}
app.on('second-instance',()=>trayController?.show());
app.on('activate',()=>trayController?.show());
app.whenReady().then(async()=>{
  mkdirSync(data,{recursive:true});const log=openSync(join(data,'desktop-service.log'),'a');
  const env={...process.env,TALKMAP_DESKTOP_DATA:data,TEMP:join(data,'temp'),TMP:join(data,'temp')};for(const k of Object.keys(env))if(/^(CODEX_|OPENAI_|AZURE_OPENAI_|TALK_MAP_)/i.test(k))delete env[k];
  const args=[join(__dirname,'worker.mjs')];
  if(process.argv.includes('--offline'))args.push('--offline');
  worker=spawn(join(root,'runtime','node.exe'),args,{cwd:data,env,windowsHide:true,stdio:['ignore',log,log,'ipc']});
  require('./updates.cjs').registerUpdates({app,ipcMain,net:require('electron').net,
    root,data,trusted,quit:requestQuit,worker,window:()=>win,dialog});
  const startup=setTimeout(()=>{dialog.showErrorBox('Talk Map 启动未完成','请查看独立数据目录中的 desktop-service.log。原插件未改动。');quitting=true;worker.kill();app.quit();},30000);
  worker.on('message',async msg=>{if(msg.type==='ready'){clearTimeout(startup);runtime=msg;try{await createWindow();}catch(e){dialog.showErrorBox('Talk Map 打开失败',e.message);quitting=true;app.quit();}}if(msg.type==='response'){const p=pending.get(msg.requestId);if(p){clearTimeout(p.timer);pending.delete(msg.requestId);msg.error?p.reject(Error(msg.error)):p.resolve(msg.result);}}});
  worker.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('后台进程已关闭'));}pending.clear();if(!quitting){dialog.showErrorBox('独立后台已退出','请重新打开测试版；现有插件不受影响。');quitting=true;}app.quit();});
  ipcMain.handle('desktop:archive-snapshot',async(event,rect)=>{
    trusted(event);
    const [width,height]=win.getContentSize();
    const {x,y,w,h}=rect||{};
    if(![x,y,w,h].every(Number.isFinite))return null;
    const left=Math.max(0,Math.floor(x)),top=Math.max(0,Math.floor(y));
    const area={x:left,y:top,width:Math.min(width,Math.ceil(x+w))-left,height:Math.min(height,Math.ceil(y+h))-top};
    if(area.width<=0||area.height<=0)return null;
    const image=await event.sender.capturePage(area);
    if(image.isEmpty())return null;
    const size=image.getSize(),ratio=Math.min(1,Math.sqrt(3200000/(size.width*size.height)));
    const sample=ratio<1?image.resize({width:Math.round(size.width*ratio),quality:'good'}):image;
    return {area,png:sample.toPNG()};
  });
  ipcMain.handle('desktop:unread',(event,count)=>{
    trusted(event);
    if(!Number.isSafeInteger(count)||count<0)throw Error('未读数量无效');
    trayController?.setUnread(count);
  });
  ipcMain.handle('desktop:paths',event=>{trusted(event);let migration=null,initialProjectId=null;try{migration=JSON.parse(readFileSync(join(data,'migration-report.json')));initialProjectId=JSON.parse(readFileSync(join(data,'board.json'))).defaultProjectId;}catch{}return {dataDirectory:data,binding:{root,packaged:app.isPackaged,customData:process.env.TALKMAP_DESKTOP_DATA?data:null},version:app.getVersion(),initialProjectId,migrationFingerprint:migration?.sourceFingerprint};});
  ipcMain.handle('desktop:releases',event=>{
    trusted(event);
    return shell.openExternal('https://github.com/KuiLGH/talkmap/releases');
  });
  ipcMain.handle('desktop:project-create',async event=>{
    trusted(event);
    if(process.argv.includes('--offline'))throw Error('请先连接 Codex');
    if(process.platform!=='win32')return 'unsupported';
    const script=readFileSync(join(__dirname,'new-project.ps1'),'utf8');
    const command=Buffer.from(script,'utf16le').toString('base64');
    const powershell=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    return new Promise(resolve=>{
      const proc=execFile(powershell,['-NoProfile','-NonInteractive','-EncodedCommand',command],
        {windowsHide:true,timeout:900000},(err,out)=>{
          app.off('before-quit',stop);
          resolve(err?(err.killed?'timeout':'unsupported'):out.trim());
        });
      const stop=()=>proc.kill();
      app.once('before-quit',stop);
    });
  });
  ipcMain.handle('desktop:project-focus',event=>{
    trusted(event);
    if(win.isMinimized())win.restore();
    win.show();win.focus();
  });
  ipcMain.handle('desktop:project-folder',async event=>{
    trusted(event);
    if(process.argv.includes('--offline'))throw Error('离线模式下无法创建 Codex 项目');
    const r=await dialog.showOpenDialog(win,{title:'选择或新建项目运行文件夹',buttonLabel:'在 Codex 中打开',properties:['openDirectory','createDirectory']});
    if(r.canceled||!r.filePaths.length)return null;
    const cwd=r.filePaths[0];
    const {resolveCodexCommand}=await import('../vendor/talkmap/lib/rpc.mjs');
    // Only the folder selected in the native dialog can be passed to Codex.
    const env={...process.env};
    delete env.ELECTRON_RUN_AS_NODE;
    await new Promise((resolve,reject)=>execFile(resolveCodexCommand(),['app',cwd],
      {windowsHide:true,timeout:20000,env},error=>error?reject(Error('Codex 未能打开文件夹。请在 Codex 中手动添加该文件夹，再回到 TalkMap 同步。')):resolve()));
    return cwd;
  });
  ipcMain.handle('desktop:import',async event=>{trusted(event);const r=await dialog.showOpenDialog(win,{title:'导入 Talk Map 地图备份',properties:['openFile'],filters:[{name:'Talk Map 项目备份',extensions:['json']}]});return r.canceled?null:rpc('import-file',{path:r.filePaths[0]});});
  ipcMain.handle('desktop:open-data',event=>{trusted(event);return shell.openPath(data);});
  ipcMain.handle('desktop:auth-url',(event,url)=>{trusted(event);return external(url,true);});
}).catch(e=>{dialog.showErrorBox('Talk Map 启动失败',e.message);app.quit();});
app.on('window-all-closed',()=>{if(!quitting)requestQuit();});
app.on('before-quit',event=>{if(!quitting&&worker&&worker.exitCode===null){event.preventDefault();requestQuit();return;}health('before-quit');quitting=true;saveWindow();trayController?.destroy();sendWorker(worker,{type:'shutdown'});});
}
