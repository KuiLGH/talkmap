// Offline Electron smoke check: only loopback servers, no native chat or website access.
const {app,BrowserWindow}=require('electron');
const {createServer}=require('node:http');
const {readFileSync,mkdirSync}=require('node:fs');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {isRemoteFrameRequest}=require('../src/diagnostics.cjs');
const profile=join(__dirname,'..','artifacts','web-isolation-profile');mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.setPath('sessionData',profile);app.setPath('temp',profile);app.setPath('crashDumps',profile);app.setAppLogsPath(profile);app.disableHardwareAcceleration();
let win,a,b,hits=0;
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
app.whenReady().then(async()=>{
  b=createServer((_req,res)=>{hits++;res.end('must not load');});await listen(b);
  a=createServer((req,res)=>{if(req.url==='/website-preview.mjs'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync(join(__dirname,'..','vendor','talkmap','public','website-preview.mjs')));}else if(req.url==='/local-visual'){res.end('<!doctype html><p>local diagram</p>');}else{res.end('<!doctype html><meta charset="utf-8"><main id="preview"></main>');}});await listen(a);
  const origin=`http://127.0.0.1:${a.address().port}`,other=`http://127.0.0.1:${b.address().port}`;
  win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,callback)=>callback({cancel:isRemoteFrameRequest(details,origin)}));
  await win.loadURL(origin);
  const result=await win.webContents.executeJavaScript(`(async()=>{
    const {showWebsitePreview}=await import('/website-preview.mjs');
    const root=document.querySelector('#preview');showWebsitePreview(root,{title:'网站标题',url:'https://example.invalid/'});
    const noAutoEmbed=!root.querySelector('iframe,img,script'),link=root.querySelector('a');
    const local=document.createElement('iframe');local.src='/local-visual';const localReady=new Promise(resolve=>local.onload=resolve);document.body.append(local);await localReady;
    const blocked=document.createElement('iframe');blocked.src=${JSON.stringify(other)};document.body.append(blocked);
    await new Promise(resolve=>setTimeout(resolve,300));
    return {noAutoEmbed,target:link.target,localVisual:local.contentDocument.body.textContent};
  })()`);
  assert.equal(result.noAutoEmbed,true);assert.equal(result.target,'_blank');assert.equal(result.localVisual,'local diagram');assert.equal(hits,0);
  console.log(JSON.stringify({ok:true,...result,blockedServerHits:hits,scope:'Offline software-rendered fixture; not a system-freeze reproduction'}));
}).catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{win?.destroy();a?.close();b?.close();app.exit(process.exitCode||0);});
setTimeout(()=>{console.error('offline smoke timeout');app.exit(1);},15000).unref();
