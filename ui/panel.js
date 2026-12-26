const $=id=>document.getElementById(id);
let last=null, screenKey="", cursorTimer=null,previewFrame=0;
const motion=new MarkerMotion();
const numeric=["worldUnitsAcross"];
const boundsKeys=["x","y","width","height"];
function sync(id,value){const el=$(id);if(document.activeElement===el&&el.tagName!=="SELECT"&&el.type!=="checkbox")return;if(el.type==="checkbox")el.checked=!!value;else el.value=String(value??"");}
function action(name,value){return window.desktop.action(name,value).then(render).catch(showError);}
function update(patch){return window.desktop.update(patch).then(render).catch(showError);}
function showError(e){$("detail").hidden=false;$("detail").textContent=String(e.message||e);}
function drawPreview(now=performance.now()){
  if(!last)return;
  const {settings:s}=last,state=motion.sample(now),canvas=$("preview"),rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
  const w=rect.width,h=rect.height;
  if(!w||!h)return;
  const pixelWidth=Math.round(w*dpr),pixelHeight=Math.round(h*dpr);
  if(canvas.width!==pixelWidth||canvas.height!==pixelHeight){canvas.width=pixelWidth;canvas.height=pixelHeight;}
  const c=canvas.getContext("2d");c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
  const factor=Math.min((w-12)/s.bounds.width,(h-12)/s.bounds.height);
  const mw=s.bounds.width*factor,mh=s.bounds.height*factor,ox=(w-mw)/2,oy=(h-mh)/2;
  c.save();c.translate(ox,oy);
  c.strokeStyle="#3b5963";c.lineWidth=1;
  c.beginPath();if(s.shape==="circle")c.ellipse(mw/2,mh/2,mw/2,mh/2,0,0,Math.PI*2);else c.rect(0,0,mw,mh);c.stroke();
  c.strokeStyle="#253d48";c.beginPath();c.moveTo(mw/2,5);c.lineTo(mw/2,mh-5);c.moveTo(5,mh/2);c.lineTo(mw-5,mh/2);c.stroke();
  const cx=mw/2,cy=mh/2;
  c.fillStyle="#c9d5db";c.beginPath();c.arc(cx,cy,2.5,0,Math.PI*2);c.fill();
  const marker=Projection.markerFor(state,s.bounds.width,s.bounds.height,s);
  if(marker){
    c.save();c.scale(factor,factor);
    Projection.drawMarker(c,marker,s.bounds.width,s.bounds.height,s.shape,0.65/factor);
    c.restore();
  }
  c.restore();
  if(motion.active(now))requestPreview();
}
function requestPreview(){if(!previewFrame)previewFrame=requestAnimationFrame(now=>{previewFrame=0;drawPreview(now);});}
function render(payload){
  if(!payload||!payload.settings)return;last=payload;
  const {settings:s,state,displays,hotkeyRegistered}=payload;
  motion.update(state,performance.now());
  ["character","region","shape","visible","border","flipZ","circleColor","crosshairColor",...numeric].forEach(k=>sync(k,s[k]));
  boundsKeys.forEach(k=>sync(k,s.bounds[k]));
  const key=JSON.stringify(displays);if(key!==screenKey){
    screenKey=key;const selected=$("display").value;$("display").replaceChildren();
    for(const d of displays){const option=document.createElement("option");option.value=d.id;option.textContent=d.label+" ("+d.bounds.width+"×"+d.bounds.height+")";$("display").append(option);}
    if(displays.some(d=>String(d.id)===selected))$("display").value=selected;
  }
  $("status").textContent=state.status;$("status-dot").className="dot"+(state.mode!=="idle"?" active":state.detail?" error":"");
  $("connect").disabled=state.mode==="live";$("stop").disabled=state.mode==="idle";$("demo").disabled=state.mode==="demo";
  $("demo-controls").hidden=state.mode!=="demo";
  $("detail").hidden=!state.detail;$("detail").textContent=state.detail||"";
  $("distance").textContent=state.distance==null?"—":state.distance.toFixed(2);
  $("step").textContent=state.step==null||state.total==null?"—":`Step ${Math.min(state.step+1,state.total)} / ${state.total}`;
  $("target").textContent=state.target?`${state.target.x.toFixed(1)} / ${state.target.z.toFixed(1)}`:"—";
  $("note").textContent=state.note||"Start prospecting to receive a reading.";
  $("hotkey").textContent=hotkeyRegistered?"Ctrl+Shift+O · toggle overlay":"Overlay hotkey unavailable";
  requestPreview();
}
for(const id of ["circleColor","crosshairColor"]){
  for(const name of Object.keys(Projection.MARKER_COLORS)){
    const option=document.createElement("option");option.value=name;option.textContent=name;$(id).append(option);
  }
}
for(const id of ["character","region","shape","visible","border","flipZ","circleColor","crosshairColor"]){
  $(id).addEventListener("change",()=>update({[id]:$(id).type==="checkbox"?$(id).checked:$(id).value}));
}
for(const id of numeric)$(id).addEventListener("change",()=>{if($(id).value!=="")update({[id]:Number($(id).value)});});
for(const id of boundsKeys)$(id).addEventListener("change",()=>{if($(id).value!=="")update({bounds:{[id]:Number($(id).value)}});});
$("connect").onclick=async()=>{await update({character:$("character").value,region:$("region").value});action("connect");};
$("demo-next").onclick=()=>action("demo-next-step");
$("demo").onclick=()=>action("demo");$("stop").onclick=()=>action("stop");$("preset").onclick=()=>action("preset",$("display").value);
$("reset").onclick=()=>action("reset-calibration");
$("cursor").onclick=()=>{
  if(cursorTimer)return;
  let seconds=3;$("cursor").disabled=true;$("cursor").textContent="Move cursor to minimap center · "+seconds;
  cursorTimer=setInterval(()=>{
    seconds--;
    if(seconds>0){$("cursor").textContent="Move cursor to minimap center · "+seconds;return;}
    clearInterval(cursorTimer);cursorTimer=null;action("center-cursor");$("cursor").textContent="Center on cursor in 3 seconds";$("cursor").disabled=false;
  },1000);
};
for(const button of document.querySelectorAll("[data-move]"))button.onclick=()=>{const [x,z]=button.dataset.move.split(",").map(Number);action("demo-move",{x,z});};
window.desktop.onState(render);window.desktop.getState().then(render).catch(showError);
window.addEventListener("resize",requestPreview);
