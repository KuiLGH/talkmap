// Run with the project's Electron runtime. Render the original vector at each
// target resolution so Windows can choose an exact-size entry from the ICO.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..'),assets=path.join(root,'assets');
const profile=path.join(root,'artifacts','icon-build-profile');
fs.mkdirSync(profile,{recursive:true});
for(const key of ['userData','sessionData','temp','crashDumps'])app.setPath(key,profile);
app.setAppLogsPath(profile);app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
  const {tmMark}=await import('../vendor/talkmap/public/vendor/tm-mark.mjs');
  const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  await win.loadURL('about:blank');
  const sizes=[16,20,24,32,40,48,64,96,128,256];
  const pngs=[];
  for(const size of [...sizes,512]){
    const svg=tmMark(size);
    const src='data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
    const data=await win.webContents.executeJavaScript(`(async function(){
      const img=new Image();img.src=${JSON.stringify(src)};await img.decode();
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=${size};
      canvas.getContext('2d').drawImage(img,0,0);
      return canvas.toDataURL('image/png').split(',')[1];
    })()`);
    const bytes=Buffer.from(data,'base64');
    if(bytes.readUInt32BE(16)!==size||bytes.readUInt32BE(20)!==size)throw Error('Invalid image size');
    if(size===512)fs.writeFileSync(path.join(assets,'talkmap.png'),bytes);
    else pngs.push(bytes);
  }
  const dir=Buffer.alloc(6+sizes.length*16);
  dir.writeUInt16LE(1,2);dir.writeUInt16LE(sizes.length,4);
  let offset=dir.length;
  sizes.forEach((n,i)=>{
    const pos=6+i*16;
    dir[pos]=dir[pos+1]=n&255;
    dir.writeUInt16LE(1,pos+4);dir.writeUInt16LE(32,pos+6);
    dir.writeUInt32LE(pngs[i].length,pos+8);dir.writeUInt32LE(offset,pos+12);
    offset+=pngs[i].length;
  });
  const ico=Buffer.concat([dir,...pngs]);
  for(const filename of ['talkmap.ico','talkmap-tm.ico'])fs.writeFileSync(path.join(assets,filename),ico);
  win.destroy();app.exit(0);
}).catch(e=>{console.error(e);app.exit(1);});
