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
  const row = { url: 'https://x.test/job/1', title: 'Data Engineer', company: 'Acme', location: 'Amsterdam', posted_at: '' };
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

import { newAddedRows } from '../fresh-alert.mjs';

test('newAddedRows: only new added rows, deduped across workflows and by company+title', () => {
  const before = [{ url: 'u1', status: 'added', company: 'A', title: 'Data Engineer' }];
  const after = [
    ...before,
    { url: 'u2', status: 'added', company: 'B GmbH', title: 'Data Engineer (m/w/d)' },
    { url: 'u3', status: 'skipped_title', company: 'C', title: 'Sales' },
    { url: 'u4', status: 'added', company: 'B', title: 'Data Engineer' },          // same role, other source
    { url: 'u5', status: 'added', company: 'D', title: 'Analytics Engineer' },     // already alerted by other run
    { url: 'u6', status: 'added', company: 'E AG', title: 'Data Platform Engineer' },
  ];
  const other = [{ url: 'x', status: 'added', company: 'D', title: 'Analytics Engineer' }];
  assert.deepEqual(newAddedRows(before, after, other).map((r) => r.url), ['u2', 'u6']);
});

import { isGerman, digestRows, buildAlert as buildAlert2 } from '../fresh-alert.mjs';

test('isGerman spots German locations, not lookalikes', () => {
  for (const l of ['Berlin', 'München, Bayern', 'Remote (DE)', 'Köln · Münster, Westfalen', 'Germany; Remote', 'Hybrid - Stuttgart']) assert.ok(isGerman(l), l);
  for (const l of ['Ciudad de México', 'Remote', 'India · Remote', 'Essex, UK', 'London', 'Ulma, Spain', '']) assert.ok(!isGerman(l), l);
});

test('German alerts get a flag and top priority', () => {
  const a = buildAlert({ url: 'u', title: 'Data Engineer', company: 'X', location: 'Berlin' }, { have: ['a'], missing: ['b', 'c', 'd'], total: 4 });
  assert.equal(a.title, '🇩🇪 Data Engineer');
  assert.equal(a.priority, 5);
  const b = buildAlert({ url: 'u', title: 'Data Engineer', company: 'X', location: 'Remote - US' }, null);
  assert.equal(b.title, 'Data Engineer');
});

test('digestRows: German, added, recent, deduped across histories', () => {
  const now = Date.parse('2026-12-03T08:00:00Z');
  const fast = [
    { url: 'a', status: 'added', company: 'A GmbH', title: 'Data Engineer', location: 'Berlin', first_seen: '2026-12-02', posted_at: '2026-12-02' },
    { url: 'b', status: 'added', company: 'B', title: 'Data Engineer', location: 'Remote - US', first_seen: '2026-12-02' },
    { url: 'c', status: 'skipped_title', company: 'C', title: 'Sales', location: 'Berlin', first_seen: '2026-12-02' },
    { url: 'd', status: 'added', company: 'D', title: 'Analytics Engineer', location: 'Hamburg', first_seen: '2026-11-01' },
  ];
  const wide = [{ url: 'a2', status: 'added', company: 'A', title: 'Data Engineer (m/w/d)', location: 'Berlin, DE', first_seen: '2026-12-02' }];
  assert.deepEqual(digestRows([fast, wide], 14, now).map((r) => r.url), ['a']);
  assert.deepEqual(digestRows([fast, wide], 60, now).map((r) => r.url).sort(), ['a', 'd']);
});

import { otherCountryFlag } from '../fresh-alert.mjs';

test('NL, DK, FI and Gulf alerts get their country flag', () => {
  assert.equal(otherCountryFlag('Amsterdam, Netherlands'), '🇳🇱');
  assert.equal(otherCountryFlag('København'), '🇩🇰');
  assert.equal(otherCountryFlag('Espoo, Finland'), '🇫🇮');
  assert.equal(otherCountryFlag('Dubai, UAE'), '🇦🇪');
  assert.equal(otherCountryFlag('Riyadh'), '🇸🇦');
  for (const l of ['Romania', 'Berlin', 'Remote', '', 'Ostrava']) assert.equal(otherCountryFlag(l), '', l);
  const a = buildAlert({ url: 'u', title: 'Data Engineer', company: 'X', location: 'Copenhagen, Denmark' }, null);
  assert.equal(a.title, '🇩🇰 Data Engineer');
  assert.equal(a.priority, 4);
});
