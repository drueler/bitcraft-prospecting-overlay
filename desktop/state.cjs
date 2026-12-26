const {MARKER_COLORS}=require("../ui/projection.js");
const minimapWidths = Object.freeze([500, 1000, 1500, 2000, 2500, 3000]);
const closestWidth = value => minimapWidths.reduce((best, width) =>
  Math.abs(width - value) < Math.abs(best - value) ? width : best);
const defaultSettings = {
  character: "", region: "", worldUnitsAcross: 500, flipZ: false,
  circleColor: "Mint", crosshairColor: "Mint",
  // Show editable calibration guides on first launch; saved choices override this.
  shape: "circle", border: true, visible: true,
  bounds: { x: 0, y: 0, width: 280, height: 280 }
};
const number = (n, fallback, min, max) =>
  typeof n === "number" && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
function sanitize(input, previous = defaultSettings) {
  input = input && typeof input === "object" ? input : {};
  const old = previous.bounds;
  const b = input.bounds && typeof input.bounds === "object" ? input.bounds : {};
  const bounds = {
    x: Math.round(number(b.x,old.x,-30000,30000)),
    y: Math.round(number(b.y,old.y,-30000,30000)),
    width: Math.round(number(b.width,old.width,80,1600)),
    height: Math.round(number(b.height,old.height,80,1600)),
  };
  return {
    character: typeof input.character === "string" ? input.character.trim().slice(0,100) : previous.character,
    region: typeof input.region === "string" && /^\d{0,5}$/.test(input.region) ? input.region : previous.region,
    // Convert legacy v0.1.0 scale or v0.1.1 custom width to the nearest available zoom.
    worldUnitsAcross: closestWidth(number(input.worldUnitsAcross,
      typeof input.scale === "number" && Number.isFinite(input.scale) && input.scale > 0
        ? bounds.width / number(input.scale,0.65,0.005,30)
        : previous.worldUnitsAcross,500,3000)),
    circleColor: Object.hasOwn(MARKER_COLORS,input.circleColor) ? input.circleColor : previous.circleColor,
    crosshairColor: Object.hasOwn(MARKER_COLORS,input.crosshairColor) ? input.crosshairColor : previous.crosshairColor,
    flipZ: typeof input.flipZ === "boolean" ? input.flipZ : previous.flipZ,
    shape: ["circle","rectangle"].includes(input.shape) ? input.shape : previous.shape,
    border: typeof input.border === "boolean" ? input.border : previous.border,
    visible: typeof input.visible === "boolean" ? input.visible : previous.visible,
    bounds
  };
}
const emptyReading = () => ({ mode:"idle", status:"Not connected", player:null, target:null, distance:null, step:null, total:null, note:"", detail:"" });
const point = p => p && Number.isFinite(p.x) && Number.isFinite(p.z) ? {x:p.x,z:p.z} : null;
function reduceReading(state, event) {
  switch (event.type) {
    case "reading":
      return {...state, status:event.target ? "Tracking target" : "Waiting for fresh reading",
        player:point(event.playerWorld),target:point(event.target?.nearestHex?.world),
        distance: Number.isFinite(event.distanceSmallHexTiles) ? event.distanceSmallHexTiles : null,
        step:event.ongoingStep ?? null,total:event.totalSteps ?? null,note:event.note || ""};
    case "position":
      return {...state, player:point(event.playerWorld), target:point(event.targetWorld)};
    case "prospecting-ended":
    case "target-cleared":
    case "waiting-for-prospecting":
      return {...state, status:"Waiting for prospecting",target:null,distance:null,step:null,total:null,note:event.reason || ""};
    default: return state;
  }
}
module.exports={ defaultSettings,sanitize,emptyReading,reduceReading };
