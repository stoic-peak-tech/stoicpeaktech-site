/** Works out which devices a photo of a box could be, from the text read off it. */

export type Known = { brand: string; model: string };
/** `exact` means a model number was read. Otherwise it's only the brand and the kind of product. */
export type Find = { label: string; query: string; exact: boolean };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// The reader knows English letters only, so Müller comes out as Muller.
const noAccents = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');

// Letters and digits that look alike in a photo. Both sides go through this, so O3P finds 03P.
const ALIKE: Record<string, string> = { o: '0', q: '0', i: '1', l: '1', s: '5', b: '8', z: '2', g: '6', a: '4' };
const shape = (key: string) => key.replace(/[oqilsbzga]/g, (c) => ALIKE[c] ?? c);

// Ratings, radio bands, sizes, batteries and bulb shapes look like model numbers but aren't.
const NOT_A_MODEL = /^(ip\d\d|cr\d{3,4}[a-z]?|e(12|14|26|27)|gu10|a19|a21|br\d\d|par\d\d|80211\w*|802154|\d{1,4}(w|v|a|k|ma|mah|hz|ghz|mhz|lm|ft|mm|cm|in|pcs|pack|year|years|wh|va|dbm|vac|vdc)|(ac)?\d+(v|hz|a|w)+\d*(v|hz|a|w)*|20[12]\d(0[1-9]|1[0-2])?)$/;

// Brands in the lists that are also everyday words on a box.
const NOT_A_BRAND = new Set(['smart', 'home', 'zigbee', 'zwave', 'matter']);
// Names printed on many boxes to say what a product works with. They count as the maker only when no other brand is there.
const PARTNERS = new Set(['smartthings', 'samsung', 'amazon', 'google', 'apple', 'philips', 'philipshue', 'ge']);

/**
 * What the box says, and the words that find it in the checker, best first. One box can say several, as in "Motion Switch".
 * The ones that say less come later, because they're tried last.
 */
type Kind = { says: RegExp; words: string[]; detail?: true; asPrinted?: true };
const KINDS: Kind[] = [
  { says: /\bnight ?lights?\b/i, words: ['night light', 'night'] },
  { says: /\bdoorbell/i, words: ['doorbell'] },
  { says: /\b(camera|cam)\b/i, words: ['camera'] },
  { says: /\b(lock|deadbolt|deadlock)\b(?!-in)/i, words: ['lock', 'deadbolt'] },
  { says: /\bthermostat\b(?! required)/i, words: ['thermostat'] },
  { says: /\bradiator\b/i, words: ['radiator', 'thermostatic'] },
  { says: /\b(smoke|carbon monoxide)\b/i, words: ['smoke', 'carbon monoxide', 'co'], asPrinted: true },
  { says: /\b(siren|alarm with strobe|strobe)\b/i, words: ['siren', 'alarm'] },
  { says: /\bgas\b/i, words: ['gas', 'combustible'] },
  { says: /\bglass ?break/i, words: ['glass'] },
  { says: /\b(vibration|shock)\b/i, words: ['vibration', 'shock'] },
  { says: /\bgarage\b/i, words: ['garage', 'tilt'] },
  { says: /\b(water|leak|flood)\b(?! ?lights?)/i, words: ['water leak', 'water'] },
  { says: /\b(valve|water shut-?off)\b/i, words: ['valve'] },
  { says: /\b(presence|occupancy)\b/i, words: ['presence', 'occupancy', 'motion sensor'] },
  { says: /\b(motion|pir)\b/i, words: ['motion sensor', 'motion'] },
  { says: /(?<!garage )\b(door|window|contact|open\/close)\b(?![ -]?(lock|bell))/i, words: ['contact sensor', 'contact', 'door'] },
  { says: /\b(temperature|humidity)\b/i, words: ['temperature sensor', 'temperature', 'humidity'] },
  { says: /\bair quality\b/i, words: ['air quality', 'air'] },
  { says: /\b(multi-?purpose sensor|multi-?sensor)/i, words: ['multipurpose', 'multi', 'sensor'] },
  { says: /\bfan\b/i, words: ['fan'] },
  { says: /\b(blinds?|shades?|curtains?|shutters?)\b/i, words: ['blind', 'shade', 'curtain', 'shutter', 'roller'], asPrinted: true },
  { says: /\bkeypad\b/i, words: ['keypad'] },
  // "Button" on its own line is the product's name. Inside a sentence it could be anything.
  { says: /\bwireless\s(\w+\s)?switch/i, words: ['wireless switch', 'button', 'remote'] },
  { says: /\bwireless button|\bsmart button|\bscene (switch|controller)|^\W*button\W*$/i, words: ['button', 'scene', 'remote'] },
  { says: /\bremote\b(?! (control(?!ler)|access|view|from|hub))/i, words: ['remote'] },
  { says: /\b(light ?strip|led strip)/i, words: ['strip', 'lightstrip'] },
  { says: /\b(bulb|a19|br30|e26)s?\b/i, words: ['bulb', 'light', 'lamp'] },
  { says: /\b(down|ceiling |recessed |pendant |spot)lights?\b/i, words: ['downlight', 'spotlight', 'ceiling', 'pendant', 'light'], asPrinted: true },
  { says: /\b(plug(?![- ]?in\b)|smart outlet plug)s?\b/i, words: ['plug', 'outlet', 'socket'] },
  { says: /\b(outlet|receptacle|socket)s?\b/i, words: ['outlet', 'receptacle', 'socket', 'plug'] },
  { says: /\b(dimmer|dimming)\b/i, words: ['dimmer', 'dimmable', 'dimming'] },
  { says: /\b(repeater|extender)\b/i, words: ['repeater', 'extender'] },
  { says: /\b(relay|module)\b/i, words: ['relay', 'module', 'switch'] },
  { says: /(?<!\b(wireless|wireless \w+|scene|dimmer|dimming|fan control|fan speed)\s)\bswitch\b/i, words: ['switch'] },
  // These narrow down the rest and don't say what it is.
  { says: /\btoggle\b/i, words: ['toggle'], detail: true },
  { says: /\b(paddle|rocker)\b/i, words: ['paddle', 'rocker'], detail: true },
  { says: /\boutdoor\b/i, words: ['outdoor'], detail: true },
  { says: /\bplug[- ]?in\b/i, words: ['plug-in'], detail: true },
  { says: /\bdouble|\bdual\b|\b2[- ]gang\b/i, words: ['double', 'dual', '2 gang'], detail: true },
];

// A logo's drawn letters can read as something else. SONOFF's comes out as onoFF, Sonoee or Sanorf, and eufy's as cufy.
const LOGOS: [RegExp, string][] = [[/^(?!ignore|snore)[s5]?[a-z]{0,2}no[erf]{2,4}$/, 'sonoff'], [/^[aceo]ufy$/, 'eufy']];

// Brands that are also everyday words, and the plain words that longer brand names are made of.
const EVERYDAY = new Set(
  ('advanced applied building connection current digital focal forever golden good great honest intelligence keen leak mercury monitoring '
    + 'motion point rely reply residential show smartly there titan universal water wink young '
    + 'alarm alchemy alloy anchor astral august aurora automation axis bond boundary blink box buffalo busch climax cloud connect connected connecte '
    + 'control controls device devices dome easy echo electric electronics essentials first flex future genie global group halo hiking hive hunter '
    + 'insignia insta iris light lighting lights linear link logic lotus media modular nice online orbit power products quirky radium remote revolt '
    + 'ring safe scan security sensor shade shark sharp silicon simon soda solution solutions star switch systems tailwind tapestry task tech tesla '
    + 'the trust universe unknown vision white wing wisdom').split(' '),
);
const plain = (word: string) => word.length < 5 || EVERYDAY.has(word) || NOT_A_BRAND.has(word);

/** Names on boxes that the lists don't use. */
export const SOLD_AS: Record<string, string> = { 'AEON Labs': 'Aeotec', Fibargroup: 'Fibaro' };
// The lists use company names, as in "Aeotec Ltd.", and boxes use the short one.
const COMPANY = /[\s,]+(ltd|inc|co|corp|corporation|llc|gmbh|ag|bv|b\.v|ab|as|a\/s|technology|technologies|tech|electronics|products|company|europe|labs|international|pty|home|systems|pte|s\.p\.a)\.?$/i;
const CITY = /^(shenzhen|hangzhou|dongguan|guangzhou|ningbo|nanjing|wenzhou)\s+/i;
const shortNames = new Map<string, string[]>();
/** The names a listed brand can have on a box. */
function namesOf(brand: string): string[] {
  let names = shortNames.get(brand);
  if (!names) {
    names = [brand, ...(SOLD_AS[brand] ? [SOLD_AS[brand]] : [])];
    for (const part of brand.split(/\s*[/()]\s*|, (?=[A-Z][a-z]{3})|\s+and\s+/)) {
      let name = part.replace(CITY, '').trim();
      while (COMPANY.test(name)) name = name.replace(COMPANY, '').trim();
      name = name.replace(/[.,&\s]+$/, '');
      if (name.length >= 3 && !/^(others|home)$/i.test(name) && !COMPANY.test(` ${name}`) && !names.includes(name)) names.push(name);
    }
    shortNames.set(brand, names);
  }
  return names;
}

/**
 * The brands on the box. Noise in a photo can spell a short name, and "Control" or "Ring" can be part of a sentence.
 * So a plain name counts only if it's alone on its line in two looks at the photo, as a logo would be.
 */
/** One letter misread, missing or extra. The ® after a logo is often read as a letter. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const same = a.length === b.length;
  return same ? a.slice(i + 1) === b.slice(i + 1) : a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

type Brand = { name: string; looks: number };
function brandsIn(texts: string[], known: Known[]): Map<string, Brand> {
  const named = new Map<string, number>();
  const alone = new Map<string, number>();
  const logos = new Set<string>();
  const single = new Set<string>();
  const count = (to: Map<string, number>, names: Iterable<string>) => {
    for (const n of names) to.set(n, (to.get(n) ?? 0) + 1);
  };
  for (const text of texts) {
    // What it works with isn't who made it. The name can be on the line below.
    const own = noAccents(text).toLowerCase().replace(/\b(works?|compatible) with\b[^\n]*(\n\s*[^\n]+)?/g, '\n');
    const here = new Set<string>();
    const lines = new Set<string>();
    for (const line of own.split('\n')) {
      const words = line.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      words.forEach((w, n) => {
        here.add(w);
        single.add(w);
        if (words[n + 1]) here.add(w + words[n + 1]);
        for (const [logo, name] of LOGOS) if (logo.test(w)) logos.add(name);
      });
      lines.add(words.join(''));
    }
    count(named, here);
    count(alone, lines);
  }

  const found = new Map<string, Brand>();
  const partners = new Map<string, Brand>();
  for (const brand of new Set(known.flatMap((k) => namesOf(k.brand)))) {
    const key = squash(noAccents(brand));
    if ((key.length < 3 && key !== 'ge') || NOT_A_BRAND.has(key) ) continue;
    const words = noAccents(brand).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const close = /^[a-z]{8,}$/.test(key) && words.length === 1 && !plain(key) ? [...single].filter((w) => !plain(w) && nearly(w, key)) : [];
    if (!named.has(key) && !logos.has(key) && close.length === 0) continue;
    if (!logos.has(key) && words.every(plain) && (alone.get(key) ?? 0) < 2) continue;
    (PARTNERS.has(key) ? partners : found).set(key, { name: brand, looks: named.get(key) ?? (close.length || 1) });
  }
  return found.size > 0 ? found : partners;
}

/** The number printed after "Model", for when it's one the checker doesn't have. */
export function unknownModel(text: string): string | undefined {
  const printed = text.match(/\bmodel(?: ?(?:no|number|name))?[.:# ]{1,3}([a-z0-9][a-z0-9/-]{3,19})/gi) ?? [];
  return printed.map((p) => p.split(/[.:# ]+/).pop() ?? '').find((m) => /\d/.test(m) && !NOT_A_MODEL.test(squash(m)));
}

/** The words that were read the same way more than once, to show when nothing matched. The rest is mostly noise. */
export function wordsRead(texts: string[]): string[] {
  const seen = new Map<string, { word: string; times: number }>();
  for (const text of texts) {
    const words = new Map<string, string>();
    for (const w of text.split(/\s+/)) {
      const word = w.replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '');
      if (word.length >= 4 && word.length <= 24) words.set(word.toLowerCase(), word);
    }
    for (const [key, word] of words) seen.set(key, { word, times: (seen.get(key)?.times ?? 0) + 1 });
  }
  return [...seen.values()].filter((s) => s.times > 1).sort((a, b) => b.times - a.times).slice(0, 8).map((s) => s.word);
}

/** The models on the box. `texts` is what each look at the photo read. */
export function findDevices(texts: string[], known: Known[]): Find[] {
  const text = texts.join('\n');
  const brands = brandsIn(texts, known);
  const branded = (k: Known) => namesOf(k.brand).some((n) => brands.has(squash(noAccents(n))));
  // One device can have two numbers, as in "24770 / ZW4006". The box may show either.
  const keyed = known
    .flatMap((k) => k.model.split(/\s+\/\s+/).map((model) => ({ brand: k.brand, model, key: squash(model), device: `${k.brand}|${k.model}` })))
    .filter((k) => k.key.length >= 4 && /\d/.test(k.key));

  // Each word, and each pair of words, because a model is sometimes printed with a space in it.
  const tokens = new Set<string>();
  for (const line of text.split('\n')) {
    const words = line.split(/[\s,;:()[\]|]+/).map(squash).filter(Boolean);
    words.forEach((w, i) => {
      tokens.add(w);
      if (words[i + 1]) tokens.add(w + words[i + 1]);
    });
  }

  const finds = new Map<string, Find & { points: number; devices: Set<string> }>();
  for (const token of tokens) {
    if (token.length < 4 || !/\d/.test(token) || NOT_A_MODEL.test(token)) continue;
    const mixed = /[a-z]/.test(token);
    let points = 4;
    let hits = keyed.filter((k) => k.key === token);
    // Plain numbers are mostly serial numbers and barcodes, so a short one counts only with its brand.
    if (!mixed && token.length < 7 && !(token.length > 4 && hits.some(branded))) continue;
    if (hits.length === 0 && token.length >= (mixed ? 5 : 9)) {
      points = 3;
      const s = shape(token);
      hits = keyed.filter((k) => shape(k.key) === s);
    }
    // Pack sizes and finish codes are added on the end.
    if (hits.length === 0 && mixed) {
      points = 2;
      const longest = Math.max(0, ...keyed.filter((k) => k.key.length >= 6 && /[a-z]/.test(k.key) && token.startsWith(k.key)).map((k) => k.key.length));
      if (longest) hits = keyed.filter((k) => k.key.length === longest && token.startsWith(k.key));
    }
    // The box may print only the start, as in S61s for the S61SZBTPB.
    if (hits.length === 0 && mixed) {
      points = 1;
      const s = shape(token);
      hits = keyed.filter((k) => shape(k.key).startsWith(s) && branded(k));
    }
    if (hits.some(branded)) {
      hits = hits.filter(branded);
      points += 4;
    } else if (token.length < 5 || points < 3) continue;

    const models = new Set(hits.map((h) => h.key));
    const makers = new Set(hits.map((h) => squash(h.brand)));
    const first = hits[0];
    if (!first) continue;
    const brand = makers.size === 1 ? `${first.brand} ` : '';
    const model = models.size === 1 ? first.model : token.toUpperCase();
    const old = finds.get(squash(model));
    if (!old || old.points < points) {
      finds.set(squash(model), { label: brand + model, query: /^\S+ $/.test(brand) ? brand + model : model, exact: true, points, devices: new Set(hits.map((h) => h.device)) });
    }
  }
  if (finds.size > 0) {
    const all = [...finds.values()].sort((a, b) => b.points - a.points);
    // Once one fits the brand on the box, the rest are more likely misreadings.
    const sure = all.filter((f) => f.points > 4);
    // Two numbers for one device aren't a question. Keep the one that fits fewest.
    const best = (sure.length > 0 ? sure : all).filter((f, i, list) => !list.some((g, j) =>
      i !== j && [...g.devices].every((d) => f.devices.has(d)) && (g.devices.size < f.devices.size || j < i)));
    return best.slice(0, 6).map(({ label, query, exact }) => ({ label, query, exact }));
  }

  return [];
}

/**
 * The closest products by what the front of the box says, best first. `count` is how many devices a search finds.
 * `listed` is false when the brand and kind are clear but the checker doesn't have it.
 */
export function fromFront(texts: string[], known: Known[], count: (query: string) => number): { finds: Find[]; listed: boolean } {
  // Kinds that are printed together describe one product. Long lines are sentences about what it does or works with.
  const groups = new Map<string, { kinds: Kind[]; looks: number }>();
  const look = (lines: string[], most: number) => {
    const here = new Map<string, Kind[]>();
    lines.forEach((line, i) => {
      const two = [line, lines[i + 1] ?? ''].filter((l) => l.split(/\s+/).filter((w) => /[a-z]{3}/i.test(w)).length <= most);
      for (const part of [...two, two.join(' ')]) {
        const kinds = KINDS.filter((k) => k.says.test(part));
        if (kinds.length > 0) here.set(kinds.map((k) => KINDS.indexOf(k)).join(), kinds);
      }
    });
    for (const [key, kinds] of here) groups.set(key, { kinds, looks: (groups.get(key)?.looks ?? 0) + 1 });
  };
  const all = texts.map((t) => t.split('\n').map((l) => l.trim()).filter((l) => /[a-z]{3}/i.test(l)));
  for (const lines of all) look(lines, 5);
  if (groups.size === 0) for (const lines of all) look(lines, Infinity);

  // Each group, and the same with words left out, because the lists may not mention all of them.
  const sets = new Map<string, { kinds: Kind[]; looks: number }>();
  for (const { kinds, looks } of groups.values()) {
    const some = kinds.slice(0, 6);
    for (let bits = 1; bits < 1 << some.length; bits += 1) {
      const set = some.filter((_, i) => bits & (1 << i));
      if (set.every((k) => k.detail)) continue;
      const key = set.map((k) => KINDS.indexOf(k)).join();
      sets.set(key, { kinds: set, looks: Math.max(looks, sets.get(key)?.looks ?? 0) });
    }
  }
  const main = (s: { kinds: Kind[] }) => s.kinds.filter((k) => !k.detail).length;
  const order = [...sets.values()].sort((a, b) =>
    main(b) - main(a) || b.kinds.length - a.kinds.length || b.looks - a.looks || KINDS.indexOf(a.kinds[0]!) - KINDS.indexOf(b.kinds[0]!));

  const text = texts.join('\n');
  // Curtains and blinds are listed apart, so for those the word on the box is the best one to search for.
  const on = (word: string) => Number(text.toLowerCase().includes(word));
  const wordsFor = (k: Kind) => (k.asPrinted ? [...k.words].sort((a, b) => on(b) - on(a)) : k.words);
  const radios = [/\bz-?wave\b/i, /\bzigbee\b/i].map((r) => r.test(text));
  const radio = radios[0] === radios[1] ? '' : radios[0] ? 'Z-Wave' : 'Zigbee';
  const makers = [...brandsIn(texts, known).values()].sort((a, b) => b.looks - a.looks || b.name.length - a.name.length).map((b) => b.name);
  // The radio on the box rules out the other kind, as long as that leaves something.
  for (const also of radio ? [` ${radio}`, ''] : ['']) {
    for (const maker of makers) {
      const finds: Find[] = [];
      let size = 0;
      for (const set of order) {
        if (finds.length > 0 && (main(set) < size || size > 1)) break;
        if (finds.length > 0 && set.kinds.length > 1) continue;
        // "Outdoor switch", not "switch outdoor".
        const kinds = [...set.kinds.filter((k) => k.detail), ...set.kinds.filter((k) => !k.detail)];
        let wordings = [maker];
        for (const k of kinds) wordings = wordings.flatMap((w) => wordsFor(k).map((word) => `${w} ${word}`));
        const label = wordings.find((w) => count(w + also) > 0);
        if (!label) continue;
        size = main(set);
        if (!finds.some((f) => f.label === label)) finds.push({ label, query: label + also, exact: false });
      }
      if (finds.length > 0) return { finds: finds.slice(0, 4), listed: true };
    }
  }
  // "Switch" alone fits hundreds of devices, so it isn't an answer.
  const [maker] = makers;
  if (!maker) return { finds: [], listed: false };
  const [first] = order;
  if (!first) {
    const query = radio && count(`${maker} ${radio}`) > 0 ? `${maker} ${radio}` : maker;
    return { finds: [{ label: maker, query, exact: false }], listed: count(query) > 0 };
  }
  const query = `${maker} ${first.kinds.map((k) => k.words[0]).join(' ')}`;
  return { finds: [{ label: query, query, exact: false }], listed: false };
}
