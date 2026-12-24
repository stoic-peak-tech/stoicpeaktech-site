// Builds public/data/device-index.json from the open Zigbee and Z-Wave device lists.
// SQLite is only a work area here. The site itself uses the JSON file.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import JSON5 from 'json5';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
const outFile = path.join(root, 'public/data/device-index.json');
const dbFile = path.join(here, 'devices.sqlite');

const packageDir = (name) => path.join(here, 'node_modules', name);
const packageInfo = (name) => JSON.parse(fs.readFileSync(path.join(packageDir(name), 'package.json'), 'utf8'));

// Names shoppers see on the box, where the Z-Wave list uses the parent company.
const brandNames = new Map([
  ['Allegion', 'Schlage'],
  ['Jasco', 'GE/Enbrighten (Jasco)'],
  ['GE/Jasco', 'GE/Enbrighten (Jasco)'],
  ['Nortek Security & Control LLC', 'Linear/GoControl (Nortek)'],
]);

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const variants = (v) => [v].flat().map((x) => (x && typeof x === 'object' ? x.value : x)).filter(Boolean);
const squash = (s) => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

fs.rmSync(dbFile, { force: true });
const db = new DatabaseSync(dbFile);
db.exec(`
  CREATE TABLE raw (standard TEXT, brand TEXT, model TEXT, description TEXT, model_key TEXT, brand_key TEXT);
  CREATE TABLE reviewed (model_key TEXT PRIMARY KEY);
`);
const insert = db.prepare('INSERT INTO raw VALUES (?, ?, ?, ?, ?, ?)');
const add = (standard, brand, model, description) => {
  const b = brandNames.get(clean(brand)) ?? clean(brand);
  const m = clean(model);
  if (!b || !m) return;
  insert.run(standard, b, m, clean(description), squash(m), squash(b));
};

db.exec('BEGIN');

// Zigbee
const zigbeeDir = path.join(packageDir('zigbee-herdsman-converters'), 'dist/devices');
for (const file of fs.readdirSync(zigbeeDir)) {
  if (!file.endsWith('.js') || file === 'index.js') continue;
  const { definitions = [] } = require(path.join(zigbeeDir, file));
  for (const d of definitions) {
    if (/diy|custom/i.test(d.vendor) || /\bDIY\b/i.test(d.description)) continue;
    add('zigbee', d.vendor, d.model, d.description);
    for (const w of d.whiteLabel ?? []) {
      add('zigbee', w.vendor ?? d.vendor, w.model ?? d.model, w.description ?? d.description);
    }
  }
}

// Z-Wave
const zwaveDir = path.join(packageDir('@zwave-js/config'), 'config/devices');
for (const file of fs.readdirSync(zwaveDir, { recursive: true })) {
  if (!file.endsWith('.json') || /templates?[\\/]|index\.json$/.test(file)) continue;
  const d = JSON5.parse(fs.readFileSync(path.join(zwaveDir, file), 'utf8'));
  // Some entries list different names for different firmware or regions.
  const description = variants(d.description).at(-1);
  for (const label of variants(d.label)) add('zwave', d.manufacturer, label, description);
}

// Devices already checked by hand keep their own entry.
const reviewed = JSON.parse(fs.readFileSync(path.join(root, 'src/data/devices.json'), 'utf8'));
const insertReviewed = db.prepare('INSERT OR IGNORE INTO reviewed VALUES (?)');
for (const d of reviewed.devices) for (const m of d.models) insertReviewed.run(squash(m));
db.exec('COMMIT');

const rows = db.prepare(`
  SELECT standard, brand, model, description FROM (
    SELECT *, ROW_NUMBER() OVER (
      PARTITION BY standard, brand_key, model_key ORDER BY LENGTH(description) DESC, brand, model
    ) AS n FROM raw
  )
  WHERE n = 1 AND model_key NOT IN (SELECT model_key FROM reviewed)
  ORDER BY brand COLLATE NOCASE, model COLLATE NOCASE, standard
`).all();

const garbled = rows.filter((r) => /\[object|undefined/.test(`${r.model} ${r.description}`));
if (garbled.length) throw new Error(`Garbled names in ${garbled.length} records, such as ${garbled[0].brand} ${garbled[0].model}. Nothing was written.`);

const count = (standard) => rows.filter((r) => r.standard === standard).length;
if (count('zigbee') < 3000 || count('zwave') < 1500) {
  throw new Error(`Import looks too small (${count('zigbee')} Zigbee, ${count('zwave')} Z-Wave). Nothing was written.`);
}

const brands = [...new Set(rows.map((r) => r.brand))];
const brandIndex = new Map(brands.map((b, i) => [b, i]));
const index = {
  sources: {
    zigbee: { name: 'Zigbee2MQTT device list', version: packageInfo('zigbee-herdsman-converters').version, count: count('zigbee') },
    zwave: { name: 'Z-Wave JS device list', version: packageInfo('@zwave-js/config').version, count: count('zwave') },
  },
  brands,
  // [brand, model, description, 0 = Zigbee or 1 = Z-Wave]
  items: rows.map((r) => [brandIndex.get(r.brand), r.model, r.description, r.standard === 'zigbee' ? 0 : 1]),
};

// Report what changed since the last import.
const keys = (data) => new Set(data.items.map(([b, m, , s]) => `${data.brands[b]} | ${m} | ${s ? 'Z-Wave' : 'Zigbee'}`));
if (fs.existsSync(outFile)) {
  const before = keys(JSON.parse(fs.readFileSync(outFile, 'utf8')));
  const after = keys(index);
  const added = [...after].filter((k) => !before.has(k));
  const removed = [...before].filter((k) => !after.has(k));
  console.log(`Added ${added.length}, removed ${removed.length}`);
  for (const k of removed.slice(0, 20)) console.log(`  removed: ${k}`);
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(index)}\n`);
const total = db.prepare('SELECT COUNT(*) AS n FROM raw').get().n;
db.close();
console.log(`${total} records read, ${rows.length} written: ${count('zigbee')} Zigbee, ${count('zwave')} Z-Wave, ${brands.length} brands`);
