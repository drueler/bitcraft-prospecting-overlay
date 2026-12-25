const {contextBridge,ipcRenderer}=require("electron");
contextBridge.exposeInMainWorld("desktop",{
  drag:(phase,handle)=>ipcRenderer.send("overlay-drag",phase,handle),
  getState:()=>ipcRenderer.invoke("get-state"),
  update:patch=>ipcRenderer.invoke("settings",patch),
  action:(name,value)=>ipcRenderer.invoke("action",name,value),
  onState:callback=>{const listener=(_event,data)=>callback(data);ipcRenderer.on("state",listener);return()=>ipcRenderer.removeListener("state",listener);}
});
