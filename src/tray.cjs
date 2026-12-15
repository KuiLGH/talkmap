// Paint the notification locally; the renderer can only supply an integer count.
function unreadIcon(nativeImage,base){
  const size=32,bytes=base?nativeImage.createFromPath(base).resize({width:size,height:size}).toBitmap():Buffer.alloc(size*size*4);
  const center=base?24:15.5,radius=base?6.5:13;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const d=Math.hypot(x-center,y-(base?7:center));
    if(d<=radius+1.5)bytes.writeUInt32LE(d<=radius?0xffed424c:0xffffffff,4*(size*y+x));
  }
  return nativeImage.createFromBitmap(bytes,{width:size,height:size});
}
function createTrayController({Tray,Menu,nativeImage,icon,getWindow,onQuit,onBackground=()=>{}}){
  const tray=new Tray(icon);
  let unread=0,marked,overlay,background=false;
  function hint(){tray.setToolTip('Talk Map'+(unread?' · '+unread+' 张未读卡片':'')+(background?' · 后台运行':''));}
  function setUnread(count){
    const win=getWindow();if(!win||win.isDestroyed()||tray.isDestroyed())return;
    unread=count;hint();
    if(count){marked??=unreadIcon(nativeImage,icon);overlay??=unreadIcon(nativeImage);}
    tray.setImage(count?marked:icon);
    if(process.platform==='win32')win.setOverlayIcon(count?overlay:null,count?count+' 张未读卡片':'');
  }
  function show(){const win=getWindow();if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus();background=false;hint();}
  function hide(){const win=getWindow();if(!win||win.isDestroyed())return;onBackground();win.hide();background=true;hint();}
  tray.setToolTip('Talk Map');
  tray.setContextMenu(Menu.buildFromTemplate([{label:'打开 Talk Map',click:show},{type:'separator'},{label:'退出',click:onQuit}]));
  tray.on('click',show);tray.on('double-click',show);
  return {show,hide,setUnread,destroy(){if(!tray.isDestroyed())tray.destroy();}};
}
module.exports={createTrayController};
