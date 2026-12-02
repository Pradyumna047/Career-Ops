import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bucketKeywords, renderMarkers, withReviewMacro, coverage, slugify, texToText } from '../fast-apply.mjs';
import { canon } from '../fresh-alert.mjs';

const profile = {
  backed: new Set(['Python', 'SQL', 'Terraform'].map(canon)),
  light: new Set(['AWS'].map(canon)),
};

test('bucketKeywords sorts JD skills by evidence', () => {
  const b = bucketKeywords(['Python', 'Terraform', 'AWS', 'Kafka'], new Set(['Python']), profile);
  assert.deepEqual(b, { in_cv: ['Python'], backed: ['Terraform'], light: ['AWS'], review: ['Kafka'] });
});

test('review markers become a macro, and the macro is defined in the preamble', () => {
  assert.equal(renderMarkers('GCP, [[review:Kafka]], [[review: Flink ]]'), 'GCP, \\kwreview{Kafka}, \\kwreview{Flink}');
  const tex = '\\documentclass{article}\n\\begin{document}x\\end{document}';
  assert.match(withReviewMacro(tex, true), /colorbox\{yellow\}[\s\S]*\\begin\{document\}/);
  assert.match(withReviewMacro(tex, false), /\\providecommand\{\\kwreview\}\[1\]\{#1\}\n\\begin\{document\}/);
});

test('coverage reads keywords from parsed text', () => {
  const c = coverage(['Python', 'Kafka', 'data quality'], 'Built Python pipelines with strong data quality checks');
  assert.deepEqual(c.hit, ['Python', 'data quality']);
  assert.deepEqual(c.miss, ['Kafka']);
  assert.equal(c.pct, 67);
});

test('helpers', () => {
  assert.equal(slugify('Acme GmbH', 'Data Engineer (m/w/d)'), 'acme-gmbh-data-engineer-m-w-d');
  assert.match(texToText('\\textbf{Cloud}{: GCP, 80\\% faster} % comment'), /Cloud : GCP, 80% faster/);
});
