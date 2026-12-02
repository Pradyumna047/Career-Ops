import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageLabel, scoreSkills, buildAlert, canon } from '../fresh-alert.mjs';

const skills = {
  backed: new Set(['Python', 'SQL', 'dbt', 'BigQuery', 'Airflow', 'PostgreSQL'].map(canon)),
  light: new Set(['AWS'].map(canon)),
};

test('scoreSkills splits matched and missing, light counts as matched', () => {
  const r = scoreSkills(['Python', 'Kafka', 'AWS', 'Postgres'], skills);
  assert.deepEqual(r.have, ['Python', 'AWS', 'Postgres']);
  assert.deepEqual(r.missing, ['Kafka']);
  assert.equal(r.total, 4);
});

test('ageLabel handles calendar dates and timestamps', () => {
  const now = Date.parse('2026-12-02T15:00:00Z');
  assert.equal(ageLabel('2026-12-02', now), 'today');
  assert.equal(ageLabel('2026-12-01', now), 'yesterday');
  assert.equal(ageLabel('2026-11-28', now), '4 days ago');
  assert.equal(ageLabel(now - 25 * 60000, now), '25 min ago');
  assert.equal(ageLabel('', now), '');
});

test('buildAlert raises priority for strong matches and links the posting', () => {
  const row = { url: 'https://x.test/job/1', title: 'Data Engineer', company: 'Acme', location: 'Berlin', posted_at: '' };
  const strong = buildAlert(row, { have: ['a', 'b', 'c'], missing: ['d'], total: 4 });
  assert.equal(strong.priority, 5);
  assert.equal(strong.click, row.url);
  assert.match(strong.message, /Skills: 3\/4 match/);
  assert.match(strong.message, /Missing: d/);
  const weak = buildAlert(row, { have: ['a'], missing: ['b', 'c', 'd'], total: 4 });
  assert.equal(weak.priority, 3);
  const none = buildAlert(row, null);
  assert.equal(none.priority, 4);
});
