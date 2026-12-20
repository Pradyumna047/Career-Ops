// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { decodeEntities } from './_html-entities.mjs';

// IamExpat (Netherlands) provider: the job board at
// https://www.iamexpat.nl/career/jobs-netherlands, for English-speaking
// internationals. A `job_boards:` feed, wired explicitly:
//
//   - name: IamExpat — IT & technology
//     provider: iamexpat
//     iamexpat:
//       categories: [it-technology]   # optional; category slugs from the site's URLs
//
// SERVER-RENDERED HTML, NO AUTH. Each category page
// (`/career/jobs-netherlands/{category}`) renders its 20 newest postings as
// `<a class="JobBoardItemCard_cardWrapper...">` cards: title in
// `span.title-7`, the city and the "Posted date Month D, YYYY" line in
// `JobBoardItemCard_jobInfoElement` divs, the advertiser's logo with its name
// as ALT. Later pages load through a Next.js server action (a POST), so this
// provider reads page 1 of each category only: the 20 newest. That is enough
// for a scan that runs every 15 minutes (the whole board had 207 jobs and
// the IT category ~40 when measured on 2026-12-20), but it is not the full
// inventory, so a long gap between runs can miss postings.
// The page is ~2.8 MB of markup.
//
// robots.txt (2026-12-20) states `Crawl-delay: 1` and does not disallow
// `/career/`; categories are read one per second.

const ORIGIN = 'https://www.iamexpat.nl';
const LIST_PATH = '/career/jobs-netherlands/';
const DEFAULT_CATEGORIES = ['it-technology'];
const CRAWL_DELAY_MS = 1000;
const SLUG_RE = /^[a-z0-9-]{1,60}$/;

/** @param {string} s */
function clean(s) {
  return decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Parse every job card on one listing page. Exported for tests.
 * @param {string} html
 * @returns {{ title: string, url: string, company: string, location: string, postedAt?: number, externalId?: string }[]}
 */
export function parseIamexpatCards(html) {
  const out = [];
  const re = /<a\s+href="(\/career\/jobs-netherlands\/[^"]+)"\s+class="JobBoardItemCard_cardWrapper[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const [, href, body] = m;
    const titleM = body.match(/<span class="title-7[^"]*">([\s\S]*?)<\/span>/);
    const title = titleM ? clean(titleM[1]) : '';
    if (!title) continue;
    const url = new URL(href, ORIGIN).href;
    const info = [...body.matchAll(/JobBoardItemCard_jobInfoElement[^"]*">([\s\S]*?)<\/div>/g)].map((x) => clean(x[1]));
    const dateText = info.find((t) => /^Posted date /i.test(t));
    const city = info.find((t) => t && !/^Posted date /i.test(t) && !/^(Permanent|Temporary|Freelance|Internship|Part[- ]time|Full[- ]time|Internship \/ Graduate)/i.test(t));
    const alt = body.match(/<img alt="([^"]*)"/);
    const company = alt && clean(alt[1]) ? clean(alt[1]) : 'IamExpat advertiser';
    /** @type {{ title: string, url: string, company: string, location: string, postedAt?: number, externalId?: string }} */
    const job = { title, url, company, location: [city, 'Netherlands'].filter(Boolean).join(', ') };
    if (dateText) {
      const t = Date.parse(`${dateText.replace(/^Posted date /i, '')} 12:00 UTC`);
      if (Number.isFinite(t)) job.postedAt = t;
    }
    const id = href.split('/').filter(Boolean).pop();
    if (id && /^[A-Za-z0-9]{10,40}$/.test(id)) job.externalId = id;
    out.push(job);
  }
  return out;
}

/** @param {any} entry */
export function iamexpatCategories(entry) {
  const list = entry?.iamexpat?.categories;
  const cats = Array.isArray(list) ? list.map((c) => String(c).trim()).filter((c) => SLUG_RE.test(c)) : [];
  return cats.length ? cats : DEFAULT_CATEGORIES;
}

/** @type {Provider} */
export default {
  id: 'iamexpat',

  detect(entry) {
    return entry?.provider === 'iamexpat' ? { url: `${ORIGIN}${LIST_PATH}` } : null;
  },

  async fetch(entry, ctx) {
    const out = [];
    const seen = new Set();
    const cats = iamexpatCategories(entry);
    for (let i = 0; i < cats.length; i++) {
      if (i > 0 && ctx.sleep) await ctx.sleep(CRAWL_DELAY_MS);
      const html = await ctx.fetchText(`${ORIGIN}${LIST_PATH}${cats[i]}`, { redirect: 'error' });
      const jobs = parseIamexpatCards(html);
      if (!jobs.length) console.warn(`⚠️  iamexpat: no job cards found in category "${cats[i]}" (page layout changed?)`);
      for (const j of jobs) if (!seen.has(j.url)) { seen.add(j.url); out.push(j); }
    }
    return out;
  },
};
