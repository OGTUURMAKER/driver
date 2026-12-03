#!/usr/bin/env node
// One-off copy of the live store from MongoDB Atlas (used on Render) into
// Supabase Postgres. Reads MONGODB_URI, MONGODB_DB (default "driving_test")
// and DATABASE_URL from the environment or a local .env file.
//
//   node scripts/migrate-mongo-to-supabase.js            # dry run: counts only
//   node scripts/migrate-mongo-to-supabase.js --write    # copy into Postgres
//
// Safe to re-run: rows are upserted by id. It also writes a JSON backup of the
// Mongo document to backups/ before touching Postgres.

const fs = require("fs");
const path = require("path");

function loadDotEnv() {
  const file = path.join(__dirname, "..", ".env");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

async function main() {
  loadDotEnv();
  const write = process.argv.includes("--write");
  const { MONGODB_URI, DATABASE_URL } = process.env;
  const MONGODB_DB = process.env.MONGODB_DB || "driving_test";
  if (!MONGODB_URI) throw new Error("MONGODB_URI is not set (.env)");
  if (write && !DATABASE_URL) throw new Error("DATABASE_URL is not set (.env)");

  const { MongoClient } = require("mongodb");
  const mongo = new MongoClient(MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
  await mongo.connect();
  const doc = await mongo.db(MONGODB_DB).collection("appstore").findOne({ _id: "store" });
  await mongo.close();
  if (!doc) throw new Error(`No "store" document in ${MONGODB_DB}.appstore`);
  const { _id, ...data } = doc;

  const backupDir = path.join(__dirname, "..", "backups");
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `mongo-store-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(data, null, 2));

  const students = Array.isArray(data.students) ? data.students : [];
  const sessions = Array.isArray(data.sessions) ? data.sessions : [];
  const teacherSessions = Array.isArray(data.teacherSessions) ? data.teacherSessions : [];
  console.log(`Mongo: ${students.length} students, ${sessions.length} sessions, ${teacherSessions.length} teacher sessions`);
  console.log(`Backup written to ${backupFile}`);
  if (!write) {
    console.log("Dry run — re-run with --write to copy into Postgres.");
    return;
  }

  const { Client } = require("pg");
  const pg = new Client({ connectionString: DATABASE_URL, ssl: sslFor(DATABASE_URL) });
  await pg.connect();
  const base = Date.now();
  const rowsFor = (items, idField) =>
    items
      .filter((item) => item && item[idField])
      .map((item, index) => {
        const ms = Date.parse(item.createdAt);
        // Fallback keeps the original array order for rows without createdAt.
        const createdAt = new Date(Number.isFinite(ms) ? ms : base + (idField === "id" ? -index : index)).toISOString();
        return [item[idField], JSON.stringify(item), createdAt];
      });

  try {
    await pg.query("begin");
    for (const [table, rows] of [
      ["students", rowsFor(students, "id")],
      ["sessions", rowsFor(sessions, "token")],
      ["teacher_sessions", rowsFor(teacherSessions, "token")]
    ]) {
      for (const row of rows) {
        await pg.query(
          `insert into ${table} (id, data, created_at) values ($1, $2::jsonb, $3::timestamptz)
           on conflict (id) do update set data = excluded.data, updated_at = now()`,
          row
        );
      }
      const { rows: [{ count }] } = await pg.query(`select count(*)::int as count from ${table}`);
      console.log(`Postgres ${table}: ${rows.length} upserted, ${count} total`);
    }
    await pg.query("commit");
  } catch (err) {
    await pg.query("rollback").catch(() => {});
    throw err;
  } finally {
    await pg.end();
  }

  // Verify: every Mongo student must round-trip identically.
  const verify = new Client({ connectionString: DATABASE_URL, ssl: sslFor(DATABASE_URL) });
  await verify.connect();
  const { rows } = await verify.query("select id, data from students");
  await verify.end();
  const byId = new Map(rows.map((r) => [r.id, r.data]));
  const missing = students.filter((s) => !byId.has(s.id));
  const differing = students.filter(
    (s) => byId.has(s.id) && JSON.stringify(sortDeep(byId.get(s.id))) !== JSON.stringify(sortDeep(s))
  );
  console.log(`Verify: ${students.length - missing.length}/${students.length} students present, ${differing.length} differ`);
  if (missing.length || differing.length) process.exitCode = 1;
}

function sslFor(url) {
  return /@(localhost|127\.0\.0\.1)[:/]/.test(url) ? false : { rejectUnauthorized: false };
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sortDeep(value[k])]));
  }
  return value;
}

main().catch((err) => {
  console.error("Migration failed:", err.message);
  process.exit(1);
});
