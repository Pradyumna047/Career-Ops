#!/usr/bin/env node
/**
 * project-picker.mjs: which of Prime's projects fit a job ad best.
 *
 *   node project-picker.mjs --jd jd.txt [--pool cv/master.tex,cv/projects.tex] [--n 2] [--json]
 *
 * The pool is every project block in the LaTeX files given: live ones and
 * ones commented out whole, written as
 *   \project{Name}{...Repository...}  or  \textbf{Name} \hfill ...Repository...
 *   Tech Stack: ...
 *   \begin{itemize} ... \end{itemize}
 * the same blocks cv/tailor.mjs --project swaps in. Default pool:
 * cv/master.tex and cv/projects.tex.
 *
 * Score = JD terms the project also names (skills from skill-extract.mjs plus
 * the phrases below that skill-extract does not know), each weighted by how
 * often the ad repeats it. Ties keep the pool's order, so the project already
 * on the CV wins a tie. Read-only: it never edits a CV.
 */

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractSkills } from './skill-extract.mjs';
import { canon } from './fresh-alert.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// Terms data roles ask for that skill-extract.mjs has no token for.
export const PHRASES = [
  'PySpark', 'Delta Lake', 'Unity Catalog', 'Auto Loader', 'Lakeflow', 'Asset Bundles', 'lakehouse',
  'medallion', 'bronze', 'data quality', 'data modeling', 'data modelling', 'dimensional', 'star schema',
  'SCD', 'CDC', 'change data capture', 'lineage', 'data governance', 'streaming', 'batch', 'ETL', 'ELT',
  'orchestration', 'DuckDB', 'Cloud Run', 'Vertex AI', 'Gemini', 'ADK', 'MCP', 'agent', 'agentic',
  'vector', 'embedding', 'Streamlit', 'XGBoost', 'LightGBM', 'SHAP', 'machine learning', 'forecasting',
  'time series', 'fraud', 'churn', 'dashboard', 'DAX', 'Firestore', 'Firebase', 'OCR', 'NLP',
  'telecom', 'finance', 'tax', 'legal', 'retail', 'e-commerce', 'GitHub Actions', 'CI/CD', 'Airflow',
  'Cloud Storage', 'Dataproc', 'Pub/Sub', 'embedded', 'firmware', 'PCB', 'C++',
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wordRe = (term) => new RegExp(`(^|[^A-Za-z0-9])${esc(term)}(?=$|[^A-Za-z0-9])`, 'gi');
const count = (text, term) => (text.match(wordRe(term)) || []).length;

/** LaTeX → plain text, enough for matching. Pure. */
export function plain(tex) {
  return String(tex)
    .replace(/\\href\{[^}]*\}/g, ' ')
    .replace(/\\gt\b\s*/g, '>')
    .replace(/\\([%&$#_])/g, '$1')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, ' ')
    .replace(/[{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Project blocks in LaTeX source: live ones, then ones commented out whole. Pure. */
export function projectBlocks(tex) {
  const src = String(tex).replace(/\r\n/g, '\n');
  const at = src.indexOf('\\section{Technical Projects}');
  const body = at >= 0 ? src.slice(at) : src;
  const live = body.split('\n').filter((l) => !/^\s*%/.test(l)).join('\n');
  const hidden = body.split('\n').filter((l) => /^\s*%(?!-)/.test(l)).map((l) => l.replace(/^\s*%\s?/, '').trimStart()).join('\n');
  const out = [];
  for (const [s, commented] of [[live, false], [hidden, true]]) {
    for (const m of s.matchAll(/^\\(?:project|textbf)\{[^\n]*Repository[\s\S]*?^\\end\{itemize\}/gm)) {
      const name = plain(/^\\(?:project|textbf)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/.exec(m[0])?.[1] || '');
      const repo = /github\.com\/[^}\s]+/.exec(m[0])?.[0] || null;
      if (name && !out.some((p) => p.name === name)) out.push({ name, repo, onCv: !commented, text: plain(m[0]) });
    }
  }
  return out;
}

/** JD terms with how often the ad names each. Pure. */
export function jdTerms(jd) {
  const terms = new Map();
  for (const s of extractSkills(jd)) terms.set(canon(s), { term: s, n: Math.max(1, count(jd, s)) });
  for (const p of PHRASES) {
    const n = count(jd, p);
    if (n && !terms.has(canon(p))) terms.set(canon(p), { term: p, n });
  }
  return [...terms.values()];
}

/** Rank projects for a job ad. Pure. */
export function rankProjects(jd, projects) {
  const terms = jdTerms(jd);
  return projects
    .map((p, i) => {
      const own = new Set([...extractSkills(p.text)].map(canon));
      const hits = terms.filter((t) => own.has(canon(t.term)) || count(p.text, t.term) > 0);
      const score = hits.reduce((a, t) => a + 1 + Math.min(t.n - 1, 2) * 0.5, 0);
      return { ...p, score: Math.round(score * 10) / 10, matched: hits.map((t) => t.term), i };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ i, text, ...rest }) => rest);
}

/** Top n, dropping any that match nothing. Pure. */
export function pickProjects(jd, projects, n = 2) {
  return rankProjects(jd, projects).filter((p) => p.score > 0).slice(0, n);
}

export function loadPool(files) {
  // onCv only for projects live in the first file (the master CV).
  return files.flatMap((f, k) => (existsSync(f) ? projectBlocks(readFileSync(f, 'utf8')) : []).map((p) => ({ ...p, onCv: p.onCv && k === 0 })))
    .filter((p, i, all) => all.findIndex((q) => q.name === p.name) === i);
}

function main(args) {
  const val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const jdFile = val('--jd');
  if (!jdFile) { console.error('usage: node project-picker.mjs --jd <jd.txt> [--pool a.tex,b.tex] [--n 2] [--json]'); process.exit(1); }
  const pool = (val('--pool') || ['cv/master.tex', 'cv/projects.tex'].map((f) => path.join(ROOT, f)).join(','))
    .split(',').map((f) => path.resolve(f.trim()));
  const projects = loadPool(pool);
  if (!projects.length) { console.error(`project-picker: no project blocks found in ${pool.join(', ')}`); process.exit(1); }
  const jd = readFileSync(jdFile, 'utf8');
  const n = Number(val('--n') || 2);
  const ranked = rankProjects(jd, projects);
  const picks = ranked.filter((p) => p.score > 0).slice(0, n);
  if (args.includes('--json')) { console.log(JSON.stringify({ picks, ranked }, null, 2)); return; }
  console.log(`Best ${n} of ${projects.length} projects for this ad:`);
  picks.forEach((p, k) => console.log(`${k + 1}. ${p.name} (score ${p.score}${p.onCv ? ', already on master CV' : ''}): ${p.matched.join(', ')}`));
  if (!picks.length) console.log('No project names anything the ad asks for; keep the CV as it is.');
  const rest = ranked.slice(picks.length).map((p) => `${p.name} ${p.score}`);
  if (rest.length) console.log(`Others: ${rest.join('; ')}`);
  if (picks[0]) console.log(`\nLaptop CV: node cv/tailor.mjs start <Company> --jd ${jdFile} --city "<cities>" --project "${picks[0].name}"`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
