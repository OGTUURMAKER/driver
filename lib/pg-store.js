// Postgres (Supabase) storage for serverless hosts such as Vercel.
//
// The app keeps working on one plain `store` object ({ students, sessions,
// teacherSessions }). On a serverless host many instances run at once and none
// of them keeps memory between requests, so instead of one long-lived copy we:
//   1. load the whole store from Postgres at the start of each API request,
//   2. remember a JSON snapshot of every row as it was loaded,
//   3. when the handler saved, write back only the rows that changed (in one
//      transaction) before the response leaves.
// Rows are per student / per session, so two requests touching different
// students can never overwrite each other's changes.

const { Pool } = require("pg");

const TABLES = [
  { key: "students", table: "students", idField: "id" },
  { key: "sessions", table: "sessions", idField: "token" },
  { key: "teacherSessions", table: "teacher_sessions", idField: "token" }
];

let pool = null;

function getPool(connectionString) {
  if (!pool) {
    pool = new Pool({
      connectionString,
      // Supabase requires TLS; its pooler certificate is not in Node's CA list.
      ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString) ? false : { rejectUnauthorized: false },
      max: 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 10000
    });
    pool.on("error", (err) => console.error("Postgres pool error:", err.message));
  }
  return pool;
}

/** Loads every row. Returns { data, snapshot } where snapshot maps key → (id → JSON). */
async function loadAll(connectionString) {
  const { rows } = await getPool(connectionString).query(`
    select
      coalesce((select json_agg(data order by created_at desc, id) from students), '[]'::json) as students,
      coalesce((select json_agg(data order by created_at, id) from sessions), '[]'::json) as sessions,
      coalesce((select json_agg(data order by created_at, id) from teacher_sessions), '[]'::json) as teacher_sessions
  `);
  return {
    students: rows[0].students,
    sessions: rows[0].sessions,
    teacherSessions: rows[0].teacher_sessions
  };
}

function snapshotOf(store) {
  const snapshot = {};
  for (const { key, idField } of TABLES) {
    const map = new Map();
    for (const item of store[key] || []) {
      if (item && item[idField]) map.set(item[idField], JSON.stringify(item));
    }
    snapshot[key] = map;
  }
  return snapshot;
}

/** Writes only rows that differ from `snapshot`, inside one transaction. */
async function persistChanges(connectionString, store, snapshot) {
  const ops = [];
  for (const { key, table, idField } of TABLES) {
    const before = snapshot[key];
    const seen = new Set();
    for (const item of store[key] || []) {
      if (!item || !item[idField]) continue;
      const id = item[idField];
      seen.add(id);
      const json = JSON.stringify(item);
      if (before.get(id) !== json) {
        // created_at keeps the original list order (students are listed in
        // creation order); it is only set on the first insert.
        const createdMs = Date.parse(item.createdAt);
        const createdAt = Number.isFinite(createdMs) ? new Date(createdMs).toISOString() : null;
        ops.push({
          text: `insert into ${table} (id, data, created_at, updated_at)
                 values ($1, $2::jsonb, coalesce($3::timestamptz, now()), now())
                 on conflict (id) do update set data = excluded.data, updated_at = now()`,
          values: [id, json, createdAt]
        });
      }
    }
    const removed = [...before.keys()].filter((id) => !seen.has(id));
    if (removed.length) {
      ops.push({ text: `delete from ${table} where id = any($1::text[])`, values: [removed] });
    }
  }
  if (!ops.length) return 0;

  const client = await getPool(connectionString).connect();
  try {
    await client.query("begin");
    for (const op of ops) await client.query(op.text, op.values);
    await client.query("commit");
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return ops.length;
}

module.exports = { TABLES, loadAll, snapshotOf, persistChanges };
