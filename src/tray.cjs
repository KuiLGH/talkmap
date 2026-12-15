function createTrayController({Tray,Menu,icon,getWindow,onQuit,onBackground=()=>{}}){
  const tray=new Tray(icon);
  function show(){const win=getWindow();if(!win||win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus();tray.setToolTip('Talk Map');}
  function hide(){const win=getWindow();if(!win||win.isDestroyed())return;onBackground();win.hide();tray.setToolTip('Talk Map · 后台运行');}
  tray.setToolTip('Talk Map');
  tray.setContextMenu(Menu.buildFromTemplate([{label:'打开 Talk Map',click:show},{type:'separator'},{label:'退出',click:onQuit}]));
  tray.on('click',show);tray.on('double-click',show);
  return {show,hide,destroy(){if(!tray.isDestroyed())tray.destroy();}};
}
module.exports={createTrayController};
