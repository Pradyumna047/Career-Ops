// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

// MyHelsinki "Hire Helsinki" provider: the open-jobs widget on
// https://www.myhelsinki.fi/hire-helsinki/ (City of Helsinki's international
// talent site). A `job_boards:` feed, wired explicitly:
//
//   - name: MyHelsinki — Hire Helsinki
//     provider: myhelsinki
//     myhelsinki:
//       city: helsinki,espoo,vantaa   # optional; the page's own default
//       category: ict                 # optional; one category id, e.g. ict
//     max_pages: 15
//
// PUBLIC JSON, NO AUTH. The page's widget calls
// `/wp-json/mhb/v1/workinfinland/jobs?limit=50&page=N&city=...` (measured
// 2026-12-20: 675 jobs in 14 pages for the three cities, 50 per page is the
// most the endpoint returns). Response shape:
//   { totalJobs, totalPages, categories: [...], cities: [...],
//     jobs: [ { title, employer: { name, city, imageUrl }, expireDate, externalUrl } ] }
// The feed carries no posting date or id. `externalUrl` is the posting on the
// board that published it (jobly.fi, thehub.fi, tyomarkkinatori.fi, an
// employer's Workday ...), so it is the job URL and the dedup key. It is
// display-only here: never fetched by this provider.
//
// robots.txt (2026-12-20) allows everything but `/*?s=*`, author and tag pages.

const ORIGIN = 'https://www.myhelsinki.fi';
const FEED_PATH = '/wp-json/mhb/v1/workinfinland/jobs';
const PER_PAGE = 50;
const DEFAULT_CITY = 'helsinki,espoo,vantaa';
const DEFAULT_MAX_PAGES = 15;
const MAX_PAGES_CAP = 40;
const INTER_PAGE_DELAY_MS = 500;

/** @param {any} entry */
function resolveMaxPages(entry) {
  const v = entry?.max_pages;
  if (Number.isInteger(v) && v > 0) return Math.min(v, MAX_PAGES_CAP);
  return DEFAULT_MAX_PAGES;
}

/** Build one page URL. Exported for tests. */
export function myhelsinkiPageUrl(entry, page) {
  const cfg = (entry && entry.myhelsinki) || {};
  const params = new URLSearchParams({ limit: String(PER_PAGE), page: String(page) });
  const city = typeof cfg.city === 'string' && cfg.city.trim() ? cfg.city.trim() : DEFAULT_CITY;
  params.set('city', city);
  if (typeof cfg.category === 'string' && cfg.category.trim()) params.set('category', cfg.category.trim());
  return `${ORIGIN}${FEED_PATH}?${params}`;
}

/**
 * Normalize one job. Exported for tests.
 * @param {any} j
 * @returns {{ title: string, url: string, company: string, location: string } | null}
 */
export function normalizeMyhelsinkiJob(j) {
  if (!j || typeof j !== 'object') return null;
  const title = typeof j.title === 'string' ? j.title.trim() : '';
  if (!title) return null;
  let url = '';
  try {
    const u = new URL(String(j.externalUrl || '').trim());
    if (u.protocol === 'https:') url = u.href;
  } catch { /* dropped below */ }
  if (!url) return null;
  const company = typeof j.employer?.name === 'string' && j.employer.name.trim() ? j.employer.name.trim() : 'Unknown employer';
  const city = typeof j.employer?.city === 'string' ? j.employer.city.trim() : '';
  const location = [city, 'Finland'].filter(Boolean).join(', ');
  return { title, url, company, location };
}

/** @type {Provider} */
export default {
  id: 'myhelsinki',

  detect(entry) {
    return entry?.provider === 'myhelsinki' ? { url: `${ORIGIN}/hire-helsinki/` } : null;
  },

  async fetch(entry, ctx) {
    const maxPages = ctx.maxPages ? Math.min(ctx.maxPages, resolveMaxPages(entry)) : resolveMaxPages(entry);
    const out = [];
    const seen = new Set();
    for (let page = 1; page <= maxPages; page++) {
      if (page > 1 && ctx.sleep) await ctx.sleep(INTER_PAGE_DELAY_MS);
      const json = await ctx.fetchJson(myhelsinkiPageUrl(entry, page), { redirect: 'error' });
      if (!json || !Array.isArray(json.jobs)) {
        throw new Error(`myhelsinki: unexpected response on page ${page}, expected { jobs: [...] }`);
      }
      for (const j of json.jobs) {
        const job = normalizeMyhelsinkiJob(j);
        if (job && !seen.has(job.url)) { seen.add(job.url); out.push(job); }
      }
      const totalPages = Number(json.totalPages);
      if (json.jobs.length < PER_PAGE || (Number.isFinite(totalPages) && page >= totalPages)) break;
      if (page === maxPages && Number.isFinite(totalPages) && totalPages > maxPages) {
        console.warn(`⚠️  myhelsinki: read ${maxPages} of ${totalPages} pages; raise max_pages to read them all`);
      }
    }
    return out;
  },
};
