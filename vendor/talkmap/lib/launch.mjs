import {spawn} from 'node:child_process';

export async function openURL(url){
  const parsed=new URL(url);
  if(!['http:','codex:'].includes(parsed.protocol)||parsed.protocol==='http:'&&parsed.hostname!=='127.0.0.1')throw Error('启动地址无效');
  await new Promise((resolve,reject)=>{
    const child=process.platform==='win32'
      ?spawn('powershell.exe',['-NoProfile','-NonInteractive','-WindowStyle','Hidden','-Command',"$ErrorActionPreference='Stop'; Start-Process -FilePath $env:TALK_MAP_OPEN_URL -ErrorAction Stop"],{env:{...process.env,TALK_MAP_OPEN_URL:url},windowsHide:true,stdio:['ignore','ignore','pipe']})
      :spawn('open',[url],{stdio:['ignore','ignore','pipe']});
    let error='';child.stderr.on('data',chunk=>error=(error+chunk).slice(-2000));
    const timer=setTimeout(()=>{child.kill();reject(Error('浏览器启动超时，请重试桌面入口'));},15000);
    child.once('error',e=>{clearTimeout(timer);reject(e);});
    child.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error(error.trim()||'Windows 未能打开浏览器'));});
  });
}
export function openCodex(threadId){return openURL(threadId&&/^[a-f0-9-]{36}$/i.test(threadId)?`codex://threads/${threadId}`:'codex://settings');}
