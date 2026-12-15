const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('talkmapDesktop',Object.freeze({paths:()=>ipcRenderer.invoke('desktop:paths'),chooseProject:()=>ipcRenderer.invoke('desktop:project-folder'),importMap:()=>ipcRenderer.invoke('desktop:import'),openData:()=>ipcRenderer.invoke('desktop:open-data'),openAuth:url=>ipcRenderer.invoke('desktop:auth-url',url)}));
