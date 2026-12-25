const MIN_SIZE=80,MAX_SIZE=1600;
const HANDLES=new Set(["move","n","ne","e","se","s","sw","w","nw"]);
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
function dragBounds(bounds,handle,dx,dy){
  if(!HANDLES.has(handle)||!Number.isFinite(dx)||!Number.isFinite(dy))return null;
  dx=Math.round(dx);dy=Math.round(dy);
  let {x,y,width,height}=bounds;
  if(handle==="move")return {x:x+dx,y:y+dy,width,height};
  if(handle.includes("e"))width=clamp(width+dx,MIN_SIZE,MAX_SIZE);
  if(handle.includes("w")){const next=clamp(width-dx,MIN_SIZE,MAX_SIZE);x+=width-next;width=next;}
  if(handle.includes("s"))height=clamp(height+dy,MIN_SIZE,MAX_SIZE);
  if(handle.includes("n")){const next=clamp(height-dy,MIN_SIZE,MAX_SIZE);y+=height-next;height=next;}
  return {x,y,width,height};
}
module.exports={dragBounds,HANDLES};
