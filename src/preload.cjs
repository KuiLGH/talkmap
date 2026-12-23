const {contextBridge,ipcRenderer}=require('electron');
ipcRenderer.on('desktop:preview-limit',(_,url)=>{
  for(const frame of document.querySelectorAll('iframe.study-html'))if(frame.src===url)frame.dispatchEvent(new Event('preview-limit'));
});
contextBridge.exposeInMainWorld('talkmapDesktop',Object.freeze({previewPage:(html,passive=false)=>ipcRenderer.invoke('desktop:preview-page',html,passive),setUnread:count=>ipcRenderer.invoke('desktop:unread',count),paths:()=>ipcRenderer.invoke('desktop:paths'),updateReady:()=>ipcRenderer.invoke('desktop:update-ready'),
  checkUpdate:auto=>ipcRenderer.invoke('desktop:update-check',auto),
  installUpdate:version=>ipcRenderer.invoke('desktop:update-install',version),
  openReleases:()=>ipcRenderer.invoke("desktop:releases"),chooseProject:()=>ipcRenderer.invoke('desktop:project-folder'),importMap:()=>ipcRenderer.invoke('desktop:import'),openData:()=>ipcRenderer.invoke('desktop:open-data'),openAuth:url=>ipcRenderer.invoke('desktop:auth-url',url)}));
