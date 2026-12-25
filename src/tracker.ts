import { estimateTarget, toWorldPosition } from "./geometry.ts";
import { requireId, type Change, type Row } from "./protocol.ts";

// The relay uses named products in snapshots and positional products
// in live deltas, including nested Timestamp values.
function canonicalTimestamp(value: unknown): string {
  if (Array.isArray(value) && value.length === 1) return canonicalTimestamp(value[0]);
  if (value && typeof value === "object") {
    const inner = (value as Row).__timestamp_micros_since_unix_epoch__;
    if (inner !== undefined) return canonicalTimestamp(inner);
  }
  return typeof value === "string" || typeof value === "number" || typeof value === "bigint"
    ? String(value) : JSON.stringify(value) ?? "";
}

export class Tracker {
  private mobile: Row | undefined;
  private prospect: Row | undefined;
  private previousSignature: string | undefined;
  private target: ReturnType<typeof estimateTarget> = null;

  private entityId: string;
  private assumeInitialPosition: boolean;

  constructor(entityId: string, assumeInitialPosition = false) {
    this.entityId = entityId;
    this.assumeInitialPosition = assumeInitialPosition;
  }

  apply(changes: Change[], snapshot = false): Row[] {
    // Apply the entire transaction before deriving the reading, independent
    // of the order of table updates within that transaction.
    const events: Row[] = [];
    let prospectChanged = false;
    let moved = false;
    const oldDimension = this.mobile?.dimension;
    for (const change of changes) {
      if (!["mobile_entity_state", "prospecting_state"].includes(change.table)) continue;
      const selected = (row: Row) => requireId(row.entity_id) === this.entityId;
      const remove = change.deletes.some(selected);
      const insert = change.inserts.filter(selected).at(-1);
      if (change.table === "mobile_entity_state") {
        if (remove) this.mobile = undefined;
        if (insert) this.mobile = insert;
        moved ||= remove || !!insert;
      } else {
        if (remove) this.prospect = undefined;
        if (insert) this.prospect = insert;
        prospectChanged ||= remove || !!insert;
      }
    }
    if (prospectChanged && !this.prospect) {
      this.target = null;
      this.previousSignature = undefined;
      events.push({ type: "prospecting-ended" });
      return events;
    }
    const pos = this.position();
    if (moved && oldDimension !== undefined && this.mobile?.dimension !== oldDimension) {
      this.target = null;
      events.push({ type: "target-cleared", reason: "Player dimension changed or position disappeared." });
    }
    if (prospectChanged && this.prospect) {
      const p = this.prospect;
      const angles = Array.isArray(p.next_crumb_angle) ? p.next_crumb_angle.map(Number) : [];
      const distance = typeof p.to_next_node === "number" ? p.to_next_node : NaN;
      const signature = JSON.stringify([p.crumb_trail_entity_id, p.ongoing_step,
        canonicalTimestamp(p.last_prospection_timestamp), angles, p.to_next_node]);
      if (signature !== this.previousSignature) {
        this.previousSignature = signature;
        this.target = pos && (!snapshot || this.assumeInitialPosition)
          ? estimateTarget(pos, angles, distance) : null;
        events.push({
          type: "reading", snapshot,
          playerId: this.entityId,
          prospectingId: p.prospecting_id,
          trailId: String(p.crumb_trail_entity_id),
          completedSteps: p.completed_steps,
          ongoingStep: p.ongoing_step,
          totalSteps: p.total_steps,
          timestamp: p.last_prospection_timestamp,
          anglesRadians: angles,
          distanceSmallHexTiles: Number.isFinite(distance) ? distance : null,
          playerWorld: pos,
          target: this.target,
          note: snapshot && !this.assumeInitialPosition
            ? "Initial clue may be stale. Perform a prospecting action to establish its origin."
            : !pos ? "No mobile position available."
            : !this.target ? "No unambiguous target estimate."
            : "Estimated only; validate in game."
        });
      }
    }
    if (moved && pos && this.target && !events.some(e => e.type === "reading")) {
      const target = this.target.nearestHex.world;
      events.push({ type: "position", playerWorld: pos,
        targetWorld: target, offset: { x: target.x - pos.x, z: target.z - pos.z } });
    }
    if (snapshot && !this.prospect) events.push({ type: "waiting-for-prospecting" });
    return events;
  }

  private position() {
    if (!this.mobile) return null;
    const x = Number(this.mobile.location_x), z = Number(this.mobile.location_z);
    return Number.isFinite(x) && Number.isFinite(z) ? toWorldPosition(x, z) : null;
  }
}
