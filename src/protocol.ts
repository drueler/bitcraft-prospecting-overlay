export type Row = Record<string, unknown>;
export type Change = { table: string; inserts: Row[]; deletes: Row[] };

// SATS JSON encodes u64 IDs as numeric literals, including > 2^53.
// Node 24 exposes the original JSON source to a reviver.
export function parseJSON(text: string): unknown {
  return JSON.parse(text, (_key, value, context) => {
    if (typeof value === "number" && Number.isInteger(value) && !Number.isSafeInteger(value)
      && context?.source && /^-?\d+$/.test(context.source)) {
      return context.source;
    }
    return value;
  });
}

export function record(value: unknown): Row | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}

export function requireId(input: unknown): string {
  const value = typeof input === "bigint" ? input.toString()
    : typeof input === "number" && Number.isSafeInteger(input) ? String(input)
    : typeof input === "string" ? input : "";
  if (!/^\d{1,20}$/.test(value) || BigInt(value) > 18446744073709551615n) {
    throw new Error("Expected an unsigned 64-bit decimal entity ID.");
  }
  return BigInt(value).toString();
}

// Positional SATS products use the field order in the official Rust
// components.rs and regional TypeScript bindings. Named JSON rows are
// preferred; only map full tuples with a known layout.
const ROW_COLUMNS: Record<string, string[]> = {
  prospecting_state: [
    "entity_id", "prospecting_id", "crumb_trail_entity_id",
    "completed_steps", "ongoing_step", "total_steps", "next_crumb_angle",
    "last_prospection_timestamp", "contribution", "to_next_node",
  ],
  mobile_entity_state: [
    "entity_id", "chunk_index", "timestamp", "location_x", "location_z",
    "destination_x", "destination_z", "dimension", "is_walking",
    "_pad1", "_pad2", "_pad3",
  ],
};

function decodeRows(raw: unknown, table: string, operation: string): Row[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) throw new Error(`Unsupported JSON row list in ${table} ${operation}.`);
  return raw.map((row, index) => {
    // Some messages contain a JSON string; some contain a parsed product.
    // Accept an additional serialization layer if present.
    let value: unknown = row;
    for (let i = 0; i < 2 && typeof value === "string"; i++) {
      try { value = parseJSON(value); } catch { break; }
    }
    let result = record(value);
    const columns = ROW_COLUMNS[table];
    if (!result && Array.isArray(value) && columns?.length === value.length) {
      result = Object.fromEntries(columns.map((column, i) => [column, value[i]]));
    }
    if (result) {
      try {
        requireId(result.entity_id);
        if (operation === "deletes") return result;
        if (table === "prospecting_state" && Array.isArray(result.next_crumb_angle)
          && result.next_crumb_angle.every(v => typeof v === "number" && Number.isFinite(v))
          && typeof result.to_next_node === "number" && Number.isFinite(result.to_next_node)) return result;
        if (table === "mobile_entity_state" && Number.isInteger(result.location_x)
          && Number.isInteger(result.location_z) && Number.isInteger(result.dimension)) return result;
      } catch { /* report the row below */ }
    }
    // Do not silently skip a malformed player update or use a stale position.
    // Only the selected character's two subscribed tables reach this code.
    throw new Error(`Unsupported JSON row representation: ${table} ${operation}[${index}], `
      + `shape=${Array.isArray(value) ? "array(" + value.length + ")" : value === null ? "null" : typeof value}, `
      + `row=${JSON.stringify(row).slice(0, 1200)}`);
  });
}

export function decodeMessage(text: string) {
  const root = record(parseJSON(text));
  if (!root) throw new Error("Invalid relay response.");
  if ("IdentityToken" in root) return { kind: "greeting" as const };
  if ("SubscriptionError" in root) return { kind: "error" as const, details: root.SubscriptionError };
  if ("Error" in root) return { kind: "error" as const, details: root.Error };

  const isSnapshot = "InitialSubscription" in root;
  const txn = record(root.TransactionUpdate ?? root.TransactionUpdateLight);
  const snapshot = record(root.InitialSubscription);
  const status = record(txn?.status);
  // The v1 protocol nests committed updates under status.Committed.
  // Some relays use a direct database_update (including light updates).
  const committed = record(status?.Committed);
  const db = record(snapshot?.database_update ?? committed?.database_update
    ?? committed ?? txn?.database_update ?? txn?.update);
  if (!db || !Array.isArray(db.tables)) {
    if (isSnapshot) throw new Error("InitialSubscription had no recognizable database_update.tables.");
    if (txn && !status) throw new Error("Unhandled transaction update format.");
    if (status && "Committed" in status) throw new Error("Unhandled committed update format.");
    return { kind: "other" as const, keys: Object.keys(root) };
  }

  const changes: Change[] = [];
  for (const table of db.tables) {
    const t = record(table);
    if (!t || typeof t.table_name !== "string" || !Array.isArray(t.updates)) {
      throw new Error("Unsupported table update format.");
    }
    if (!Object.hasOwn(ROW_COLUMNS, t.table_name)) continue;
    const change: Change = { table: t.table_name, inserts: [], deletes: [] };
    for (const value of t.updates) {
      const u = record(value);
      if (!u) throw new Error("Unsupported query update.");
      change.inserts.push(...decodeRows(u.inserts, t.table_name, "inserts"));
      change.deletes.push(...decodeRows(u.deletes, t.table_name, "deletes"));
    }
    changes.push(change);
  }
  return { kind: isSnapshot ? "snapshot" as const : "update" as const, changes };
}
