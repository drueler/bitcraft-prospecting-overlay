const { app, BrowserWindow, ipcMain, screen, globalShortcut } = require("electron");
const { launchBackend,backendSelfTest } = require("./backend.cjs");
const { createInterface } = require("node:readline");
const fs = require("node:fs");
const path = require("node:path");
const { defaultSettings,sanitize,emptyReading,reduceReading } = require("./state.cjs");
const {dragBounds,HANDLES}=require("./drag.cjs");
const root = path.resolve(__dirname,"..");
// Keep the existing profile location even after adding a display product name.
const profilePath=path.join(app.getPath("appData"),"bitcraft-prospecting-overlay");
fs.mkdirSync(profilePath,{recursive:true});
app.setPath("userData",profilePath);
let panel,overlay,settings,state=emptyReading(),child=null,demoTimer=null,saveTimer=null,closing=false;
let hotkeyRegistered=false,editing=null,drag=null;
const configPath=()=>path.join(app.getPath("userData"),"overlay-settings.json");
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
function initialBounds(display){
  const b=display.bounds;
  return {x:b.x+b.width-300,y:b.y+20,width:280,height:280};
}
function loadSettings(){
  const defaults={...defaultSettings,bounds:initialBounds(screen.getPrimaryDisplay())};
  try {
    const s=sanitize(JSON.parse(fs.readFileSync(configPath(),"utf8")),defaults);
    const overlap=screen.getAllDisplays().some(d=>s.bounds.x<d.bounds.x+d.bounds.width&&s.bounds.x+s.bounds.width>d.bounds.x&&s.bounds.y<d.bounds.y+d.bounds.height&&s.bounds.y+s.bounds.height>d.bounds.y);
    return overlap?s:{...s,bounds:defaults.bounds};
  } catch {return defaults;}
}
function persist(){
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>{try{fs.writeFileSync(configPath(),JSON.stringify(settings,null,2));}catch(e){console.error("Settings save failed",e.message);}},180);
}
function snapshot(){
  return {settings,state,displays:screen.getAllDisplays().map(d=>({id:d.id,label:d.label||("Display "+d.id),bounds:d.bounds,scaleFactor:d.scaleFactor})),hotkeyRegistered};
}
function send(){
  const payload=snapshot();
  for(const w of [panel,overlay]) if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed()) w.webContents.send("state",payload);
}
function createWindows(){
  const prefs={preload:path.join(__dirname,"preload.cjs"),contextIsolation:true,nodeIntegration:false,sandbox:true};
  panel=new BrowserWindow({width:520,height:840,minWidth:440,minHeight:550,title:"Prospecting Overlay",
    backgroundColor:"#111b22",show:false,webPreferences:prefs,autoHideMenuBar:true,icon:path.join(root,"assets","icon.png")});
  overlay=new BrowserWindow({...settings.bounds,frame:false,transparent:true,hasShadow:false,
    alwaysOnTop:true,skipTaskbar:true,focusable:settings.border,resizable:false,movable:false,
    maximizable:false,minimizable:false,fullscreenable:false,show:false,webPreferences:{...prefs,backgroundThrottling:false}});
  overlay.setIgnoreMouseEvents(!settings.border);
  editing=settings.border;
  overlay.setAlwaysOnTop(true,"screen-saver");
  // Only calibration mode accepts mouse input; no game process integration.
  for(const w of [panel,overlay]){
    w.webContents.setWindowOpenHandler(()=>({action:"deny"}));
    w.webContents.on("will-navigate",e=>e.preventDefault());
  }
  panel.loadFile(path.join(root,"ui","panel.html"));
  overlay.loadFile(path.join(root,"ui","overlay.html"));
  panel.once("ready-to-show",()=>panel.show());
  overlay.once("ready-to-show",()=>{applyOverlay();send();});
  panel.on("closed",()=>{panel=null;if(!closing)app.quit();});
}
function applyOverlay(){
  if(!overlay||overlay.isDestroyed())return;
  if(editing!==settings.border){
    editing=settings.border;
    overlay.setIgnoreMouseEvents(!editing);
    overlay.setFocusable(editing);
  }
  if(!settings.border||!settings.visible)drag=null;
  if(JSON.stringify(overlay.getBounds())!==JSON.stringify(settings.bounds)) overlay.setBounds(settings.bounds);
  if(settings.visible){if(!overlay.isVisible())overlay.showInactive();}
  else overlay.hide();
}
function updateSettings(patch){
  settings=sanitize(patch,settings);
  applyOverlay();persist();send();
  return snapshot();
}
function stopFeed(){
  if(demoTimer){clearInterval(demoTimer);demoTimer=null;}
  if(child){const c=child;child=null;c.kill();}
  state=emptyReading();send();
}
function startDemo(){
  stopFeed();
  state={...emptyReading(),mode:"demo",status:"Demo · synthetic data",player:{x:0,z:0},target:{x:-105,z:80},
    distance:28,step:1,total:4,note:"Synthetic target. No relay connection."};
  send();
}
function liveStart(){
  stopFeed();
  if(!settings.character){state={...emptyReading(),status:"Enter your character name"};send();return;}
  state={...emptyReading(),mode:"live",status:"Connecting…"};send();
  const args=["--character",settings.character];
  if(settings.region)args.push("--region",settings.region);
  // Electron supplies Node.js; the installed app never needs a system Node executable.
  let proc;
  try{proc=launchBackend(args);}catch(error){
    state={...emptyReading(),status:"Backend failed to start",detail:error.message};send();return;
  }
  child=proc;
  const active=()=>child===proc&&!closing;
  createInterface({input:proc.stdout}).on("line",line=>{
    if(!active())return;
    try{state=reduceReading(state,JSON.parse(line));send();}
    catch(e){state={...state,note:"Unrecognized backend output",detail:e.message};send();}
  });
  createInterface({input:proc.stderr}).on("line",line=>{
    if(!active())return;
    const connected=line.includes("Subscription applied");
    state={...state,status:connected?"Waiting for prospecting":state.status,detail:line.slice(0,1400)};
    send();
  });
  proc.on("error",(...error)=>{
    if(!active())return;
    child=null;state={...emptyReading(),status:"Backend failed to start",detail:error.map(String).join(" ")+" — try reinstalling the app."};send();
  });
  proc.on("exit",(code)=>{
    if(!active())return;
    child=null;
    const detail=state.detail;
    state={...emptyReading(),status:"Disconnected"+(code!==0?" (backend error)":""),detail};send();
  });
}
function verify(event){if(event.sender!==panel?.webContents)throw new Error("Settings action not permitted");}
ipcMain.on("overlay-drag",(e,phase,handle)=>{
  if(e.sender!==overlay?.webContents||!settings?.border||!settings?.visible)return;
  if(phase==="start"){
    if(HANDLES.has(handle))drag={handle,bounds:{...settings.bounds},cursor:screen.getCursorScreenPoint()};
    return;
  }
  if(phase==="cancel"){drag=null;return;}
  if(!drag||!["move","end"].includes(phase))return;
  const cursor=screen.getCursorScreenPoint();
  const bounds=dragBounds(drag.bounds,drag.handle,cursor.x-drag.cursor.x,cursor.y-drag.cursor.y);
  if(bounds&&Object.keys(bounds).some(k=>bounds[k]!==settings.bounds[k]))updateSettings({bounds});
  if(phase==="end")drag=null;
});
ipcMain.handle("get-state",()=>snapshot());
ipcMain.handle("settings",(e,patch)=>{verify(e);return updateSettings(patch);});
ipcMain.handle("action",(e,action,value)=>{
  verify(e);
  switch(action){
    case "connect":liveStart();break;
    case "demo":startDemo();break;
    case "stop":stopFeed();break;
    case "demo-next-step":
      if(state.mode==="demo"){
        state={...state,step:(state.step+1)%state.total};send();
      }break;
    case "demo-move":
      if(state.mode==="demo"){
        const dx=clamp(Number(value?.x)||0,-30,30),dz=clamp(Number(value?.z)||0,-30,30);
        state={...state,player:{x:state.player.x+dx,z:state.player.z+dz}};send();
      }break;
    case "preset": {
      const d=screen.getAllDisplays().find(d=>String(d.id)===String(value))||screen.getPrimaryDisplay();
      const b=d.bounds,w=settings.bounds.width,h=settings.bounds.height;
      updateSettings({bounds:{x:b.x+b.width-w-20,y:b.y+20,width:w,height:h},border:true,visible:true});break;
    }
    case "center-cursor": {
      const p=screen.getCursorScreenPoint(),w=settings.bounds.width,h=settings.bounds.height;
      updateSettings({bounds:{...settings.bounds,x:p.x-Math.round(w/2),y:p.y-Math.round(h/2)},border:true,visible:true});break;
    }
    case "reset-calibration":
      updateSettings({worldUnitsAcross:defaultSettings.worldUnitsAcross,flipZ:false,shape:"circle",border:true});break;
    default:throw new Error("Unknown action");
  }
  return snapshot();
});
app.whenReady().then(async()=>{
  if(process.argv.includes("--backend-self-test")){
    try{await backendSelfTest();console.log("Bundled backend self-test passed");app.exit(0);}
    catch(error){console.error(error);app.exit(1);}
    return;
  }
  if(process.platform==="win32")app.setAppUserModelId("io.github.bitcraftprospecting.overlay");
  settings=loadSettings();
  createWindows();
  hotkeyRegistered=globalShortcut.register("CommandOrControl+Shift+O",()=>updateSettings({visible:!settings.visible}));
  const onScreens=()=>send();
  screen.on("display-added",onScreens);screen.on("display-removed",onScreens);screen.on("display-metrics-changed",onScreens);
});
app.on("before-quit",()=>{closing=true;stopFeed();clearTimeout(saveTimer);if(settings)try{fs.writeFileSync(configPath(),JSON.stringify(settings,null,2));}catch{};globalShortcut.unregisterAll();});
app.on("window-all-closed",()=>app.quit());
