import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectBlocks, rankProjects, pickProjects, jdTerms, plain } from '../project-picker.mjs';

const CV = String.raw`\section{Technical Projects}

\project{Telco Lakehouse}{\href{https://github.com/x/Telco_Lakehouse}{Repository}}
Tech Stack: Databricks (Unity Catalog, Auto Loader), PySpark, SQL, dbt
\begin{itemize}
  \item Built a \textbf{bronze/silver/gold lakehouse} with an SCD Type 2 dimension and a data quality gate.
\end{itemize}

%\textbf{Fraud Detection} \hfill \href{https://github.com/x/Fraud_detection}{Repository} \\
%Tech Stack: Python, XGBoost, SHAP
%\begin{itemize}
%  \item Trained \textbf{machine learning} models on fraud data and explained them with SHAP.
%\end{itemize}

\section{Certifications}
\begin{itemize}
  \item \textbf{\href{https://x}{dbt Fundamentals}} \hfill 09/2026
\end{itemize}`;

test('projectBlocks finds live and commented-out projects, not certifications', () => {
  const p = projectBlocks(CV);
  assert.deepEqual(p.map((x) => [x.name, x.onCv]), [['Telco Lakehouse', true], ['Fraud Detection', false]]);
  assert.equal(p[0].repo, 'github.com/x/Telco_Lakehouse');
  assert.match(p[1].text, /XGBoost/);
});

test('rankProjects puts the project that names the ad\'s terms first', () => {
  const p = projectBlocks(CV);
  const ml = 'ML Engineer: machine learning for fraud with XGBoost and SHAP. Python required. Python daily.';
  assert.equal(rankProjects(ml, p)[0].name, 'Fraud Detection');
  const de = 'Data Engineer: Databricks, Unity Catalog, PySpark, dbt, data quality, lakehouse.';
  const top = rankProjects(de, p)[0];
  assert.equal(top.name, 'Telco Lakehouse');
  assert.ok(top.matched.includes('Unity Catalog') && top.matched.includes('dbt'));
});

test('pickProjects drops projects that match nothing and caps at n', () => {
  const p = projectBlocks(CV);
  assert.deepEqual(pickProjects('Frontend role: React and CSS only.', p), []);
  assert.equal(pickProjects('SQL, Python, dbt, XGBoost', p, 1).length, 1);
});

test('ties keep the pool order', () => {
  const p = [{ name: 'A', text: 'SQL' }, { name: 'B', text: 'SQL' }];
  assert.deepEqual(rankProjects('We use SQL', p).map((x) => x.name), ['A', 'B']);
});

test('jdTerms counts repeats and plain strips LaTeX', () => {
  const t = jdTerms('dbt dbt dbt and a lakehouse');
  assert.equal(t.find((x) => x.term === 'dbt').n, 3);
  assert.ok(t.some((x) => x.term === 'lakehouse'));
  assert.equal(plain('\\textbf{0.6\\% of CDRs} on Co\\gt Operating'), '0.6% of CDRs on Co>Operating');
});
