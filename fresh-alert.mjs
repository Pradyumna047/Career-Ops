#!/usr/bin/env node
/**
 * fresh-alert.mjs — run the portal scan and push every NEW matching posting
 * to your phone through ntfy, so you can apply while the applicant count is low.
 *
 * Each alert shows: role, company, location, how long ago it was posted (when
 * the board says), and a quick skill match against config/prime-skills.yml.
 * Tapping the notification opens the posting.
 *
 * Usage:
 *   NTFY_TOPIC=my-secret-topic node fresh-alert.mjs
 *   node fresh-alert.mjs --since 2         # scan window in days (default 2)
 *   node fresh-alert.mjs --dry-run         # print alerts, don't push
 *   node fresh-alert.mjs --no-jd           # skip fetching JDs (faster, no skill match)
 *   node fresh-alert.mjs --mode wide       # wide scan: ~15k registry boards (portals-wide/part-NN.yml)
 *                                          # + full public directories of Greenhouse, Lever,
 *                                          # Ashby, Workday, Workable and JOIN (scan-ats-full.mjs)
 *   --other-history <tsv>                  # the other workflow's history, to avoid double alerts
 *   node fresh-alert.mjs --digest --days 14  # one list of German jobs first seen in the last N days
 *
 * Env:
 *   NTFY_TOPIC    required unless --dry-run. Treat it like a password: anyone
 *                 who knows the topic name can read your alerts.
 *   NTFY_SERVER   default https://ntfy.sh
 *   NTFY_TOKEN    optional access token, if you use a protected topic
 *   MAX_PUSHES    max individual notifications per run (default 15); the rest
 *                 arrive as one summary notification
 *
 * First run: when data/scan-history.tsv does not exist yet, every posting in the
 * window counts as "new". That run only seeds the history and sends a single
 * "alerts are live" message instead of flooding your phone.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadYaml } from './lib/yaml-document.mjs';
import { parsedScanHistory } from './lib/scan-history-columns.mjs';
import { extractSkills, canonicalize } from './skill-extract.mjs';
import { htmlToText } from './providers/_html-to-text.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HISTORY = process.env.CAREER_OPS_SCAN_HISTORY || path.join(ROOT, 'data/scan-history.tsv');
const LOG = path.join(ROOT, 'data/fresh-alerts.md');
const SKILLS_FILE = path.join(ROOT, 'config/prime-skills.yml');

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const DRY_RUN = flag('--dry-run');
const FETCH_JD = !flag('--no-jd');
const SINCE = value('--since', '2');
const MAX_PUSHES = Number(process.env.MAX_PUSHES || 15);
const NTFY_SERVER = (process.env.NTFY_SERVER || 'https://ntfy.sh').replace(/\/$/, '');
const NTFY_TOPIC = process.env.NTFY_TOPIC || '';
const NTFY_TOKEN = process.env.NTFY_TOKEN || '';

// ── skills ────────────────────────────────────────────────────────────────
export function loadSkills(file = SKILLS_FILE) {
  if (!existsSync(file)) return { backed: new Set(), light: new Set() };
  const doc = loadYaml(readFileSync(file, 'utf8')) || {};
  const norm = (list) => new Set((list || []).map((s) => canon(String(s))));
  return { backed: norm(doc.backed), light: norm(doc.light) };
}

export function canon(skill) {
  const c = canonicalize(skill);
  return String(c || skill).toLowerCase();
}

/** Compare a JD's skills with the profile. Pure, for tests. */
export function scoreSkills(jdSkills, skills) {
  const have = [];
  const missing = [];
  for (const s of jdSkills) {
    const k = canon(s);
    if (skills.backed.has(k) || skills.light.has(k)) have.push(s);
    else missing.push(s);
  }
  return { have, missing, total: jdSkills.length };
}

// ── time ──────────────────────────────────────────────────────────────────
export function ageLabel(postedAt, now = Date.now()) {
  if (!postedAt) return '';
  // scan-history stores a calendar date (YYYY-MM-DD), not a time.
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(postedAt))) {
    const today = new Date(now).toISOString().slice(0, 10);
    const days = Math.round((Date.parse(today) - Date.parse(postedAt)) / 86400000);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    return `${days} days ago`;
  }
  const t = Number.isFinite(Number(postedAt)) ? Number(postedAt) : Date.parse(postedAt);
  if (!Number.isFinite(t)) return '';
  const mins = Math.max(0, Math.round((now - t) / 60000));
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}


// ── Germany ───────────────────────────────────────────────────────────────
// Alerts for jobs in Germany get a flag and top priority, so they stand out
// among remote roles from elsewhere. Nothing is filtered out.
const DE_PLACES = ['germany', 'deutschland', 'deutschlandweit', 'berlin', 'munich', 'münchen', 'muenchen',
  'hamburg', 'stuttgart', 'frankfurt', 'cologne', 'köln', 'koeln', 'düsseldorf', 'duesseldorf', 'leipzig',
  'dresden', 'karlsruhe', 'heidelberg', 'mannheim', 'nuremberg', 'nürnberg', 'nuernberg', 'hannover',
  'hanover', 'bonn', 'eschborn', 'rostock', 'wismar', 'bremen', 'essen', 'dortmund', 'münster', 'muenster',
  'aachen', 'freiburg', 'mainz', 'wiesbaden', 'darmstadt', 'potsdam', 'kiel', 'lübeck', 'augsburg',
  'regensburg', 'ingolstadt', 'ulm', 'wolfsburg', 'braunschweig', 'bielefeld', 'jena', 'erlangen',
  'walldorf', 'böblingen', 'sindelfingen', 'ludwigsburg', 'dach',
  // federal states, for boards that write "<town>, <state>"
  'baden-württemberg', 'bavaria', 'bayern', 'brandenburg', 'hesse', 'hessen', 'lower saxony',
  'niedersachsen', 'mecklenburg', 'north rhine-westphalia', 'nordrhein-westfalen', 'nrw',
  'rhineland-palatinate', 'rheinland-pfalz', 'saarland', 'saxony', 'sachsen', 'saxony-anhalt',
  'sachsen-anhalt', 'schleswig-holstein', 'thuringia', 'thüringen'];
export function isGerman(location) {
  const raw = String(location || '');
  const l = raw.toLowerCase();
  // country code only in capitals ("Berlin, DE", "Remote (DE)"), so Spanish
  // "de" in "Ciudad de México" doesn't count
  return /\bDE\b/.test(raw) || DE_PLACES.some((p) => new RegExp(`(^|[^a-zäöü])${p}([^a-zäöü]|$)`).test(l));
}

// ── Other target countries ────────────────────────────────────────────────
// Netherlands, Denmark, Finland and the Gulf get their own flag so the
// country is clear at a glance. Germany keeps top priority.
const OTHER_PLACES = [
  ['🇳🇱', ['netherlands', 'nederland', 'amsterdam', 'amstelveen', 'rotterdam', 'the hague', 'den haag', 'utrecht',
    'eindhoven', 'delft', 'leiden', 'haarlem', 'hoofddorp', 'groningen', 'nijmegen', 'arnhem', 'amersfoort']],
  ['🇩🇰', ['denmark', 'danmark', 'copenhagen', 'københavn', 'kobenhavn', 'aarhus', 'odense', 'aalborg', 'lyngby',
    'billund', 'kolding']],
  ['🇫🇮', ['finland', 'suomi', 'helsinki', 'espoo', 'vantaa', 'tampere', 'turku', 'oulu']],
  ['🇦🇪', ['united arab emirates', 'uae', 'dubai', 'abu dhabi', 'sharjah']],
  ['🇸🇦', ['saudi arabia', 'ksa', 'riyadh', 'jeddah']],
  ['🇶🇦', ['qatar', 'doha']],
  ['🇰🇼', ['kuwait']],
  ['🇧🇭', ['bahrain', 'manama']],
  ['🇴🇲', ['oman', 'muscat']],
];
/** Flag for a target country other than Germany, or ''. Pure, for tests. */
export function otherCountryFlag(location) {
  const l = String(location || '').toLowerCase();
  for (const [flag, places] of OTHER_PLACES) {
    if (places.some((p) => new RegExp(`(^|[^a-zäöüøåæ])${p}([^a-zäöüøåæ]|$)`).test(l))) return flag;
  }
  return '';
}

// ── JD text ───────────────────────────────────────────────────────────────
export async function fetchJdText(url) {
  try {
    const { fetchJdViaKnownApi } = await import('./browser-extract.mjs');
    const api = await fetchJdViaKnownApi(url, 20000, 12000);
    if (api?.text) return api.text;
  } catch { /* fall through to plain fetch */ }
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(12000),
      headers: { 'user-agent': 'Mozilla/5.0 (career-ops fresh-alert)' },
      redirect: 'follow',
    });
    if (!res.ok) return '';
    return htmlToText(await res.text(), { cap: 20000 });
  } catch {
    return '';
  }
}

// ── ntfy ──────────────────────────────────────────────────────────────────
async function push(msg) {
  if (DRY_RUN) {
    console.log('\n[dry-run push]', JSON.stringify(msg, null, 2));
    return true;
  }
  const headers = { 'content-type': 'application/json' };
  if (NTFY_TOKEN) headers.authorization = `Bearer ${NTFY_TOKEN}`;
  try {
    const res = await fetch(NTFY_SERVER, {
      method: 'POST',
      headers,
      body: JSON.stringify({ topic: NTFY_TOPIC, ...msg }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) console.error(`ntfy: HTTP ${res.status} ${await res.text().catch(() => '')}`);
    return res.ok;
  } catch (e) {
    console.error(`ntfy: ${e.message}`);
    return false;
  }
}

/** Build one notification for one posting. Pure, for tests. */
export function buildAlert(row, match) {
  const where = row.location ? ` · ${row.location}` : '';
  const age = ageLabel(row.posted_at);
  const lines = [`${row.company || 'Unknown company'}${where}`];
  if (age) lines.push(`Posted ${age}`);
  let priority = 4;
  const tags = ['briefcase'];
  if (match && match.total) {
    lines.push(`Skills: ${match.have.length}/${match.total} match`);
    if (match.missing.length) lines.push(`Missing: ${match.missing.slice(0, 6).join(', ')}`);
    const ratio = match.have.length / match.total;
    if (ratio >= 0.75) { priority = 5; tags.push('fire'); }
    else if (ratio < 0.4) priority = 3;
  }
  const german = isGerman(row.location);
  if (german) { priority = 5; tags.unshift('de'); }
  const flag = german ? '🇩🇪' : otherCountryFlag(row.location);
  return {
    title: `${flag ? `${flag} ` : ''}${row.title || 'New data role'}`,
    message: lines.join('\n'),
    click: row.url,
    tags,
    priority,
    actions: [{ action: 'view', label: 'Open posting', url: row.url }],
  };
}

function logAlerts(rows) {
  if (!rows.length) return;
  mkdirSync(path.dirname(LOG), { recursive: true });
  if (!existsSync(LOG)) appendFileSync(LOG, '# Fresh alerts\n\n| seen (UTC) | company | role | location | match | url |\n|---|---|---|---|---|---|\n');
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  for (const { row, match } of rows) {
    const m = match?.total ? `${match.have.length}/${match.total}` : '';
    const cell = (s) => String(s || '').replace(/\|/g, '/');
    appendFileSync(LOG, `| ${now} | ${cell(row.company)} | ${cell(row.title)} | ${cell(row.location)} | ${m} | ${row.url} |\n`);
  }
}

// ── new-posting detection ────────────────────────────────────────────────
// Both scanners append to data/scan-history.tsv. A posting is "new" when an
// `added` row for it exists after the run and did not before. Postings already
// alerted by the OTHER workflow (fast vs wide keep separate state) are dropped,
// matched by URL or by company + title, so one job never buzzes twice.

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(gmbh|ag|se|kg|co|inc|ltd|llc|m\/w\/d|w\/m\/d|m\/f\/d|f\/m\/d|all genders?)\b/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
export const roleKey = (r) => `${norm(r.company)}|${norm(r.title)}`;

function readHistory(file) {
  return existsSync(file) ? parsedScanHistory(readFileSync(file, 'utf8')) : [];
}

/** Pure, for tests. */
export function newAddedRows(beforeRows, afterRows, otherRows = []) {
  const before = new Set(beforeRows.filter((r) => r.status === 'added').map((r) => r.url));
  const otherUrls = new Set(otherRows.filter((r) => r.status === 'added').map((r) => r.url));
  const otherRoles = new Set(otherRows.filter((r) => r.status === 'added').map(roleKey));
  const seenRoles = new Set();
  const out = [];
  for (const r of afterRows) {
    if (r.status !== 'added' || before.has(r.url) || otherUrls.has(r.url)) continue;
    const k = roleKey(r);
    if (otherRoles.has(k) || seenRoles.has(k)) continue;
    seenRoles.add(k);
    out.push(r);
  }
  return out;
}

function run(cmd, cmdArgs, env = {}, label = '') {
  console.log(`fresh-alert: running ${cmd} ${label ? `[${label}] ` : ''}${cmdArgs.join(' ')}`);
  // stderr (progress, per-board errors) streams straight into the Actions log,
  // so a long run visibly makes progress; stdout carries the JSON summary.
  const started = Date.now();
  const r = spawnSync(process.execPath, [cmd, ...cmdArgs], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
    // GitHub's runner has 16 GB; Node's default heap is far smaller.
    env: { NODE_OPTIONS: '--max-old-space-size=8192', ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  console.log(`fresh-alert: ${cmd} finished in ${Math.round((Date.now() - started) / 60000)} min`);
  // The JSON summary on stdout says which sources failed; list them so a
  // broken board is visible in the Actions log.
  try {
    const receipt = JSON.parse((r.stdout || '').trim().split('\n').filter(Boolean).pop() || '{}');
    if (receipt.scanned != null) {
      console.log(`fresh-alert: ${cmd} scanned ${receipt.scanned} sources, found ${receipt.found}, added ${receipt.added}, failed ${receipt.errors?.length || 0}`);
    }
    for (const e of receipt.errors || []) console.log(`  ✗ ${e.company}: ${String(e.error).slice(0, 160)}`);
  } catch { /* scan-ats-full prints its own summary */ }
  if (r.status !== 0) console.log(`fresh-alert: ${cmd} exited ${r.status} (continuing with what it recorded)`);
}


// ── digest ────────────────────────────────────────────────────────────────
/** German jobs that passed the filters, first seen within `days`. Pure, for tests. */
export function digestRows(rowsList, days, now = Date.now()) {
  const since = new Date(now - days * 86400000).toISOString().slice(0, 10);
  const seen = new Set();
  const out = [];
  for (const rows of rowsList) {
    for (const r of rows) {
      if (r.status !== 'added' || !isGerman(r.location)) continue;
      if ((r.first_seen || '') < since) continue;
      const k = roleKey(r);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(r);
    }
  }
  return out.sort((a, b) => String(b.posted_at || b.first_seen).localeCompare(String(a.posted_at || a.first_seen)));
}

async function digest() {
  const days = Number(value('--days', '1'));
  const extra = value('--other-history', '');
  const rows = digestRows([readHistory(HISTORY), extra ? readHistory(extra) : []], days);
  console.log(`fresh-alert: digest of ${rows.length} German job(s) first seen in the last ${days} day(s)`);

  const line = (r) => `• ${r.title} — ${r.company}${r.location ? ` (${r.location})` : ''}\n  ${r.url}`;
  mkdirSync(path.dirname(LOG), { recursive: true });
  const md = [`# German data jobs, last ${days} day(s): ${rows.length}`, '', ...rows.map((r) => `- [${r.title}](${r.url}) — ${r.company} · ${r.location || ''} · first seen ${r.first_seen}`)].join('\n');
  await import('node:fs').then((fs) => fs.writeFileSync(path.join(ROOT, 'data/digest.md'), md + '\n'));

  if (!rows.length) {
    await push({ title: '🇩🇪 Morning digest', message: `No new German data jobs in the last ${days} day(s).`, tags: ['de'], priority: 2 });
    return;
  }
  // ntfy messages are capped at 4 KB, so send the list in chunks.
  const chunks = [];
  let cur = [];
  let size = 0;
  for (const r of rows) {
    const l = line(r);
    if (size + l.length > 3500 && cur.length) { chunks.push(cur); cur = []; size = 0; }
    cur.push(l); size += l.length + 1;
  }
  if (cur.length) chunks.push(cur);
  for (let i = 0; i < chunks.length; i++) {
    await push({
      title: `🇩🇪 ${rows.length} German data jobs (${i + 1}/${chunks.length})`,
      message: chunks[i].join('\n'),
      tags: ['de', 'newspaper'],
      priority: 4,
    });
  }
}

// ── main ──────────────────────────────────────────────────────────────────
async function main() {
  if (!DRY_RUN && !NTFY_TOPIC) {
    console.error('fresh-alert: set NTFY_TOPIC (or pass --dry-run)');
    process.exit(1);
  }
  if (flag('--digest')) return digest();
  const mode = value('--mode', 'fast');
  const otherHistory = value('--other-history', '');
  const bootstrap = !existsSync(HISTORY);
  const beforeRows = readHistory(HISTORY);

  if (!flag('--skip-scan')) {
    const dry = DRY_RUN ? ['--dry-run'] : [];
    if (mode === 'wide') {
      // The registry boards come in parts (see tools/build-wide-portals.mjs):
      // one 15k-board scan ran out of memory, and per-part runs also save
      // their results as they go.
      const partsDir = path.join(ROOT, 'portals-wide');
      const parts = existsSync(partsDir) ? readdirSync(partsDir).filter((f) => f.endsWith('.yml')).sort() : [];
      for (const part of parts) {
        run('scan.mjs', ['--since', String(value('--since', '3')), '--json', '--quiet', ...dry], {
          CAREER_OPS_PORTALS: path.join(partsDir, part),
          CAREER_OPS_SCAN_CONCURRENCY: process.env.CAREER_OPS_SCAN_CONCURRENCY || '24',
        }, part);
      }
      const ats = process.env.WIDE_ATS || 'greenhouse,lever,ashby,workday,workable,join';
      run('scan-ats-full.mjs', ['--since', String(value('--since', '3')), '--ats', ats, '--resume-if-compatible', '--json', ...dry]);
    } else {
      run('scan.mjs', ['--since', String(SINCE), '--json', '--quiet', ...dry]);
    }
  }

  const fresh = newAddedRows(beforeRows, readHistory(HISTORY), otherHistory ? readHistory(otherHistory) : []);
  console.log(`fresh-alert: ${fresh.length} new posting(s) in ${mode} mode`);

  if (bootstrap && !DRY_RUN) {
    await push({
      title: mode === 'wide' ? 'Wide job scan is live' : 'Job alerts are live',
      message: `First ${mode} scan seeded ${fresh.length} current postings. From now on you'll only hear about new ones.`,
      tags: ['white_check_mark'],
      priority: 3,
    });
    return;
  }
  if (!fresh.length) return;

  const skills = loadSkills();
  const results = [];
  for (const row of fresh) {
    let match = null;
    if (FETCH_JD && results.length < 60) {
      const text = await fetchJdText(row.url);
      if (text) match = scoreSkills([...extractSkills(text)], skills);
    }
    results.push({ row, match });
  }

  // Best matches first, freshest first among equals.
  const ratio = (m) => (m && m.total ? m.have.length / m.total : 0.5);
  results.sort((a, b) => ratio(b.match) - ratio(a.match)
    || String(b.row.posted_at).localeCompare(String(a.row.posted_at)));

  for (const { row, match } of results.slice(0, MAX_PUSHES)) await push(buildAlert(row, match));
  const rest = results.slice(MAX_PUSHES);
  if (rest.length) {
    await push({
      title: `${rest.length} more new data roles`,
      message: rest.slice(0, 20).map(({ row }) => `• ${row.title} — ${row.company}`).join('\n'),
      tags: ['card_index'],
      priority: 3,
    });
  }
  if (!DRY_RUN) logAlerts(results);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(e); process.exit(1); });
