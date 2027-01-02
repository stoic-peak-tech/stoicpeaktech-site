# stoicpeaktech-site

Source for [stoicpeaktech.com](https://stoicpeaktech.com), the website for Stoic Peak Tech LLC.

The site is a small static site built with [Astro](https://astro.build). It has no client-side framework and no database.

## Pages

| Path | Source | Purpose |
| --- | --- | --- |
| `/` | `src/pages/index.astro` | Services, how it works, about, and the service request form |
| `/projects/` | `src/pages/projects.astro` | Software released by Stoic Peak Tech |
| `/mintyview/` | `src/pages/mintyview/index.astro` | Minty View support page |
| `/mintyview/privacy/` | `src/pages/mintyview/privacy.astro` | Minty View privacy policy |
| `/smart-home/device-checker/` | `src/pages/smart-home/device-checker.astro` | Smart Device Checker, built from `src/data/devices.json` |
| `/smart-home/device-checker/privacy/` | `src/pages/smart-home/device-checker/privacy.astro` | Smart Device Checker extension privacy policy |
| `/smart-home/alerts/` | `src/pages/smart-home/alerts.astro` | Smart Device Alerts, with an RSS feed at `/smart-home/alerts.xml` |
| `/smart-home/samsung-tablet-wall-panel/` | `src/pages/smart-home/samsung-tablet-wall-panel.astro` | Guide: Samsung tablet as a Home Assistant wall panel |

Shared pieces live in `src/layouts/Layout.astro` and `src/components/` (`Header.astro`, `Footer.astro`). All styling is in `src/styles/site.css`.

## Requirements

- Node.js 22.23.4 or newer (see `engines` in `package.json`)
- npm

## Local development

```sh
npm ci
npm run dev
```

The dev server prints its local address, usually `http://localhost:4321`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the local dev server |
| `npm run check` | Type-checks the Astro and TypeScript files |
| `npm run build` | Builds the static site into `dist/` |
| `npm run preview` | Serves the contents of `dist/` locally |

## Device checker data

The checker uses four files:

- `src/data/devices.json` holds the devices checked by hand.
- `src/data/where-to-buy.json` holds the store links for some of those devices.
- `public/data/device-index.json` is generated from the open Zigbee and Z-Wave device lists. Don't edit it by hand.
- `public/data/pairing.json` is generated too. It holds the Z-Wave removal, pairing and reset steps, and loads only when someone opens them.

The "Scan a box" button reads a model number from a photo. `src/scripts/scan.ts` reads the text in the browser with Tesseract.js, and `src/scripts/scan-match.ts` matches it to the devices. The photo is never uploaded. The reader is about 4.5 MB and loads only when someone scans. `public/data/eng.traineddata.gz` is its English data.

To rebuild the generated file:

```sh
cd tools/device-import
npm ci
npm run import
```

The script needs git and an internet connection, because it checks which Zigbee2MQTT pages have pairing steps. The site links to those pages and doesn't copy them, because their license is GPL. The Z-Wave steps are MIT.

The script prints what was added and removed. Update the two list versions in `tools/device-import/package.json` to pick up new devices. It uses SQLite as a temporary work area, and that file is not committed.

### Filters

The filters above the cards cover the devices checked by hand. "Works offline" means the answer is "Yes", not "Partly". "Type" uses `kinds` in `devices.json`, which every device needs. A device can have more than one. The names are listed in `device-checker.astro`, and the build stops if a device has none or one that isn't on the list.

The open Zigbee and Z-Wave lists have no types, so those results are hidden while a type is chosen, and the page says so.

### Where to buy

`src/data/where-to-buy.json` lists store links by device id. They show on the card under "Where to buy", in the order listed, with an optional `note`.

- **Which devices:** only ones with low lock-in. The build stops if a listed device no longer has it, or if "Works offline" becomes "No".
- **Which links:** the maker's page first, then stores that have the same model, sold by the store or the maker and not an outside seller. Don't show prices.
- **Affiliate links:** add `"affiliate": true` to the link. The card then marks it "(paid link)" and says you earn a commission. A line appears at the top of the page, because some programs want it visible without scrolling, and the note at the bottom changes to match. The build stops if a link looks like an affiliate link but isn't marked. Pick and order links by the rule above, never by what they pay.
- **Checking them:** open each link and look at the model, the stock and who's selling it. Then change `checked`, which is the date shown on the cards. A device can have its own `checked` date, which is used instead.
- **Cards that cover several products:** link to models that match the card's answers, and name the model in `store`.

These links are in their own file so the weekly check doesn't request them. Some stores refuse scripts or don't allow them.

### Alerts

The alerts page, its RSS feed and the "Latest alerts" box on the checker all use the same list, built in `src/data/alerts.ts`.

- **Suggestions:** `alternatives` on a card lists the ids of similar products with low lock-in, and an optional `note`. The build stops if one of them is missing or no longer has low lock-in.
- **News about a device on the checker:** add it to that card's `history` in `devices.json`. It shows on the card as "Worth knowing". Add an `alert` with a `title`, `affects` and `status` to show it on the alerts page too.
- **To show a short tag on the closed card,** add a `tag` to that `history` entry. Start it with "Alert: " for something a buyer or owner should act on or plan for, or use "Flaw fixed: install the latest update" when an update solves it. Leave it out if there's nothing to do, such as an old story or a flaw the company fixed on its own servers. The build stops if a tag starts any other way. Put the full date in a tag about a deadline, and remove or reword it once the date has passed.
- **If the news affects only some models,** list their model numbers in `models` on that `history` entry. Each one also has to be named in the note's `text` or its `affects` line. The browser extension then leaves the note out when the shopper is looking at a different model. The site always shows it.
- **If the news affects only one kind of product on a card,** such as the locks on the SwitchBot card, list words in `title_words`. The browser extension then shows the note only when the product's title has one of them. The site always shows it.
- **News with no card**, such as Home Assistant itself: add it to `items` in `src/data/news.json`.
- **If one alert covers several cards,** use the same date, title and text on each. It shows once and links to every card.

News is checked about once a week. Change `checked` in `news.json` when you add something, and at least once a month if nothing was found. The page shows that date as "Last updated".

### Weekly check

`.github/workflows/weekly-check.yml` runs every Monday. It looks for:

- brands on the US government's list of flaws used in real attacks
- Home Assistant integrations that moved between local and cloud, or were removed
- GitHub projects we link to that are archived or gone
- links that stopped working
- cards not checked in 180 days
- 100 or more changes in the Zigbee and Z-Wave lists

If it finds something, it opens one issue called "Device checker needs a review" and keeps it up to date. It closes the issue when nothing is left. It never changes the site. You can also start it from the Actions tab.

To run it yourself:

```sh
node tools/weekly-check/check.mjs
```

After a review, update the entry in `devices.json` and its `checked` dates. If a flaw doesn't apply to anything we cover, add it to `not_covered` in `tools/weekly-check/known.json`. If an archived project is still fine to recommend, add it to `archived`. To record new Home Assistant connection types, run the check with `--accept`.

GitHub turns off scheduled jobs in a public repository after 60 days with no activity, and sends an email first. News about breaches still needs a separate look.

## Deployment

Pushing to `main` runs `.github/workflows/deploy.yml`. It installs dependencies, runs `npm run check` and `npm run build`, and publishes `dist/` to GitHub Pages. The workflow can also be started by hand from the Actions tab.

The custom domain is set by `CNAME` and `public/CNAME`. The site URL used for canonical links is set in `astro.config.mjs`.

## Working on changes

Make changes on a branch and open a pull request into `main`. Check that `npm run check` and `npm run build` pass before merging, because a merge to `main` deploys to the live site.

## Notes

- `public/sitemap.xml` is maintained by hand. When you add or remove a page, update it.
- The service request form on the home page posts to [Formspree](https://formspree.io). The form's endpoint is set in `src/pages/index.astro`.
- The site has no analytics or tracking scripts. Its only third-party requests are Google Fonts (loaded in `src/layouts/Layout.astro`) and the Formspree form submission.
- This site is not open source. All rights are reserved, except for parts that belong to other projects. See `LICENSE`.
