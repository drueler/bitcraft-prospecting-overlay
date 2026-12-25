import test from "node:test";
import { createRequire } from "node:module";
const requireProjection = createRequire(import.meta.url)("../ui/projection.js");
import assert from "node:assert/strict";
import { centerAngle, estimateTarget, fromAxial, hexDistance, toWorldPosition } from "../src/geometry.ts";
import { decodeMessage, requireId } from "../src/protocol.ts";
import { Tracker } from "../src/tracker.ts";

const ID = "9007199254740993";
const mobile = { entity_id: ID, location_x: 10000, location_z: 10000, dimension: 1 };
const clue = { entity_id: ID, prospecting_id: 4, crumb_trail_entity_id: "19", ongoing_step: 1,
  next_crumb_angle: [-0.1, 0.1], to_next_node: 12, last_prospection_timestamp: "1" };
const change = (table: string, inserts: Record<string, unknown>[], deletes: Record<string, unknown>[] = []) =>
  ({ table, inserts, deletes });

test("preserves unsigned 64-bit IDs on nested wire rows", () => {
  const wire = '{"InitialSubscription":{"database_update":{"tables":[{"table_name":"prospecting_state","updates":[{"inserts":["{\\"entity_id\\":9007199254740993,\\"to_next_node\\":2.5,\\"next_crumb_angle\\":[0]}"],"deletes":[]}]}]}}}';
  const m = decodeMessage(wire);
  assert.equal(m.kind, "snapshot");
  if (m.kind === "snapshot") {
    assert.equal(m.changes[0].inserts[0].entity_id, ID);
    assert.equal(m.changes[0].inserts[0].to_next_node, 2.5);
  }
  assert.throws(() => requireId(9007199254740993));
  assert.throws(() => requireId("18446744073709551616"));
  assert.throws(() => requireId("1 OR 1=1"));
});

test("decodes relay greeting, committed transactions and subscription errors", () => {
  assert.deepEqual(decodeMessage('{"IdentityToken":{"token":"secret"}}'), { kind: "greeting" });
  const wire = JSON.stringify({ TransactionUpdate: { status: { Committed: { tables: [
    { table_name: "prospecting_state", updates: [{ inserts: [JSON.stringify(clue)], deletes: [] }] }
  ] } } } });
  const m = decodeMessage(wire);
  assert.equal(m.kind, "update");
  if (m.kind === "update") assert.deepEqual(m.changes[0].inserts[0], clue);
  assert.equal(decodeMessage('{"SubscriptionError":{"error":"denied"}}').kind, "error");
  assert.throws(() => decodeMessage('{"InitialSubscription":{}}'));
});

test("takes circular mean across angular wrap", () => {
  assert.ok(Math.abs(Math.abs(centerAngle([3.1, -3.1])!) - Math.PI) < 1e-6);
  assert.equal(centerAngle([]), null);
  assert.equal(centerAngle([0, Math.PI]), null);
});

test("estimates exact center for synthetic fractional-position hex clues", () => {
  const fractional = fromAxial(5.1, 8.2);
  const origin = fromAxial(5, 8);
  for (const [q,r] of [[15,8], [5,19], [1,2], [8,10], [2,18]]) {
    const expected = fromAxial(q,r);
    const angle = Math.atan2(expected.z-origin.z, expected.x-origin.x);
    const distance = hexDistance(fractional, expected);
    const result = estimateTarget(fractional, [angle-0.08, angle+0.08], distance);
    assert.ok(result);
    assert.equal(result.nearestHex.q, q);
    assert.equal(result.nearestHex.r, r);
    assert.ok(Math.abs(result.hexDistanceResidual) < 1e-8);
  }
});

test("uses raw fixed-point offset coordinate conversion", () => {
  const a = toWorldPosition(10000, 10000), b = fromAxial(5,10);
  assert.deepEqual(a,b);
});

test("initial snapshot does not invent a target; live clue pins position", () => {
  const t = new Tracker(ID);
  const initial = t.apply([change("prospecting_state",[clue]),change("mobile_entity_state",[mobile])],true);
  assert.equal(initial[0].target,null);
  const p2 = {...clue,last_prospection_timestamp:"2"};
  const reading = t.apply([change("prospecting_state",[p2],[clue])])[0];
  assert.equal(reading.type,"reading");
  assert.ok(reading.target);
  const moved = t.apply([change("mobile_entity_state",[{...mobile,location_x:12000}],[mobile])])[0];
  assert.equal(moved.type,"position");
  assert.deepEqual(moved.targetWorld,(reading.target as any).nearestHex.world);
  assert.deepEqual(t.apply([change("prospecting_state",[],[p2])]),[{type:"prospecting-ended"}]);
});

test("applies complete transaction before generating estimate", () => {
  const t = new Tracker(ID);
  const events = t.apply([change("prospecting_state",[clue]),change("mobile_entity_state",[mobile])]);
  assert.ok(events[0].target);
  assert.deepEqual(events[0].playerWorld,toWorldPosition(mobile.location_x,mobile.location_z));
});

test("maps positional SATS products in live transaction updates", () => {
  const p = [ID, 4, "19", 2, 2, 4, [-2.2449663,-1.8284272],
    { __timestamp_micros_since_unix_epoch__: "1798236796410882" }, 0, 30.492];
  const m = [ID, "5", "100", 10000, 10000, 10000, 10000, 1, false, 0, 0, 0];
  const wire = JSON.stringify({ TransactionUpdateLight: { update: { tables: [
    { table_name: "prospecting_state", updates: [{ inserts: [JSON.stringify(p)], deletes: [] }] },
    { table_name: "mobile_entity_state", updates: [{ inserts: [m], deletes: [] }] },
    { table_name: "unrelated_state", updates: [{ inserts: [null], deletes: [] }] },
  ] } } });
  const msg = decodeMessage(wire);
  assert.equal(msg.kind, "update");
  if (msg.kind === "update") {
    assert.equal(msg.changes.length, 2);
    assert.deepEqual(msg.changes[0].inserts[0].next_crumb_angle, p[6]);
    assert.equal(msg.changes[0].inserts[0].to_next_node, 30.492);
    assert.equal(msg.changes[1].inserts[0].location_x, 10000);
    const reading = new Tracker(ID).apply(msg.changes)[0];
    assert.ok(reading.target);
  }
});

test("handles doubly encoded named rows and diagnoses unexpected shapes", () => {
  const wrap = (row: unknown) => JSON.stringify({ TransactionUpdateLight: { update: { tables: [
    { table_name: "prospecting_state", updates: [{ inserts: [row], deletes: [] }] },
  ] } } });
  const m = decodeMessage(wrap(JSON.stringify(JSON.stringify(clue))));
  assert.equal(m.kind, "update");
  if (m.kind === "update") assert.deepEqual(m.changes[0].inserts[0], clue);
  assert.throws(() => decodeMessage(wrap([1,2])), /prospecting_state inserts\[0\], shape=array\(2\)/);
});

test("named and positional timestamp representations do not create false fresh readings", () => {
  const t = new Tracker(ID);
  const first = {...clue,last_prospection_timestamp:{__timestamp_micros_since_unix_epoch__:1798236937747072}};
  const initial = t.apply([change("mobile_entity_state",[mobile]),change("prospecting_state",[first])],true);
  assert.equal(initial[0].target,null);
  const equivalent = {...first,last_prospection_timestamp:[1798236937747072]};
  assert.deepEqual(t.apply([change("prospecting_state",[equivalent],[first])]),[]);
  const next = {...equivalent,last_prospection_timestamp:[1798236937747073]};
  const events = t.apply([change("prospecting_state",[next],[equivalent])]);
  assert.equal(events[0].type,"reading");
  assert.ok(events[0].target);
});

test("search circle conversion agrees with small-hex center spacing", () => {
  const a = fromAxial(0, 0), b = fromAxial(10, 0);
  // Browser projection has the same radius as ten adjacent small-hex center distances.
  const { SEARCH_RADIUS_WORLD } = requireProjection;
  assert.ok(Math.abs(Math.hypot(b.x-a.x,b.z-a.z)-SEARCH_RADIUS_WORLD) < 1e-10);
});
