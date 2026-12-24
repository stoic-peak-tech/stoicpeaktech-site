// Builds public/data/device-index.json from the open Zigbee and Z-Wave device lists.
// SQLite is only a work area here. The site itself uses the JSON file.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import JSON5 from 'json5';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const require = createRequire(import.meta.url);
const outFile = path.join(root, 'public/data/device-index.json');
const pairingFile = path.join(root, 'public/data/pairing.json');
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
  CREATE TABLE raw (standard TEXT, brand TEXT, model TEXT, description TEXT, model_key TEXT, brand_key TEXT, help TEXT);
  CREATE TABLE reviewed (model_key TEXT, brand_key TEXT, PRIMARY KEY (model_key, brand_key));
`);
const insert = db.prepare('INSERT INTO raw VALUES (?, ?, ?, ?, ?, ?, ?)');
const add = (standard, brand, model, description, help) => {
  const b = brandNames.get(clean(brand)) ?? clean(brand);
  const m = clean(model);
  if (!b || !m) return;
  insert.run(standard, b, m, clean(description), squash(m), squash(b), help ?? null);
};

// Which Zigbee2MQTT device pages have a pairing section. That text is GPL, so the site only links to it.
function pagesWithPairing() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zigbee2mqtt-docs-'));
  try {
    const git = (...args) => execFileSync('git', args, { stdio: ['ignore', 'ignore', 'inherit'] });
    git('clone', '--quiet', '--depth', '1', '--filter=blob:none', '--sparse', 'https://github.com/Koenkk/zigbee2mqtt.io', dir);
    git('-C', dir, 'sparse-checkout', 'set', 'docs/devices');
    const docs = path.join(dir, 'docs/devices');
    const pages = fs.readdirSync(docs).filter((f) => f.endsWith('.md') && /^#+ .*\bpair/im.test(fs.readFileSync(path.join(docs, f), 'utf8')));
    if (pages.length < 1000) throw new Error(`Only ${pages.length} Zigbee pages have pairing steps. Nothing was written.`);
    return new Set(pages.map((f) => f.slice(0, -3)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const pairingPages = pagesWithPairing();
const pageFor = (model) => {
  const page = String(model).replace(/[/|\s:]/g, '_');
  return pairingPages.has(page) ? page : null;
};

// Z-Wave steps come from Z-Wave JS under its MIT license.
const steps = (metadata = {}) => {
  const text = (v) => variants(v).at(-1)?.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() || '';
  const manual = text(metadata.manual);
  const out = {
    remove: text(metadata.exclusion),
    pair: text(metadata.inclusion),
    reset: text(metadata.reset),
    // The Z-Wave Alliance manual links didn't open when checked in December 2026.
    manual: /^https?:\/\//.test(manual) && !/z-wavealliance\.org/.test(manual) ? manual : '',
  };
  for (const key of Object.keys(out)) if (!out[key]) delete out[key];
  return out.remove || out.pair || out.reset ? JSON.stringify(out) : null;
};

db.exec('BEGIN');

// Zigbee
const zigbeeDir = path.join(packageDir('zigbee-herdsman-converters'), 'dist/devices');
for (const file of fs.readdirSync(zigbeeDir)) {
  if (!file.endsWith('.js') || file === 'index.js') continue;
  const { definitions = [] } = require(path.join(zigbeeDir, file));
  for (const d of definitions) {
    if (/diy|custom/i.test(d.vendor) || /\bDIY\b/i.test(d.description)) continue;
    add('zigbee', d.vendor, d.model, d.description, pageFor(d.model));
    for (const w of d.whiteLabel ?? []) {
      add('zigbee', w.vendor ?? d.vendor, w.model ?? d.model, w.description ?? d.description, pageFor(d.model));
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
  for (const label of variants(d.label)) add('zwave', d.manufacturer, label, description, steps(d.metadata));
}

// Devices already checked by hand keep their own entry.
const reviewed = JSON.parse(fs.readFileSync(path.join(root, 'src/data/devices.json'), 'utf8'));
const insertReviewed = db.prepare('INSERT OR IGNORE INTO reviewed VALUES (?, ?)');
for (const d of reviewed.devices) for (const m of d.models) insertReviewed.run(squash(m), squash(d.brand));
db.exec('COMMIT');

const rows = db.prepare(`
  SELECT standard, brand, model, description, help FROM (
    SELECT standard, brand, model, description, model_key, brand_key,
      -- The same model can appear in several files. Keep the fullest set of steps.
      FIRST_VALUE(help) OVER (PARTITION BY standard, brand_key, model_key ORDER BY LENGTH(help) DESC) AS help,
      ROW_NUMBER() OVER (
      PARTITION BY standard, brand_key, model_key ORDER BY LENGTH(description) DESC, brand, model
    ) AS n FROM raw
  ) AS listed
  WHERE n = 1 AND NOT EXISTS (
    -- Two brands can use the same short model number, so the brand has to agree.
    SELECT 1 FROM reviewed r WHERE r.model_key = listed.model_key AND instr(listed.brand_key, r.brand_key) > 0
  )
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
  // [brand, model, description, 0 = Zigbee or 1 = Z-Wave, pairing help if there is any]
  // The help is a Zigbee2MQTT page name, or 1 when pairing.json has the Z-Wave steps.
  items: rows.map((r) => {
    const item = [brandIndex.get(r.brand), r.model, r.description, r.standard === 'zigbee' ? 0 : 1];
    if (r.help) item.push(r.standard === 'zigbee' ? r.help : 1);
    return item;
  }),
};
const withSteps = rows.filter((r) => r.standard === 'zwave' && r.help);
const pairing = Object.fromEntries(withSteps.map((r) => [`${r.brand}|${r.model}`, JSON.parse(r.help)]));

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
fs.writeFileSync(pairingFile, `${JSON.stringify(pairing)}\n`);
const total = db.prepare('SELECT COUNT(*) AS n FROM raw').get().n;
db.close();
console.log(`${total} records read, ${rows.length} written: ${count('zigbee')} Zigbee, ${count('zwave')} Z-Wave, ${brands.length} brands`);
console.log(`Pairing help: ${withSteps.length} Z-Wave with steps, ${rows.filter((r) => r.standard === 'zigbee' && r.help).length} Zigbee with a page to link to`);
