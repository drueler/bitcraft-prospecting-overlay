import { parseArgs } from "node:util";
import { decodeMessage, parseJSON, record, requireId } from "./protocol.ts";
import { Tracker } from "./tracker.ts";

const BASE = "https://relay.bitcraftsync.app";

function log(value: unknown) {
  console.log(JSON.stringify(value));
}
function status(text: string) { console.error(text); }

async function getJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return parseJSON(await response.text());
}

function positiveRegion(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || n > 62535) throw new Error("Invalid region ID.");
  return n;
}

async function resolvePlayer(name: string, region?: number) {
  const data = await getJson(`${BASE}/player?name=${encodeURIComponent(name)}`);
  if (!Array.isArray(data)) throw new Error("Unexpected player search response.");
  const matches = data.map(record).filter(p => p && typeof p.username === "string" &&
    p.username.toLowerCase() === name.toLowerCase() &&
    (!region || Number(p.region) === region));
  if (matches.length !== 1) throw new Error(matches.length
    ? "Multiple exact matches. Specify --region or use --entity-id and --region."
    : "No exact character match. Check spelling or use --entity-id and --region.");
  const row = matches[0]!;
  return { entityId: requireId(row.entity_id), region: positiveRegion(row.region) };
}

async function endpoint(region: number): Promise<string> {
  // Use the relay's published fleet mapping rather than guessing.
  const health = record(await getJson(`${BASE}/health`));
  const source = record(record(health?.sources)?.[`idc-${region}`]);
  if (!source || typeof source.database !== "string" || !Number.isInteger(source.port)) {
    throw new Error(`Region ${region} isn't listed in relay health.`);
  }
  if (source.connectivity !== "live") status(`Warning: relay connectivity is ${source.connectivity}.`);
  return `wss://relay.bitcraftsync.app:${source.port}/v1/database/${encodeURIComponent(source.database)}/subscribe?compression=None`;
}

function subscribe(url: string, entityId: string, probe: boolean, assume: boolean) {
  return new Promise<void>((resolve, reject) => {
    const tracker = new Tracker(entityId, assume);
    const ws = new WebSocket(url, "v1.json.spacetimedb");
    let stage = "connecting";
    let finished = false;
    let timer: ReturnType<typeof setTimeout>;
    const arm = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error(`Timed out while ${stage}.`)), ms);
    };
    const finish = (err?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      process.off("SIGINT", stop);
      try { ws.close(); } catch { /* already closed */ }
      err ? reject(err) : resolve();
    };
    const stop = () => finish();
    process.on("SIGINT", stop);
    arm(20000);
    ws.addEventListener("open", () => {
      stage = "waiting for relay identity";
      status("Connected. Waiting for identity greeting.");
      arm(20000);
    });
    ws.addEventListener("message", (event) => {
      if (finished || typeof event.data !== "string") return;
      try {
        const message = decodeMessage(event.data);
        if (message.kind === "error") {
          // Do not print credentials from the identity handshake.
          throw new Error(`Relay rejected subscription: ${JSON.stringify(message.details)}`);
        }
        if (message.kind === "greeting" && stage === "waiting for relay identity") {
          stage = "waiting for filtered subscription";
          ws.send(JSON.stringify({ Subscribe: { request_id: 1, query_strings: [
            `SELECT * FROM prospecting_state WHERE entity_id = ${entityId}`,
            `SELECT * FROM mobile_entity_state WHERE entity_id = ${entityId}`,
          ] } }));
          arm(45000);
        } else if (message.kind === "snapshot") {
          clearTimeout(timer);
          stage = "streaming";
          status("Subscription applied. Listening for prospecting actions.");
          for (const row of tracker.apply(message.changes, true)) log(row);
          if (probe) {
            log({ type: "probe-ok", entityId });
            finish();
          }
        } else if (message.kind === "update" && stage === "streaming") {
          for (const row of tracker.apply(message.changes)) log(row);
        } else if (message.kind === "other") {
          status(`Ignored relay message: ${message.keys.join(", ")}`);
        }
      } catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
    });
    ws.addEventListener("error", () => finish(new Error(`WebSocket error while ${stage}. Check relay availability and regional port access.`)));
    ws.addEventListener("close", (event) => finish(new Error(`Relay closed (${event.code}) while ${stage}.`)));
  });
}

function demo() {
  // Synthetic wire-format data, no network and no real player.
  const id = "9007199254740993";
  const tracker = new Tracker(id);
  const make = (kind: "InitialSubscription" | "TransactionUpdate", tables: unknown[]) =>
    JSON.stringify({ [kind]: kind === "InitialSubscription" ? { database_update: { tables } }
      : { status: { Committed: { tables } } } });
  const table = (name: string, inserts: unknown[], deletes: unknown[] = []) =>
    ({ table_name: name, updates: [{ inserts: inserts.map(v => JSON.stringify(v)), deletes: deletes.map(v => JSON.stringify(v)) }] });
  const mobile = { entity_id: id, location_x: 10000, location_z: 10000, dimension: 1 };
  const p = { entity_id: id, prospecting_id: 1, crumb_trail_entity_id: "123",
    completed_steps: 0, ongoing_step: 1, total_steps: 7, next_crumb_angle: [-0.1, 0.1],
    to_next_node: 12, last_prospection_timestamp: "synthetic-1" };
  const frames = [
    make("InitialSubscription", [table("mobile_entity_state", [mobile])]),
    make("TransactionUpdate", [table("prospecting_state", [p])]),
    make("TransactionUpdate", [table("mobile_entity_state", [{ ...mobile, location_x: 11000 }], [mobile])]),
    make("TransactionUpdate", [table("prospecting_state", [], [p])])
  ];
  status("DEMO: synthetic data, no network connection.");
  for (const frame of frames) {
    const m = decodeMessage(frame);
    if (m.kind === "snapshot" || m.kind === "update") for (const e of tracker.apply(m.changes, m.kind === "snapshot")) log(e);
  }
}

async function main() {
  const { values: v } = parseArgs({ options: {
    character: { type: "string" }, region: { type: "string" }, "entity-id": { type: "string" },
    demo: { type: "boolean" }, probe: { type: "boolean" },
    "assume-at-reading": { type: "boolean" }, help: { type: "boolean", short: "h" }
  } });
  if (v.help || Object.keys(v).length === 0) {
    console.log(`Usage:
  npm run cli -- --character "Your Character"
  npm run cli -- --entity-id 123456789 --region 14
  npm run cli -- --probe --region 14
  npm run demo

Optional: --region for name search, --assume-at-reading for initial snapshot
only when you haven't moved since the latest prospecting reading.
Press Ctrl+C to exit. JSON lines are emitted to stdout.`);
    return;
  }
  if (v.demo) return demo();
  let region = v.region ? positiveRegion(v.region) : undefined;
  let entityId: string;
  if (v.probe) {
    if (!region) throw new Error("--probe requires --region.");
    entityId = "0"; // empty, harmless filtered query to check subscriptions
  } else if (v["entity-id"]) {
    if (!region) throw new Error("--entity-id requires --region.");
    entityId = requireId(v["entity-id"]);
  } else if (v.character?.trim()) {
    const p = await resolvePlayer(v.character.trim(), region);
    region = p.region;
    entityId = p.entityId;
  } else throw new Error("Specify --character or --entity-id and --region.");
  const url = await endpoint(region!);
  status(`Region ${region}, entity ${entityId}. Connecting to ${url}`);
  await subscribe(url, entityId, !!v.probe, !!v["assume-at-reading"]);
}
function finishProcess(code: number) {
  process.exitCode = code;
  // Electron utility processes retain a parent IPC channel. Flush both output
  // streams before explicitly exiting; the normal Node CLI can exit naturally.
  if ((process as NodeJS.Process & { parentPort?: unknown }).parentPort) {
    process.stdout.write("", () => process.stderr.write("", () => process.exit(code)));
  }
}
main().then(() => finishProcess(0), (error: unknown) => {
  status(error instanceof Error ? error.message : String(error));
  finishProcess(1);
});
