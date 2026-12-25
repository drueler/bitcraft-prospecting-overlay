const canvas=document.getElementById("marker");
const editor=document.getElementById("editor");
const motion=new MarkerMotion();
let last=null,scheduled=false,pointer=null;
function finishDrag(phase){
  if(pointer===null)return;
  const id=pointer;pointer=null;
  window.desktop.drag(phase);
  if(editor.hasPointerCapture(id))editor.releasePointerCapture(id);
}
editor.addEventListener("pointerdown",event=>{
  if(event.button!==0||pointer!==null||!last?.settings.border)return;
  event.preventDefault();
  pointer=event.pointerId;editor.setPointerCapture(pointer);
  window.desktop.drag("start",event.target.dataset.handle||"move");
});
editor.addEventListener("pointermove",event=>{
  if(event.pointerId!==pointer)return;
  if(!(event.buttons&1)){finishDrag("end");return;}
  window.desktop.drag("move");
});
editor.addEventListener("pointerup",event=>{if(event.pointerId===pointer)finishDrag("end");});
editor.addEventListener("pointercancel",()=>finishDrag("cancel"));
editor.addEventListener("lostpointercapture",()=>finishDrag("cancel"));
window.addEventListener("blur",()=>finishDrag("cancel"));
function draw(now){
  scheduled=false;
  if(!last)return;
  const {settings:s}=last,state=motion.sample(now),w=window.innerWidth,h=window.innerHeight,dpr=window.devicePixelRatio||1;
  const pixelWidth=Math.round(w*dpr),pixelHeight=Math.round(h*dpr);
  if(canvas.width!==pixelWidth||canvas.height!==pixelHeight){canvas.width=pixelWidth;canvas.height=pixelHeight;}
  const c=canvas.getContext("2d");c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h);
  const cx=w/2,cy=h/2;
  if(s.border){
    c.strokeStyle="#68efd6";c.lineWidth=1.5;c.setLineDash([5,4]);
    c.beginPath();if(s.shape==="circle")c.ellipse(w/2,h/2,Math.max(1,w/2-2),Math.max(1,h/2-2),0,0,Math.PI*2);else c.rect(2,2,w-4,h-4);c.stroke();
    c.setLineDash([]);c.strokeStyle="#68efd6cc";c.beginPath();c.moveTo(cx-9,cy);c.lineTo(cx+9,cy);c.moveTo(cx,cy-9);c.lineTo(cx,cy+9);c.stroke();
    c.font="600 11px Segoe UI, sans-serif";c.textAlign="center";c.fillStyle="#68efd6";c.strokeStyle="#14231f";c.lineWidth=3;
    c.strokeText("Calibration",w/2,22);c.fillText("Calibration",w/2,22);
  }
  Projection.drawMarker(c,Projection.markerFor(state,w,h,s),w,h,s.shape);
  if(motion.active(now))requestDraw();
}
function update(data){
  last=data;motion.update(data.state,performance.now());
  const edit=data.settings.border&&data.settings.visible;
  if(!edit)finishDrag("cancel");
  editor.hidden=!edit;document.documentElement.classList.toggle("editing",edit);
  requestDraw();
}
function requestDraw(){if(!scheduled){scheduled=true;requestAnimationFrame(draw);}}
window.desktop.onState(update);window.desktop.getState().then(update);window.addEventListener("resize",requestDraw);
