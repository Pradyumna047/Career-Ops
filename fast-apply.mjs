#!/usr/bin/env node
/**
 * fast-apply.mjs — fresh posting → tailored copy of YOUR LaTeX CV, fast.
 *
 * Two steps, with the writing done in between by the agent (modes/fast-apply.md):
 *
 *   1. plan   node fast-apply.mjs plan --url <posting-url> [--cv cv/master.tex]
 *             node fast-apply.mjs plan --jd <jd.txt> --company X --role Y
 *      Saves the JD, sorts every JD keyword into four buckets and lists the
 *      editable text slots of your CV. Writes output/fast-apply/<slug>/plan.json
 *      and plan.md.
 *
 *   2. build  node fast-apply.mjs build output/fast-apply/<slug>
 *      Applies patches.json (written by the agent) to a COPY of your CV. Only
 *      text inside existing slots changes: layout, sections and design stay
 *      exactly as in your template. Compiles two PDFs:
 *        cv-review.pdf  keywords you can't back yet are highlighted yellow
 *        cv.pdf         the same CV without highlights (the one you send)
 *      Then reads cv.pdf back as plain text, the way an ATS parser does, and
 *      reports which JD keywords it actually finds there.
 *
 * Keyword buckets (from config/prime-skills.yml):
 *   in_cv     already in your CV
 *   backed    you have real experience; add it where it's true
 *   light     you've used it lightly; add it, phrase it honestly
 *   review    no backing on file; added only inside [[review:...]] markers,
 *             highlighted in cv-review.pdf for you to keep or delete
 *
 * Marker syntax in patches.json text:  "... pipelines on [[review:Kafka]] ..."
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, applyPatches } from './lib/latex-content.mjs';
import { extractSkills } from './skill-extract.mjs';
import { loadSkills, canon, fetchJdText } from './fresh-alert.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CV = path.join(ROOT, 'cv/master.tex');
const OUT_ROOT = path.join(ROOT, 'output/fast-apply');
export const REVIEW_RE = /\[\[review:([^\]]+)\]\]/g;

const die = (msg) => { console.error(`fast-apply: ${msg}`); process.exit(1); };
const argVal = (args, name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

/** Rough LaTeX → text, enough for keyword matching. */
export function texToText(tex) {
  return tex
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\(?:textbf|textit|emph|underline|small|href\{[^}]*\})\s*/g, ' ')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\\([%&$#_])/g, '$1')
    .replace(/\s+/g, ' ');
}

/** Sort JD skills into buckets. Pure, for tests. */
export function bucketKeywords(jdSkills, cvSkills, profile) {
  const inCv = new Set([...cvSkills].map(canon));
  const out = { in_cv: [], backed: [], light: [], review: [] };
  for (const s of jdSkills) {
    const k = canon(s);
    if (inCv.has(k)) out.in_cv.push(s);
    else if (profile.backed.has(k)) out.backed.push(s);
    else if (profile.light.has(k)) out.light.push(s);
    else out.review.push(s);
  }
  return out;
}

/** Turn [[review:X]] markers into LaTeX. Runs AFTER escaping. Pure, for tests. */
export function renderMarkers(tex) {
  return tex.replace(REVIEW_RE, (_, kw) => `\\kwreview{${kw.trim()}}`);
}

/** Add the \kwreview definition just before \begin{document}. */
export function withReviewMacro(tex, highlight) {
  const def = highlight
    ? '\\usepackage{xcolor}\n\\providecommand{\\kwreview}[1]{\\colorbox{yellow}{#1}}\n'
    : '\\providecommand{\\kwreview}[1]{#1}\n';
  const i = tex.indexOf('\\begin{document}');
  if (i < 0) throw new Error('no \\begin{document} in CV');
  return tex.slice(0, i) + `% fast-apply review marker\n${def}` + tex.slice(i);
}

export function slugify(...parts) {
  return parts.filter(Boolean).join('-').toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'posting';
}

// ── plan ──────────────────────────────────────────────────────────────────
async function plan(args) {
  const url = argVal(args, '--url');
  const jdFile = argVal(args, '--jd');
  const cvPath = path.resolve(argVal(args, '--cv') || DEFAULT_CV);
  if (!url && !jdFile) die('pass --url <posting> or --jd <file>');
  if (!existsSync(cvPath)) die(`CV not found: ${cvPath} (put your master CV at cv/master.tex or pass --cv)`);

  const jd = jdFile ? readFileSync(jdFile, 'utf8') : await fetchJdText(url);
  if (!jd || jd.length < 200) die('could not read the job description. Save it to a .txt file and use --jd');

  const company = argVal(args, '--company') || '';
  const role = argVal(args, '--role') || '';
  const slug = argVal(args, '--slug') || slugify(company, role) + '-' + new Date().toISOString().slice(0, 10);
  const dir = path.join(OUT_ROOT, slug);
  mkdirSync(dir, { recursive: true });

  const tex = readFileSync(cvPath, 'utf8');
  const manifest = buildManifest(cvPath, tex);
  const jdSkills = [...extractSkills(jd)];
  const cvSkills = extractSkills(texToText(tex));
  const buckets = bucketKeywords(jdSkills, cvSkills, loadSkills());

  writeFileSync(path.join(dir, 'jd.txt'), jd);
  const planObj = { url: url || null, company, role, cv: cvPath, created: new Date().toISOString(), keywords: buckets, extra_keywords: [], manifest };
  writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(planObj, null, 2));

  const md = [
    `# Fast-apply plan — ${company || 'company?'} · ${role || 'role?'}`,
    url ? `Posting: ${url}` : null,
    '',
    `JD skills found: ${jdSkills.length}`,
    `- Already in CV (${buckets.in_cv.length}): ${buckets.in_cv.join(', ') || '—'}`,
    `- Backed, add where true (${buckets.backed.length}): ${buckets.backed.join(', ') || '—'}`,
    `- Light, add honestly (${buckets.light.length}): ${buckets.light.join(', ') || '—'}`,
    `- No backing on file → add only as [[review:…]] (${buckets.review.length}): ${buckets.review.join(', ') || '—'}`,
    '',
    manifest.supported
      ? `CV template family: ${manifest.family}, ${manifest.slots.length} editable slots (ids in plan.json).`
      : `CV template not recognised by the slot parser: ${manifest.error}`,
    '',
    'Next: write patches.json in this folder, then run',
    `  node fast-apply.mjs build ${path.relative(ROOT, dir)}`,
  ].filter((l) => l !== null).join('\n');
  writeFileSync(path.join(dir, 'plan.md'), md + '\n');
  console.log(md);
  if (!manifest.supported) process.exitCode = 3;
}

// ── build ─────────────────────────────────────────────────────────────────
function compile(dir, base) {
  // Two passes so references settle; -interaction stops it hanging on errors.
  for (let i = 0; i < 2; i++) {
    const r = spawnSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', `${base}.tex`], { cwd: dir, encoding: 'utf8' });
    if (r.error) return { ok: false, log: `pdflatex not found: ${r.error.message}` };
    if (r.status !== 0) return { ok: false, log: (r.stdout || '').split('\n').filter((l) => l.startsWith('!') || /^l\.\d+/.test(l)).slice(0, 10).join('\n') };
  }
  return { ok: true };
}

function pdfPages(pdf) {
  const r = spawnSync('pdfinfo', [pdf], { encoding: 'utf8' });
  const m = /Pages:\s+(\d+)/.exec(r.stdout || '');
  return m ? Number(m[1]) : null;
}

function pdfText(pdf) {
  const r = spawnSync('pdftotext', ['-layout', pdf, '-'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout : '';
}

/** Which JD keywords survive into the parsed PDF text. Pure, for tests. */
export function coverage(keywords, text) {
  const found = new Set([...extractSkills(text)].map(canon));
  const lower = text.toLowerCase();
  const hit = [];
  const miss = [];
  for (const k of keywords) {
    if (found.has(canon(k)) || lower.includes(String(k).toLowerCase())) hit.push(k);
    else miss.push(k);
  }
  return { hit, miss, pct: keywords.length ? Math.round((100 * hit.length) / keywords.length) : 100 };
}

function build(args) {
  const dir = path.resolve(args[0] || die('usage: node fast-apply.mjs build <plan-folder>'));
  const planObj = JSON.parse(readFileSync(path.join(dir, 'plan.json'), 'utf8'));
  const patchFile = path.join(dir, 'patches.json');
  if (!existsSync(patchFile)) die(`write ${patchFile} first ({"patches":[{"id":"bullet-0","text":"..."}]})`);
  const { patches = [] } = JSON.parse(readFileSync(patchFile, 'utf8'));

  const masterTex = readFileSync(planObj.cv, 'utf8');
  const manifest = buildManifest(planObj.cv, masterTex);
  if (!manifest.supported) die(manifest.error);
  const unknown = patches.filter((p) => !manifest.slots.some((s) => s.id === p.id)).map((p) => p.id);
  if (unknown.length) die(`patch ids not in your CV: ${unknown.join(', ')} (CV changed since plan? re-run plan)`);

  const reviewKeywords = [...new Set(patches.flatMap((p) => [...String(p.text).matchAll(REVIEW_RE)].map((m) => m[1].trim())))];
  const patched = renderMarkers(applyPatches(masterTex, patches, manifest.slots));

  // Copy anything the template \input's or includes sitting next to it (cls, sty, images).
  const cvDir = path.dirname(planObj.cv);
  for (const f of ['.cls', '.sty']) {
    for (const name of (spawnSync('ls', [cvDir], { encoding: 'utf8' }).stdout || '').split('\n')) {
      if (name.endsWith(f)) copyFileSync(path.join(cvDir, name), path.join(dir, name));
    }
  }

  writeFileSync(path.join(dir, 'cv.tex'), withReviewMacro(patched, false));
  writeFileSync(path.join(dir, 'cv-review.tex'), withReviewMacro(patched, true));

  // Master page count, to catch a tailored CV that spills onto a new page.
  writeFileSync(path.join(dir, '_master.tex'), masterTex);
  const masterBuild = compile(dir, '_master');
  const masterPages = masterBuild.ok ? pdfPages(path.join(dir, '_master.pdf')) : null;

  const final = compile(dir, 'cv');
  if (!final.ok) die(`cv.tex did not compile:\n${final.log}`);
  const review = compile(dir, 'cv-review');

  const pages = pdfPages(path.join(dir, 'cv.pdf'));
  const text = pdfText(path.join(dir, 'cv.pdf'));
  const k = planObj.keywords;
  const all = [...k.in_cv, ...k.backed, ...k.light, ...k.review, ...(planObj.extra_keywords || [])];
  const cov = coverage(all, text);

  const issues = [];
  if (!text.trim()) issues.push('PDF has no extractable text: an ATS would read nothing.');
  if (masterPages && pages && pages !== masterPages) issues.push(`Page count changed: ${masterPages} → ${pages}. Shorten the longest patched bullets.`);
  if (/\uFFFD/.test(text)) issues.push('Some characters do not survive text extraction (shown as �).');
  if (!review.ok) issues.push('cv-review.tex did not compile (cv.pdf is fine).');

  const report = [
    `# Fast-apply build — ${planObj.company} · ${planObj.role}`,
    '',
    `ATS keyword coverage in cv.pdf: **${cov.pct}%** (${cov.hit.length}/${all.length})`,
    cov.miss.length ? `Still missing: ${cov.miss.join(', ')}` : 'Every JD keyword is present in the parsed text.',
    '',
    reviewKeywords.length
      ? `**Check before sending.** These are in the CV with no backing on file: ${reviewKeywords.join(', ')}.\nOpen cv-review.pdf (highlighted), and for each one either keep it because you can talk about it in an interview, or delete it from patches.json and re-run build.`
      : 'No unbacked keywords were added.',
    '',
    `Pages: ${pages ?? '?'}${masterPages ? ` (master: ${masterPages})` : ''}`,
    issues.length ? `\nIssues:\n${issues.map((i) => `- ${i}`).join('\n')}` : '\nNo parsing issues found.',
    '',
    `Send: ${path.join(dir, 'cv.pdf')}`,
  ].join('\n');
  writeFileSync(path.join(dir, 'report.md'), report + '\n');
  console.log(report);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'plan') plan(rest).catch((e) => die(e.message));
  else if (cmd === 'build') build(rest);
  else die('usage: node fast-apply.mjs plan --url <url> | build <folder>');
}
