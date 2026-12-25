/* Shared pure projection: browser and Node tests. Screen units are Electron DIPs. */
(function () {
  const MARKER_COLORS = Object.freeze({
    Mint:"#65e0bf", Red:"#ff626d", Orange:"#ffad54", Yellow:"#ffe65e",
    Blue:"#64bafe", Purple:"#c59aff", White:"#ffffff"
  });
  function project(offset, width, height, config) {
    if (!offset || !Number.isFinite(offset.x) || !Number.isFinite(offset.z)) return null;
    const { worldUnitsAcross, flipZ, shape } = config;
    if (!Number.isFinite(worldUnitsAcross) || worldUnitsAcross <= 0 || width < 20 || height < 20) return null;
    const scale = width / worldUnitsAcross;
    const dx = offset.x * scale;
    const dy = offset.z * scale * (flipZ ? 1 : -1);
    const cx = width / 2, cy = height / 2;
    const margin = 18;
    // Intersect ray with a conservative edge inset from the minimap center.
    let fraction = 1;
    if (shape === "circle") {
      const rx = Math.max(1, width / 2 - margin), ry = Math.max(1, height / 2 - margin);
      const radius = Math.hypot(dx/rx,dy/ry);
      if (radius > 1) fraction = 1/radius;
    } else {
      if (dx > 0) fraction = Math.min(fraction, (width-margin-cx)/dx);
      if (dx < 0) fraction = Math.min(fraction, (margin-cx)/dx);
      if (dy > 0) fraction = Math.min(fraction, (height-margin-cy)/dy);
      if (dy < 0) fraction = Math.min(fraction, (margin-cy)/dy);
      fraction = Math.max(0, fraction);
    }
    return { x: cx + dx * fraction, y: cy + dy * fraction, cx, cy,
      rawX: cx + dx, rawY: cy + dy,
      clamped: fraction < 0.9999, arrowDegrees: Math.atan2(dy,dx)*180/Math.PI + 90 };
  }
  // From the small-hex axial geometry in src/geometry.ts: adjacent centers
  // are sqrt(3) * (10/3) world units apart.
  const SEARCH_RADIUS_WORLD = 10 * Math.sqrt(3) * (10 / 3);
  function markerFor(state, width, height, config) {
    if (!state.player || !state.target) return null;
    const p = project({x:state.target.x-state.player.x,z:state.target.z-state.player.z},width,height,config);
    if (!p) return null;
    const final = Number.isInteger(state.step) && Number.isInteger(state.total) &&
      state.total > 0 && state.step === state.total - 1;
    const inside = config.shape === "circle"
      ? ((p.rawX-width/2)/(width/2))**2 + ((p.rawY-height/2)/(height/2))**2 <= 1
      : p.rawX >= 0 && p.rawX <= width && p.rawY >= 0 && p.rawY <= height;
    return {...p, kind: final ? "crosshair" : "area",
      color: MARKER_COLORS[final ? config.crosshairColor : config.circleColor] || MARKER_COLORS.Mint,
      radius: final ? 0 : SEARCH_RADIUS_WORLD * width / config.worldUnitsAcross,
      arrow: final ? p.clamped : !inside};
  }
  function drawMarker(c, p, width, height, shape, symbolScale=1) {
    if (!p) return;
    const color=p.color||MARKER_COLORS.Mint;
    const stroke=(path,lineWidth,color)=>{c.beginPath();path();c.lineWidth=lineWidth;c.strokeStyle=color;c.stroke();};
    // The search circle must stay centered on its real projected world position,
    // even when its center is off-map. Clip, rather than shifting the area.
    if (p.kind === "area") {
      c.save();c.beginPath();
      if(shape==="circle") c.ellipse(width/2,height/2,width/2,height/2,0,0,Math.PI*2);
      else c.rect(0,0,width,height);
      c.clip();
      const circle=()=>c.arc(p.rawX,p.rawY,p.radius,0,Math.PI*2);
      c.beginPath();circle();c.fillStyle=color+"28";c.fill();
      stroke(circle,3*symbolScale,"#09231f");stroke(circle,1.5*symbolScale,color);
      c.restore();
    }
    if(p.arrow || p.kind==="crosshair"){
      c.save();c.translate(p.x,p.y);c.scale(symbolScale,symbolScale);
      if(p.arrow){
        c.rotate(p.arrowDegrees*Math.PI/180);
        const arrow=()=>{c.moveTo(0,-12);c.lineTo(9,8);c.lineTo(0,4);c.lineTo(-9,8);c.closePath();};
        c.beginPath();arrow();c.fillStyle=color;c.fill();stroke(arrow,2,"#102322");
      }else{
        const circle=()=>c.arc(0,0,9,0,Math.PI*2);
        c.beginPath();circle();c.fillStyle=color+"28";c.fill();
        stroke(circle,4,"#09231f");stroke(circle,2,color);
        const cross=()=>{c.moveTo(-14,0);c.lineTo(-5,0);c.moveTo(5,0);c.lineTo(14,0);c.moveTo(0,-14);c.lineTo(0,-5);c.moveTo(0,5);c.lineTo(0,14);};
        stroke(cross,4,"#09231f");stroke(cross,2,color);
        c.fillStyle="#e5fff8";c.beginPath();c.arc(0,0,2,0,Math.PI*2);c.fill();
      }
      c.restore();
    }
  }
  const api = { project, markerFor, drawMarker, SEARCH_RADIUS_WORLD, MARKER_COLORS };
  if (typeof module !== "undefined") module.exports = api;
  else window.Projection = api;
})();
