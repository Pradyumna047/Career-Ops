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
import { existsSync, readFileSync, appendFileSync, mkdirSync } from 'node:fs';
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
  return {
    title: row.title || 'New data role',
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

// ── main ──────────────────────────────────────────────────────────────────
async function main() {
  if (!DRY_RUN && !NTFY_TOPIC) {
    console.error('fresh-alert: set NTFY_TOPIC (or pass --dry-run)');
    process.exit(1);
  }
  const bootstrap = !existsSync(HISTORY);

  let stdout;
  const receiptFile = value('--receipt', '');   // testing: reuse a saved scan receipt
  if (receiptFile) {
    stdout = readFileSync(receiptFile, 'utf8');
  } else {
    const scanArgs = ['scan.mjs', '--since', String(SINCE), '--json', '--quiet'];
    if (DRY_RUN) scanArgs.push('--dry-run');
    const scan = spawnSync(process.execPath, scanArgs, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    process.stderr.write(scan.stderr || '');
    stdout = scan.stdout || '';
  }
  const lastLine = stdout.trim().split('\n').filter(Boolean).pop() || '';
  let receipt;
  try {
    receipt = JSON.parse(lastLine);
  } catch {
    console.error('fresh-alert: scan produced no JSON receipt');
    process.exit(2);
  }
  const added = receipt.added_urls || [];
  console.log(`fresh-alert: scanned ${receipt.scanned}, found ${receipt.found}, new ${added.length}, errors ${receipt.errors?.length || 0}`);

  if (bootstrap && !DRY_RUN) {
    await push({
      title: 'Job alerts are live',
      message: `First scan seeded ${added.length} current postings. From now on you'll only hear about new ones.`,
      tags: ['white_check_mark'],
      priority: 3,
    });
    return;
  }
  if (!added.length) return;

  // Look the new URLs up in scan-history for title/company/location/posted_at.
  const wanted = new Set(added);
  const rows = new Map();
  if (existsSync(HISTORY)) {
    for (const r of parsedScanHistory(readFileSync(HISTORY, 'utf8'))) {
      if (r && wanted.has(r.url) && (!rows.has(r.url) || r.status === 'added')) rows.set(r.url, r);
    }
  }

  const skills = loadSkills();
  const results = [];
  for (const url of added) {
    const row = rows.get(url) || { url };
    let match = null;
    if (FETCH_JD) {
      const text = await fetchJdText(url);
      if (text) match = scoreSkills([...extractSkills(text)], skills);
    }
    results.push({ row, match });
  }

  // Best matches first, freshest first among equals.
  const ratio = (m) => (m && m.total ? m.have.length / m.total : 0.5);
  results.sort((a, b) => ratio(b.match) - ratio(a.match)
    || (Number(b.row.posted_at) || 0) - (Number(a.row.posted_at) || 0));

  const individual = results.slice(0, MAX_PUSHES);
  for (const { row, match } of individual) await push(buildAlert(row, match));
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
