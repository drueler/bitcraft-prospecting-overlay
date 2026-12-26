const test=require("node:test");
const assert=require("node:assert/strict");
const {project,markerFor,drawMarker,SEARCH_RADIUS_WORLD}=require("../ui/projection.js");
const {defaultSettings,sanitize,emptyReading,reduceReading}=require("../desktop/state.cjs");
const base={...defaultSettings,worldUnitsAcross:280};
test("projects cardinal directions with fixed center and optional vertical flip",()=>{
  let p=project({x:30,z:20},280,280,base);
  assert.equal(p.x,170);assert.equal(p.y,120);assert.equal(p.clamped,false);
  p=project({x:30,z:0},280,280,base);
  assert.equal(p.x,170);assert.equal(p.y,140);
  p=project({x:0,z:20},280,280,{...base,flipZ:true});assert.equal(p.y,160);
});
test("keeps off-map markers inside circular and rectangle edges",()=>{
  const p=project({x:1000,z:1000},280,280,base);
  assert.equal(p.clamped,true);assert.ok(Math.hypot(p.x-140,p.y-140)<=122.0001);
  const q=project({x:-1000,z:20},280,280,{...base,shape:"rectangle"});
  assert.equal(q.clamped,true);assert.ok(q.x>=17.9999);
});
test("zero displacement is center and invalid positions produce no marker",()=>{
  const p=project({x:0,z:0},280,280,base);
  assert.equal(p.x,140);assert.equal(p.y,140);
  assert.equal(project({x:NaN,z:1},280,280,base),null);
});
test("sanitizes calibration and supports partial window bounds updates",()=>{
  const s=sanitize({bounds:{x:-1200,width:9000},worldUnitsAcross:-9,shape:"invalid"});
  assert.equal(s.bounds.x,-1200);assert.equal(s.bounds.width,1600);assert.equal(s.bounds.height,280);
  assert.equal(s.worldUnitsAcross,500);assert.equal(s.shape,"circle");
  assert.equal(sanitize({bounds:{y:30}},s).bounds.x,-1200);
});
test("clears target at hunt end and retains absolute target during movement",()=>{
  let state=reduceReading(emptyReading(),{type:"reading",playerWorld:{x:0,z:0},target:{nearestHex:{world:{x:30,z:40}}},distanceSmallHexTiles:9,ongoingStep:1,totalSteps:4});
  assert.deepEqual(state.target,{x:30,z:40});
  state=reduceReading(state,{type:"position",playerWorld:{x:5,z:9},targetWorld:{x:30,z:40}});
  assert.deepEqual(state.target,{x:30,z:40});assert.deepEqual(state.player,{x:5,z:9});
  state=reduceReading(state,{type:"prospecting-ended"});assert.equal(state.target,null);
});
test("world span defines horizontal scale and remains constant on resize",()=>{
  const s={...defaultSettings,worldUnitsAcross:500};
  const a=project({x:125,z:0},280,280,s);
  const b=project({x:125,z:0},400,400,s);
  assert.equal(a.x,210);assert.equal(b.x,300);
  assert.equal(a.x/280,b.x/400);
  assert.equal(sanitize({bounds:{width:400}},s).worldUnitsAcross,500);
  assert.equal(project({x:125,z:0},280,280,{...s,worldUnitsAcross:1000}).x,175);
  assert.equal(project({x:100,z:0},280,280,{...s,worldUnitsAcross:0}),null);
});
test("migrates previous pixels-per-unit calibration using saved minimap width",()=>{
  const s=sanitize({scale:0.5,bounds:{width:300,height:300}});
  assert.equal(s.worldUnitsAcross,500);
  assert.equal(project({x:50,z:0},300,300,s).x,180);
  assert.equal(sanitize({worldUnitsAcross:800,scale:0.5},s).worldUnitsAcross,1000);
  assert.equal(Object.hasOwn(s,"scale"),false);
});

test("all six minimap width presets are accepted and legacy custom widths migrate",()=>{
  for(const width of [500,1000,1500,2000,2500,3000]){
    assert.equal(sanitize({worldUnitsAcross:width}).worldUnitsAcross,width);
  }
  assert.equal(sanitize({worldUnitsAcross:430.77}).worldUnitsAcross,500);
  assert.equal(sanitize({worldUnitsAcross:1700}).worldUnitsAcross,1500);
  assert.equal(sanitize({worldUnitsAcross:4000}).worldUnitsAcross,3000);
});
test("intermediate steps show a 10-hex circle and final step shows a crosshair",()=>{
  const state={player:{x:0,z:0},target:{x:20,z:15},total:4};
  for(const step of [0,1,2]){
    const p=markerFor({...state,step},280,280,defaultSettings);
    assert.equal(p.kind,"area");assert.ok(Math.abs(p.radius-SEARCH_RADIUS_WORLD*280/500)<1e-10);
  }
  const p=markerFor({...state,step:3},280,280,defaultSettings);
  assert.equal(p.kind,"crosshair");assert.equal(p.radius,0);
  assert.equal(markerFor({...state,step:0,total:1},280,280,defaultSettings).kind,"crosshair");
  assert.equal(markerFor({...state,step:null},280,280,defaultSettings).kind,"area");
  assert.equal(markerFor({...state,target:null},280,280,defaultSettings),null);
});
test("search radius changes proportionally with zoom and overlay width",()=>{
  const state={player:{x:0,z:0},target:{x:0,z:0},step:0,total:4};
  const a=markerFor(state,280,280,defaultSettings);
  for(const zoom of [500,1000,1500,2000,2500,3000]){
    const p=markerFor(state,280,280,{...defaultSettings,worldUnitsAcross:zoom});
    assert.ok(Math.abs(p.radius-a.radius*500/zoom)<1e-10);
  }
  assert.equal(markerFor(state,560,560,defaultSettings).radius,2*a.radius);
});
test("search area keeps its true center when partially outside the minimap",()=>{
  const state={player:{x:0,z:0},target:{x:260,z:0},step:1,total:4};
  const p=markerFor(state,280,280,defaultSettings);
  assert.equal(p.arrow,true);assert.equal(p.rawX,285.6);assert.ok(p.x<280);
  assert.ok(p.rawX-p.radius<280);
  const calls=[];
  const ctx=new Proxy({}, {get:(_,key)=>(...args)=>calls.push([key,...args]),set:()=>true});
  drawMarker(ctx,p,280,280,"circle");
  assert.ok(calls.some(([key])=>key==="clip"));
  assert.ok(calls.some(([key,x,y,r])=>key==="arc"&&x===p.rawX&&y===p.rawY&&r===p.radius));
});

const {Motion}=require("../ui/motion.js");
const {dragBounds}=require("../desktop/drag.cjs");
const {MARKER_COLORS}=require("../ui/projection.js");
const sampleState={mode:"live",step:0,total:4,player:{x:0,z:0},target:{x:100,z:100}};
test("motion interpolates between samples and settles exactly without extrapolating",()=>{
  const m=new Motion();
  m.update(sampleState,0);
  m.update({...sampleState,player:{x:10,z:20}},100);
  assert.deepEqual(m.sample(100).player,{x:0,z:0});
  assert.deepEqual(m.sample(150).player,{x:5,z:10});
  assert.equal(m.active(150),true);
  assert.deepEqual(m.sample(900).player,{x:10,z:20});
  assert.equal(m.active(900),false);
});
test("new movement samples retarget continuously; unrelated snapshots do not restart interpolation",()=>{
  const m=new Motion();m.update(sampleState,0);
  const state={...sampleState,player:{x:20,z:0}};
  m.update(state,100);m.update({...state,note:"unrelated"},125);
  assert.equal(m.sample(150).player.x,10);
  m.update({...state,player:{x:30,z:0}},150);
  assert.equal(m.sample(150).player.x,10);
  assert.equal(m.sample(190).player.x,20);
  assert.equal(m.sample(230).player.x,30);
});
test("new clues snap immediately and cleared targets disappear",()=>{
  const m=new Motion();m.update(sampleState,0);
  m.update({...sampleState,player:{x:20,z:0}},100);
  m.update({...sampleState,step:1,player:{x:20,z:0},target:{x:200,z:200}},125);
  assert.deepEqual(m.sample(125).player,{x:20,z:0});
  assert.equal(m.active(125),false);
  m.update({...sampleState,target:null},150);
  assert.equal(markerFor(m.sample(150),280,280,defaultSettings),null);
});
test("both marker types and associated arrows use independently saved colors",()=>{
  const config=sanitize({circleColor:"Red",crosshairColor:"Blue"});
  assert.equal(markerFor(sampleState,280,280,config).color,MARKER_COLORS.Red);
  const final=markerFor({...sampleState,step:3,target:{x:9999,z:0}},280,280,config);
  assert.equal(final.color,MARKER_COLORS.Blue);assert.equal(final.arrow,true);
  assert.equal(sanitize({circleColor:"invalid"},config).circleColor,"Red");
  assert.equal(sanitize({}).crosshairColor,"Mint");
  const fills=[];
  const ctx=new Proxy({}, {get:()=>()=>{},set:(_,k,v)=>{if(k==="fillStyle"||k==="strokeStyle")fills.push(v);return true;}});
  drawMarker(ctx,final,280,280,"circle");
  assert.ok(fills.includes(MARKER_COLORS.Blue));
});
test("moving and resizing use DIP deltas and preserve the opposite edges",()=>{
  const b={x:100,y:200,width:280,height:300};
  assert.deepEqual(dragBounds(b,"move",40,-50),{x:140,y:150,width:280,height:300});
  assert.deepEqual(dragBounds(b,"se",50,25),{x:100,y:200,width:330,height:325});
  assert.deepEqual(dragBounds(b,"nw",50,25),{x:150,y:225,width:230,height:275});
  assert.deepEqual(dragBounds(b,"ne",50,25),{x:100,y:225,width:330,height:275});
  assert.deepEqual(dragBounds(b,"sw",50,25),{x:150,y:200,width:230,height:325});
  assert.deepEqual(dragBounds(b,"w",1000,0),{x:300,y:200,width:80,height:300});
  assert.deepEqual(dragBounds(b,"n",0,-5000),{x:100,y:-1100,width:280,height:1600});
  assert.equal(dragBounds(b,"invalid",1,2),null);
  const small=sanitize({bounds:{width:80,height:80}});
  assert.equal(small.bounds.width,80);assert.equal(small.bounds.height,80);
});

test("legacy offsets and rotation are discarded while other calibration survives",()=>{
  const settings=sanitize({rotation:90,centerX:20,centerY:-30,bounds:{x:100,y:200,width:300,height:280},worldUnitsAcross:1500,circleColor:"Blue",flipZ:true});
  for(const key of ["rotation","centerX","centerY"])assert.equal(Object.hasOwn(settings,key),false);
  assert.deepEqual(settings.bounds,{x:100,y:200,width:300,height:280});
  assert.equal(settings.worldUnitsAcross,1500);assert.equal(settings.circleColor,"Blue");assert.equal(settings.flipZ,true);
  const p=project({x:30,z:20},300,280,settings);
  assert.equal(p.rawX,156);assert.equal(p.rawY,144);
});

test("calibration guides are enabled by default but preserve an explicit saved choice",()=>{
  assert.equal(defaultSettings.border,true);
  assert.equal(sanitize({}).border,true);
  assert.equal(sanitize({border:false}).border,false);
  const disabled=sanitize({border:false});
  assert.equal(sanitize({worldUnitsAcross:1000},disabled).border,false);
});
test("panel shows initial calibration checkbox and all six zoom tooltip mappings",()=>{
  const html=require("node:fs").readFileSync(require("node:path").join(__dirname,"../ui/panel.html"),"utf8");
  assert.match(html,/<input id="border" type="checkbox" checked>/);
  assert.match(html,/id="zoom-help"[^>]*role="tooltip"/);
  assert.match(html,/500 = Scrolled all the way in/);
  for(let scroll=1;scroll<=5;scroll++) {
    assert.ok(html.includes(`${500*(scroll+1)} = ${scroll} scroll${scroll===1?"":"s"} out`));
  }
});
