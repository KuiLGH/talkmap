const {contextBridge,ipcRenderer}=require('electron');
ipcRenderer.on('desktop:preview-limit',(_,url)=>{
  for(const frame of document.querySelectorAll('iframe.study-html'))if(frame.src===url)frame.dispatchEvent(new Event('preview-limit'));
});
contextBridge.exposeInMainWorld('talkmapDesktop',Object.freeze({archiveSnapshot:rect=>ipcRenderer.invoke('desktop:archive-snapshot',rect),previewPage:(html,passive=false)=>ipcRenderer.invoke('desktop:preview-page',html,passive),setUnread:count=>ipcRenderer.invoke('desktop:unread',count),paths:()=>ipcRenderer.invoke('desktop:paths'),updateReady:()=>ipcRenderer.invoke('desktop:update-ready'),
  checkUpdate:auto=>ipcRenderer.invoke('desktop:update-check',auto),
  installUpdate:version=>ipcRenderer.invoke('desktop:update-install',version),
  onReopen:fn=>{ipcRenderer.on("desktop:reopened",()=>fn());},openReleases:()=>ipcRenderer.invoke("desktop:releases"),createProject:()=>ipcRenderer.invoke('desktop:project-create'),focusProject:()=>ipcRenderer.invoke('desktop:project-focus'),chooseProject:()=>ipcRenderer.invoke('desktop:project-folder'),importMap:()=>ipcRenderer.invoke('desktop:import'),openData:()=>ipcRenderer.invoke('desktop:open-data'),openAuth:url=>ipcRenderer.invoke('desktop:auth-url',url)}));
