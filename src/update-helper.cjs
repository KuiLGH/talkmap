// Runs in a separate Node process after the desktop app has closed.
const fs=require('node:fs');
const {join,dirname}=require('node:path');
const {spawn}=require('node:child_process');
const {setTimeout:wait}=require('node:timers/promises');
const {parts,unpack}=require('./update-core.cjs');

function backupData(data,id){
  const backup=join(data,'backups','before-update-'+id);
  fs.mkdirSync(backup,{recursive:true});
  for(const e of fs.readdirSync(data,{withFileTypes:true})){
    if((e.isFile()&&/\.(json|sqlite(?:-wal|-shm)?)$/.test(e.name)&&!['service-session.json','desktop-runtime.json'].includes(e.name))
       ||(e.isDirectory()&&e.name==='uploads')){
      fs.cpSync(join(data,e.name),join(backup,e.name),{recursive:true,errorOnExist:true,force:false});
    }
  }
  return backup;
}
async function replace(root,stage,files,check){
  const fresh=join(stage,'new'),old=join(stage,'old'),moves=[];
  fs.mkdirSync(old);
  for(const [path,base64] of Object.entries(files)){
    const target=join(fresh,path);
    fs.mkdirSync(dirname(target),{recursive:true});
    fs.writeFileSync(target,Buffer.from(base64,'base64'),{flag:'wx'});
  }
  try{
    for(const part of parts){
      const from=join(root,part),save=join(old,part),next=join(fresh,part);
      fs.renameSync(from,save);
      moves.push([save,from]);
      fs.renameSync(next,from);
      moves.push([from,next]);
    }
    await check();
  }catch(error){
    for(const [from,to] of moves.reverse()){
      for(let n=0;;n++){
        try{fs.renameSync(from,to);break;}
        catch(e){if(n>=25)throw Error('回滚受阻，请保留备份并重新安装。'+e.message);await wait(200);}
      }
    }
    throw error;
  }
}
function alive(pid){try{process.kill(pid,0);return true;}catch{return false;}}
async function run(){
  const stage=__dirname;
  const {root,data,exe,version,pids,id}=JSON.parse(fs.readFileSync(join(stage,'job.json')));
  const log=message=>fs.writeFileSync(join(data,'update-result.json'),JSON.stringify({message,version}));
  for(let i=0;i<150&&pids.some(alive);i++)await wait(200);
  if(pids.some(alive)){log('旧版未完全退出，未更新。请重新启动后再试。');return;}
  const start=(extra={})=>spawn(exe,[],{cwd:dirname(exe),env:{...process.env,...extra},detached:true,stdio:'ignore'});
  try{
    const pkg=JSON.parse(fs.readFileSync(join(root,'package.json')));
    const files=unpack(fs.readFileSync(join(stage,'payload')),pkg,version,fs.readFileSync(join(root,'src/update-public.pub')));
    backupData(data,id);
    await replace(root,stage,files,async()=>{
      const ready=join(stage,'ready');
      const child=start({TALKMAP_UPDATE_READY:ready});
      let failed=false;
      child.once('error',()=>failed=true);
      for(let i=0;i<240;i++){
        await wait(250);
        if(failed||child.exitCode!==null||child.signalCode)break;
        if(fs.existsSync(ready)&&fs.readFileSync(ready,'utf8')===version){child.unref();return;}
      }
      if(!failed&&child.exitCode===null&&!child.signalCode)child.kill();
      await wait(1500);
      throw Error('新版未正常启动，已恢复旧程序');
    });
  }catch(error){
    log('更新失败。'+error.message);
    start().unref();
    return;
  }
  // Only discard this job's staging files. Keep the user data backup.
  if(/^tm-update-[a-f0-9-]+$/.test(id)&&stage===join(dirname(root),id))fs.rmSync(stage,{recursive:true,force:true});
}
module.exports={replace,backupData};
if(require.main===module)run().catch(e=>{fs.writeFileSync(join(__dirname,'error.log'),String(e));process.exitCode=1;});
