// Looks for anything that could make the device checker out of date.
// It only writes a report. A person decides what to change.
// Run from the repo root:
//   node tools/weekly-check/check.mjs              prints the report
//   node tools/weekly-check/check.mjs --accept     also records today's Home Assistant connection types
// Options used by the weekly job: --out <file> and --import-log <file>
import fs from 'node:fs';

const KEV = 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json';
const HA = 'https://raw.githubusercontent.com/home-assistant/core/master/homeassistant/components';
const RECHECK_DAYS = 180;
const NEW_DEVICES_WORTH_IT = 100;
// Other names the government list may use for a brand.
const alsoKnownAs = {
  'Google Nest': ['nest'], 'Philips Hue': ['philips hue', 'signify'], 'Honeywell Home': ['honeywell', 'resideo'],
  'Amazon Basics': ['amazon'], eufy: ['eufy', 'anker'], Ring: ['ring'], Blink: ['blink home', 'immedia'],
  Schlage: ['schlage', 'allegion'], Yale: ['yale', 'assa abloy'], August: ['august', 'assa abloy'],
  SONOFF: ['sonoff', 'itead'], WiZ: ['wiz connected', 'signify'], Bond: ['bond home', 'olibra'],
  Leviton: ['leviton'], Kwikset: ['kwikset'],
};

const option = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const knownFile = new URL('./known.json', import.meta.url);
const known = JSON.parse(fs.readFileSync(knownFile, 'utf8'));
const { devices } = JSON.parse(fs.readFileSync('src/data/devices.json', 'utf8'));

const findings = [];
const notes = [];
// Text from outside lists goes into a GitHub issue, so take out anything GitHub would treat as formatting or a mention.
const plain = (s) => String(s).replace(/[\r\n]+/g, ' ').replace(/\w+:\/\/\S*/g, '').replace(/[@`<>[\]|*_#]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
const get = (url, options = {}) => fetch(url, {
  signal: AbortSignal.timeout(25000),
  headers: { 'user-agent': 'Mozilla/5.0 (compatible; stoicpeaktech-weekly-check; +https://stoicpeaktech.com)' },
  ...options,
});

async function section(title, run) {
  const items = [];
  try {
    await run(items);
  } catch (error) {
    items.push(`This check couldn't run: ${plain(error.message)}`);
  }
  if (items.length) findings.push({ title, items });
}

await section('Flaws used in real attacks', async (items) => {
  const res = await get(KEV);
  if (!res.ok) throw new Error(`the list answered ${res.status}`);
  const list = await res.json();
  if (!(list.vulnerabilities?.length > 1500)) throw new Error('the list looks too short');
  notes.push(`Government list dated ${plain(list.dateReleased).slice(0, 10)}, ${list.vulnerabilities.length} flaws`);
  const recorded = new Set([...known.not_covered, ...devices.flatMap((d) => d.security.known_attacks)]);
  for (const brand of new Set(devices.map((d) => d.brand))) {
    const names = new RegExp(`\\b(${(alsoKnownAs[brand] ?? [brand.toLowerCase()]).join('|')})\\b`, 'i');
    for (const v of list.vulnerabilities) {
      if (recorded.has(v.cveID) || !names.test(`${v.vendorProject} ${v.product}`)) continue;
      recorded.add(v.cveID);
      items.push(`${plain(v.cveID)}: ${plain(v.vendorProject)} ${plain(v.product)}, added ${plain(v.dateAdded)}. Matched ${brand}.`);
    }
  }
});

await section('Home Assistant', async (items) => {
  const names = new Set(devices.flatMap((d) => (/community/.test(d.ha_integration) ? [] : d.ha_integration.split(' or '))));
  const now = {};
  for (const name of [...names].sort()) {
    const res = await get(`${HA}/${name}/manifest.json`);
    const users = devices.filter((d) => d.ha_integration.split(' or ').includes(name)).map((d) => d.id).join(', ');
    if (res.status === 404) {
      items.push(`The ${name} integration is no longer in Home Assistant. Used by: ${users}`);
      continue;
    }
    if (!res.ok) throw new Error(`${name} answered ${res.status}`);
    now[name] = (await res.json()).iot_class ?? 'not stated';
    const before = known.home_assistant[name];
    const place = (c) => String(c).split('_')[0];
    if (before && place(before) !== place(now[name])) {
      items.push(`${name} changed from ${plain(before)} to ${plain(now[name])}. Used by: ${users}`);
    } else if (!before && !process.argv.includes('--accept')) {
      items.push(`${name} is new here (${plain(now[name])}). Run the check with --accept to record it.`);
    }
  }
  notes.push(`${names.size} Home Assistant integrations`);
  if (process.argv.includes('--accept')) {
    known.home_assistant = now;
    fs.writeFileSync(knownFile, `${JSON.stringify(known, null, 2)}\n`);
  }
});

// Every link in the data, with the devices that use it.
const links = new Map();
for (const d of devices) {
  for (const [url] of JSON.stringify(d).matchAll(/https?:\/\/[^"\\]+/g)) links.set(url, (links.get(url) ?? new Set()).add(d.id));
}

for (const { source } of JSON.parse(fs.readFileSync('src/data/news.json', 'utf8')).items) links.set(source, (links.get(source) ?? new Set()).add('news.json'));

await section('Projects on GitHub', async (items) => {
  const repos = new Map();
  for (const [url, ids] of links) {
    const m = url.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)/);
    if (m && m[1] !== 'home-assistant/core') repos.set(m[1], ids);
  }
  const token = process.env.GITHUB_TOKEN;
  let unclear = 0;
  for (const [repo, ids] of repos) {
    const res = await get(`https://api.github.com/repos/${repo}`, token ? { headers: { authorization: `Bearer ${token}` } } : {});
    if (res.status === 404) items.push(`${repo} is gone. Used by: ${[...ids].join(', ')}`);
    else if (!res.ok) unclear += 1;
    else if ((await res.json()).archived && !known.archived.includes(repo)) items.push(`${repo} is archived, so it won't get updates. Used by: ${[...ids].join(', ')}`);
  }
  if (unclear === repos.size) throw new Error('GitHub did not answer any of the lookups');
  notes.push(`${repos.size} projects on GitHub, ${unclear} of them couldn't be checked`);
});

await section('Links that stopped working', async (items) => {
  let unclear = 0;
  const queue = [...links];
  const status = async (url) => {
    try {
      const res = await get(url);
      await res.body?.cancel();
      return res.status;
    } catch {
      return 0;
    }
  };
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [url, ids] = next;
      let code = await status(url);
      if (code === 404 || code === 410) code = await status(url);
      // Many stores and makers block automated visits, so only a clear "not found" counts.
      if (code === 404 || code === 410) items.push(`${url} (${[...ids].join(', ')})`);
      else if (code < 200 || code >= 400) unclear += 1;
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  items.sort();
  notes.push(`${links.size} links, ${unclear} of them couldn't be checked by a script`);
});

await section(`Cards not checked in ${RECHECK_DAYS} days`, async (items) => {
  const { updated } = JSON.parse(fs.readFileSync('src/data/devices.json', 'utf8'));
  for (const d of devices) {
    const dates = [...JSON.stringify(d).matchAll(/"checked":"(\d{4}-\d{2}-\d{2})"/g)].map((m) => m[1]);
    const oldest = dates.sort()[0] ?? updated;
    if (Date.now() - Date.parse(oldest) > RECHECK_DAYS * 86400000) items.push(`${d.brand} ${d.name}, last checked ${oldest}`);
  }
});

const importLog = option('--import-log');
if (importLog) {
  await section('Zigbee and Z-Wave lists', async (items) => {
    const log = fs.existsSync(importLog) ? fs.readFileSync(importLog, 'utf8') : '';
    const counts = log.match(/Added (\d+), removed (\d+)/);
    if (!counts || !/records read/.test(log)) throw new Error('the import failed. See the log of this run.');
    const [added, removed] = [Number(counts[1]), Number(counts[2])];
    notes.push(`Newest Zigbee and Z-Wave lists: ${added} to add, ${removed} to remove`);
    if (added + removed >= NEW_DEVICES_WORTH_IT) items.push(`${added} devices to add and ${removed} to remove. The README explains how to refresh the lists.`);
  });
}

const report = [
  ...(findings.length ? findings.flatMap(({ title, items }) => [`## ${title}`, '', ...items.map((i) => `- ${i}`), '']) : ['Nothing to review.', '']),
  '## What was checked', '', ...notes.map((n) => `- ${n}`), '',
  'News about breaches and new flaws needs a separate look. This check only covers the sources above.', '',
].join('\n');
console.log(report);
const out = option('--out');
if (out) {
  fs.writeFileSync(out, report);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `found=${findings.length > 0}\n`);
}
