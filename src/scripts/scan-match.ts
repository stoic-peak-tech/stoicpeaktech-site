/** Works out which devices a photo of a box could be, from the text read off it. */

export type Known = { brand: string; model: string };
/** `exact` means a model number was read. Otherwise it's only the brand and the kind of product. */
export type Find = { label: string; query: string; exact: boolean };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// Letters and digits that look alike in a photo. Both sides go through this, so O3P finds 03P.
const ALIKE: Record<string, string> = { o: '0', q: '0', i: '1', l: '1', s: '5', b: '8', z: '2', g: '6', a: '4' };
const shape = (key: string) => key.replace(/[oqilsbzga]/g, (c) => ALIKE[c] ?? c);

// Ratings, radio bands, sizes, batteries and bulb shapes look like model numbers but aren't.
const NOT_A_MODEL = /^(ip\d\d|cr\d{3,4}[a-z]?|e(12|14|26|27)|gu10|a19|a21|br\d\d|par\d\d|80211\w*|802154|\d{1,4}(w|v|a|k|ma|mah|hz|ghz|mhz|lm|ft|mm|cm|in|pcs|pack|year|years|wh|va|dbm|vac|vdc)|(ac)?\d+(v|hz|a|w)+\d*(v|hz|a|w)*|20[12]\d(0[1-9]|1[0-2])?)$/;

// Brands in the lists that are also everyday words on a box.
const NOT_A_BRAND = new Set(['smart', 'home', 'zigbee', 'zwave', 'matter']);
// Names printed on many boxes to say what a product works with. They count as the maker only when no other brand is there.
const PARTNERS = new Set(['smartthings', 'samsung', 'amazon', 'google', 'apple', 'philipshue']);

// What the box says, and the words that find it in the checker.
const KINDS: [RegExp, string][] = [
  [/\b(motion|presence|occupancy|pir)\b/i, 'motion sensor'],
  [/\b(door|window|contact)\b[\w/& ]{0,12}\bsensor/i, 'contact sensor'],
  [/\b(water|leak)\b[\w/& ]{0,12}\b(sensor|detector)/i, 'water sensor'],
  [/\b(temperature|humidity)\b/i, 'temperature sensor'],
  [/\bmultipurpose sensor/i, 'multipurpose sensor'],
  // "Button" on its own line is the product's name. Inside a sentence it could be anything.
  [/\bwireless\s(switch|button)|\bsmart button|^\W*button\W*$/im, 'button'],
  [/\bremote\b/i, 'remote'],
  [/\b(plug|outlet)\b/i, 'plug'],
  [/\bdimmer\b/i, 'dimmer'],
  [/(?<!wireless\s)\bswitch\b/i, 'switch'],
  [/\bbulb\b/i, 'bulb'],
  [/\b(lock|deadbolt)\b/i, 'lock'],
  [/\bthermostat\b/i, 'thermostat'],
  [/\b(smoke)\b/i, 'smoke'],
  [/\bsiren\b/i, 'siren'],
  [/\bdoorbell\b/i, 'doorbell'],
  [/\bcamera\b/i, 'camera'],
];

// A logo's drawn letters can read as something else. SONOFF's comes out as onoFF, Sonoee or Sanorf, and eufy's as cufy.
const LOGOS: [RegExp, string][] = [[/^(?!ignore|snore)[s5]?[a-z]{0,2}no[erf]{2,4}$/, 'sonoff'], [/^[aceo]ufy$/, 'eufy']];

// Brands that are also everyday words, and the plain words that longer brand names are made of.
const EVERYDAY = new Set(
  ('alarm alchemy alloy anchor astral august aurora automation axis bond boundary blink box buffalo busch climax cloud connect connected connecte '
    + 'control controls device devices dome easy echo electric electronics essentials first flex future genie global group halo hiking hive hunter '
    + 'insignia insta iris light lighting lights linear link logic lotus media modular nice online orbit power products quirky radium remote revolt '
    + 'ring safe scan security sensor shade shark sharp silicon simon soda solution solutions star switch systems tailwind tapestry task tech tesla '
    + 'the trust universe unknown vision white wing wisdom').split(' '),
);
const plain = (word: string) => word.length < 5 || EVERYDAY.has(word) || NOT_A_BRAND.has(word);

/**
 * The brands on the box. Noise in a photo can spell a short name, and "Control" or "Ring" can be part of a sentence.
 * So a plain name counts only if it's alone on its line in two looks at the photo, as a logo would be.
 */
function brandsIn(texts: string[], known: Known[]): Map<string, string> {
  const named = new Map<string, number>();
  const alone = new Map<string, number>();
  const logos = new Set<string>();
  const count = (to: Map<string, number>, names: Iterable<string>) => {
    for (const n of names) to.set(n, (to.get(n) ?? 0) + 1);
  };
  for (const text of texts) {
    // What it works with isn't who made it. The name can be on the line below.
    const own = text.toLowerCase().replace(/\b(works?|compatible) with\b[^\n]*(\n\s*[^\n]+)?/g, '\n');
    const here = new Set<string>();
    const lines = new Set<string>();
    for (const line of own.split('\n')) {
      const words = line.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      words.forEach((w, n) => {
        here.add(w);
        if (words[n + 1]) here.add(w + words[n + 1]);
        for (const [logo, name] of LOGOS) if (logo.test(w)) logos.add(name);
      });
      lines.add(words.join(''));
    }
    count(named, here);
    count(alone, lines);
  }

  const found = new Map<string, string>();
  const partners = new Map<string, string>();
  for (const brand of new Set(known.map((k) => k.brand))) {
    const key = squash(brand);
    if (key.length < 3 || NOT_A_BRAND.has(key) || !(named.has(key) || logos.has(key))) continue;
    const words = brand.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!logos.has(key) && words.every(plain) && (alone.get(key) ?? 0) < 2) continue;
    (PARTNERS.has(key) ? partners : found).set(key, brand);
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

/** `texts` is what each look at the photo read. */
export function findDevices(texts: string[], known: Known[]): Find[] {
  const text = texts.join('\n');
  const brands = brandsIn(texts, known);
  const branded = (k: Known) => brands.has(squash(k.brand));
  const keyed = known.map((k) => ({ ...k, key: squash(k.model) })).filter((k) => k.key.length >= 4 && /\d/.test(k.key));

  // Each word, and each pair of words, because a model is sometimes printed with a space in it.
  const tokens = new Set<string>();
  for (const line of text.split('\n')) {
    const words = line.split(/[\s,;:()[\]|]+/).map(squash).filter(Boolean);
    words.forEach((w, i) => {
      tokens.add(w);
      if (words[i + 1]) tokens.add(w + words[i + 1]);
    });
  }

  const finds = new Map<string, Find & { points: number }>();
  for (const token of tokens) {
    if (token.length < 4 || !/\d/.test(token) || NOT_A_MODEL.test(token)) continue;
    const mixed = /[a-z]/.test(token);
    // Plain numbers are mostly serial numbers and barcodes, so a short one doesn't count.
    if (!mixed && token.length < 7) continue;

    let points = 4;
    let hits = keyed.filter((k) => k.key === token);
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
      finds.set(squash(model), { label: brand + model, query: /^\S+ $/.test(brand) ? brand + model : model, exact: true, points });
    }
  }
  if (finds.size > 0) {
    const all = [...finds.values()].sort((a, b) => b.points - a.points);
    // Once one fits the brand on the box, the rest are more likely misreadings.
    const sure = all.filter((f) => f.points > 4);
    return (sure.length > 0 ? sure : all).slice(0, 6).map(({ label, query, exact }) => ({ label, query, exact }));
  }

  const maker = [...brands.values()][0];
  // "Switch" alone fits hundreds of devices, so it isn't an answer.
  if (!maker) return [];
  const kinds = KINDS.filter(([says]) => says.test(text))
    .slice(0, 4)
    .map(([, kind]) => ({ label: `${maker} ${kind}`, query: `${maker} ${kind}`, exact: false }));
  if (kinds.length > 0) return kinds;
  return [{ label: `${maker} device`, query: maker, exact: false }];
}
