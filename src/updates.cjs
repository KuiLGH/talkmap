const fs=require('node:fs');
const {join,dirname}=require('node:path');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const {releaseInfo,unpack}=require('./update-core.cjs');

async function download(fetch,url,limit,timeout){
  const res=await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(timeout),
    headers:{'User-Agent':'TalkMap-Desktop'}});
  if(!res.ok)throw Error('GitHub 未能提供更新，稍后再试（'+res.status+'）');
  const chunks=[];
  let total=0;
  for await(const chunk of res.body){
    total+=chunk.length;
    if(total>limit)throw Error('更新文件超过大小限制');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function registerUpdates({app,ipcMain,net,root,data,trusted,quit,worker,window,dialog}){
  const current=JSON.parse(fs.readFileSync(join(root,'package.json')));
  const api='https://api.github.com/repos/KuiLGH/talkmap/releases/latest';
  const offline=process.argv.includes('--offline')||process.argv.includes('--fixture');
  const enabled=app.isPackaged&&!!current.talkMapRuntime&&!offline;
  const fetch=net.fetch.bind(net);
  let pending,checking,installing=false;
  let marker=process.env.TALKMAP_UPDATE_READY;
  ipcMain.handle('desktop:update-ready',e=>{
    trusted(e);
    if(marker&&dirname(dirname(marker))===dirname(root)&&/^tm-update-[a-f0-9-]+$/.test(require('node:path').basename(dirname(marker)))&&require('node:path').basename(marker)==='ready'){
      fs.writeFileSync(marker,current.version);
      marker=null;
      delete process.env.TALKMAP_UPDATE_READY;
    }
    const file=join(data,'update-result.json');
    if(fs.existsSync(file)){
      const result=JSON.parse(fs.readFileSync(file));
      fs.unlinkSync(file);
      return result.message;
    }
  });
  ipcMain.handle('desktop:update-check',async(e,auto)=>{
    trusted(e);
    if(offline||auto&&!enabled)return {current:current.version,disabled:true};
    if(installing)throw Error('更新正在进行中');
    if(!checking)checking=download(fetch,api,1024*1024,15000)
      .then(buf=>releaseInfo(JSON.parse(buf),current)).finally(()=>checking=null);
    pending=await checking;
    return {...pending,url:undefined,canInstall:enabled&&!!pending.url};
  });
  ipcMain.handle('desktop:update-install',async(e,version)=>{
    trusted(e);
    const info=pending;
    if(!enabled||!info?.url||version!==info.version||installing)throw Error('请重新检查更新');
    installing=true;
    let stage;
    try{
      const bytes=await download(fetch,info.url,info.size,180000);
      if(bytes.length!==info.size)throw Error('下载不完整');
      unpack(bytes,current,version,fs.readFileSync(join(root,'src/update-public.pub')));
      const {response}=await dialog.showMessageBox(window(),{
        type:'question',title:'更新 TalkMap',message:'更新已通过签名校验。现在重启并安装 v'+version+' 吗？',
        detail:'请先保存编辑内容。退出后会备份地图、笔记和上传附件，再安装更新。',buttons:['稍后','重启并安装'],defaultId:1,cancelId:0});
      if(response!==1)return false;
      const id='tm-update-'+randomUUID();
      fs.mkdirSync(join(dirname(root),id));
      stage=join(dirname(root),id);
      for(const file of ['update-helper.cjs','update-core.cjs'])fs.copyFileSync(join(root,'src',file),join(stage,file));
      fs.writeFileSync(join(stage,'payload'),bytes);
      fs.writeFileSync(join(stage,'job.json'),JSON.stringify({exe:process.execPath,root,data,id,version,pids:[process.pid,worker.pid]}));
      const helper=spawn(join(root,'runtime/node.exe'),[join(stage,'update-helper.cjs')],{
        detached:true,windowsHide:true,stdio:'ignore',cwd:dirname(root)});
      await once(helper,'spawn');
      helper.unref();
      quit();
      return true;
    }catch(err){
      if(stage)fs.rmSync(stage,{force:true,recursive:true});
      throw err;
    }finally{installing=false;}
  });
}
module.exports={registerUpdates,download};
