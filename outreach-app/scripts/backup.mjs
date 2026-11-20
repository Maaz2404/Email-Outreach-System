// Nightly SQLite snapshot: `docker compose exec -T app node scripts/backup.mjs`
// Writes /data/backups/outreach-YYYY-MM-DD.db (consistent copy via VACUUM INTO) and keeps the last 14.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const dataDir = process.env.DATA_DIR || "/data";
const dir = path.join(dataDir, "backups");
fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `outreach-${new Date().toISOString().slice(0, 10)}.db`);
if (fs.existsSync(out)) fs.rmSync(out);

const db = new DatabaseSync(path.join(dataDir, "outreach.db"));
db.exec(`VACUUM INTO '${out.replace(/'/g, "''")}'`);
db.close();

const old = fs.readdirSync(dir).filter((f) => /^outreach-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -14);
for (const f of old) fs.rmSync(path.join(dir, f));
console.log(`backup written: ${out}`);
