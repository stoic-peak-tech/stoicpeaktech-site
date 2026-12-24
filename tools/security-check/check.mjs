// Compares the brands in devices.json with CISA's list of flaws used in real attacks.
// It only prints what it finds. A person decides which entries apply. The list is CC0.
// Run from the repo root: node tools/security-check/check.mjs
import fs from 'node:fs';

const LIST = 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json';
// Names the list may use for a brand's parent company.
const alsoKnownAs = {
  'Google Nest': ['nest'], 'Philips Hue': ['philips', 'signify'], 'Honeywell Home': ['honeywell', 'resideo'],
  'Amazon Basics': ['amazon'], eufy: ['eufy', 'anker'], Ring: ['ring'], Blink: ['blink home', 'immedia'],
  Schlage: ['schlage', 'allegion'], Yale: ['yale', 'assa abloy'], August: ['august', 'assa abloy'],
  SONOFF: ['sonoff', 'itead'], WiZ: ['wiz connected', 'signify'], Bond: ['bond home', 'olibra'],
};

const { devices } = JSON.parse(fs.readFileSync('src/data/devices.json', 'utf8'));
const res = await fetch(LIST);
if (!res.ok) throw new Error(`List: ${res.status}`);
const list = await res.json();
if (list.vulnerabilities.length < 1500) throw new Error('The list looks too short.');
console.log(`List from ${list.dateReleased.slice(0, 10)}, ${list.vulnerabilities.length} flaws`);

// Already looked at. These are TP-Link routers and range extenders, which the checker doesn't cover.
const notCovered = new Set(['CVE-2023-50224', 'CVE-2025-9377', 'CVE-2020-24363', 'CVE-2023-33538', 'CVE-2023-1389', 'CVE-2015-3035']);
const recorded = new Set(devices.flatMap((d) => d.security.known_attacks));
let missing = 0;
for (const brand of [...new Set(devices.map((d) => d.brand))].sort()) {
  const names = alsoKnownAs[brand] ?? [brand.toLowerCase()];
  const hits = list.vulnerabilities.filter((v) => names.some((n) => new RegExp(`\\b${n}\\b`, 'i').test(v.vendorProject)));
  for (const v of hits) {
    if (notCovered.has(v.cveID)) continue;
    const known = recorded.has(v.cveID);
    if (!known) missing += 1;
    console.log(`${known ? 'recorded' : 'REVIEW  '} ${v.cveID} | ${v.vendorProject} | ${v.product}`);
  }
}
console.log(missing ? `${missing} to review by hand` : 'Nothing new');
