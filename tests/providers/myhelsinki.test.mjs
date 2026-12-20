import { test } from 'node:test';
import assert from 'node:assert/strict';
import myhelsinki, { normalizeMyhelsinkiJob, myhelsinkiPageUrl } from '../../providers/myhelsinki.mjs';

test('myhelsinki normalizes a job and drops bad ones', () => {
  const j = normalizeMyhelsinkiJob({ title: ' Data Engineer, Energy ', employer: { name: 'UPM', city: 'Helsinki' }, externalUrl: 'https://www.jobly.fi/en/job/data-engineer-energy-2820671' });
  assert.deepEqual(j, { title: 'Data Engineer, Energy', url: 'https://www.jobly.fi/en/job/data-engineer-energy-2820671', company: 'UPM', location: 'Helsinki, Finland' });
  assert.equal(normalizeMyhelsinkiJob({ title: 'X', externalUrl: 'http://insecure.example/x' }), null);
  assert.equal(normalizeMyhelsinkiJob({ title: '', externalUrl: 'https://a.fi/x' }), null);
});

test('myhelsinki pages through the feed until a short page', async () => {
  assert.match(myhelsinkiPageUrl({}, 2), /limit=50&page=2&city=helsinki%2Cespoo%2Cvantaa$/);
  const pages = {
    1: { totalPages: 2, jobs: Array.from({ length: 50 }, (_, i) => ({ title: `T${i}`, employer: { name: 'E', city: 'Espoo' }, externalUrl: `https://thehub.fi/jobs/${i}` })) },
    2: { totalPages: 2, jobs: [{ title: 'Last', employer: { name: 'E' }, externalUrl: 'https://thehub.fi/jobs/last' }] },
  };
  const ctx = { fetchJson: async (url) => pages[new URL(url).searchParams.get('page')], sleep: async () => {} };
  const jobs = await myhelsinki.fetch({ provider: 'myhelsinki' }, ctx);
  assert.equal(jobs.length, 51);
  assert.equal(jobs[50].location, 'Finland');
});
