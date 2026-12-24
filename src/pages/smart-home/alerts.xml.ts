import type { APIRoute } from 'astro';
import { alerts } from '../../data/alerts';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const GET: APIRoute = ({ site }) => {
  const url = (path: string) => escape(new URL(path, site).href);
  const items = alerts.map((a) => `
    <item>
      <title>${escape(a.title)}</title>
      <link>${url(`/smart-home/alerts/#${a.id}`)}</link>
      <guid>${url(`/smart-home/alerts/#${a.id}`)}</guid>
      <pubDate>${new Date(`${a.date}T12:00:00Z`).toUTCString()}</pubDate>
      <description>${escape(`${a.text} Affects: ${a.affects} Status: ${a.status}`)}</description>
    </item>`).join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Smart Device Alerts | Stoic Peak Tech</title>
    <link>${url('/smart-home/alerts/')}</link>
    <atom:link href="${url('/smart-home/alerts.xml')}" rel="self" type="application/rss+xml"/>
    <description>Security flaws, breaches and support changes for smart home devices.</description>
    <language>en-us</language>${items}
  </channel>
</rss>
`, { headers: { 'content-type': 'application/rss+xml; charset=utf-8' } });
};
