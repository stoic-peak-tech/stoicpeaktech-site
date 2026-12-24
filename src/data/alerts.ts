import devicesData from './devices.json';
import news from './news.json';

// One list for the alerts page, the RSS feed and the "Latest alerts" box on the checker.
type Details = { title: string; affects: string; status: string };
type Entry = { date: string; text: string; source: string; alert?: Details };
export type Alert = Entry & Details & { id: string; about: string; cards: { id: string; label: string }[] };

export const checked = news.checked;

export const longDate = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

const found = new Map<string, Alert>();

function add(entry: Entry, about: string, card?: { id: string; label: string }) {
  if (!entry.alert) return;
  const { title, affects, status } = entry.alert;
  if (!title || !affects || !status) throw new Error(`An alert for ${about} on ${entry.date} is missing its title, affects or status`);
  const id = `${entry.date}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
  const same = found.get(id);
  if (!same) {
    found.set(id, { ...entry, title, affects, status, id, about, cards: card ? [card] : [] });
    return;
  }
  // The same alert can sit on several cards, but it has to say the same thing on each.
  if (same.text !== entry.text || same.affects !== affects || same.status !== status) throw new Error(`The alert "${title}" is worded differently on different cards`);
  if (card) same.cards.push(card);
}

for (const item of news.items) add(item, item.about);
for (const d of devicesData.devices) {
  for (const h of d.history as Entry[]) add(h, d.brand, { id: d.id, label: `${d.brand}: ${d.name}` });
}

export const alerts = [...found.values()].sort((a, b) => b.date.localeCompare(a.date));
