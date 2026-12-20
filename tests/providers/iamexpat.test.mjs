import { test } from 'node:test';
import assert from 'node:assert/strict';
import iamexpat, { parseIamexpatCards, iamexpatCategories } from '../../providers/iamexpat.mjs';

const card = (id, title, city, date) => `<a href="/career/jobs-netherlands/it-technology-positions/${title.toLowerCase().replace(/\W+/g, '-')}/${id}" class="JobBoardItemCard_cardWrapper__zmd_i" target="_blank" rel="noopener"><div><img alt="Undutchables" src="/x.png"/><span class="title-7 line-clamp-3 break-words"> ${title}</span><div class="body-small uppercase">IT &amp; technology</div><div class="body-medium JobBoardItemCard_jobInfoElement__d0Us0"><svg><path d="M1"></path></svg>${city}</div><div class="body-medium JobBoardItemCard_jobInfoElement__d0Us0"><svg></svg>Permanent</div><div class="body-medium JobBoardItemCard_jobInfoElement__d0Us0"><svg></svg>Posted date ${date}</div></div></a>`;

test('iamexpat parses cards: title, url, company, city, date, id', () => {
  const html = `<main>${card('fHLV2gfna6e2L1wpzpwqAc', 'Data Engineer &amp; Analyst', 'The Hague', 'December 18, 2026')}${card('bVKn1G1xijdgmwW6Q1kTwm', 'Support Analyst', 'Utrecht', 'December 16, 2026')}</main>`;
  const jobs = parseIamexpatCards(html);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].title, 'Data Engineer & Analyst');
  assert.equal(jobs[0].url, 'https://www.iamexpat.nl/career/jobs-netherlands/it-technology-positions/data-engineer-amp-analyst/fHLV2gfna6e2L1wpzpwqAc');
  assert.equal(jobs[0].company, 'Undutchables');
  assert.equal(jobs[0].location, 'The Hague, Netherlands');
  assert.equal(jobs[0].postedAt, Date.parse('2026-12-18T12:00:00Z'));
  assert.equal(jobs[0].externalId, 'fHLV2gfna6e2L1wpzpwqAc');
});

test('iamexpat categories default to IT and reject odd slugs', () => {
  assert.deepEqual(iamexpatCategories({}), ['it-technology']);
  assert.deepEqual(iamexpatCategories({ iamexpat: { categories: ['engineering', '../x'] } }), ['engineering']);
  assert.equal(iamexpat.detect({ provider: 'iamexpat' }).url, 'https://www.iamexpat.nl/career/jobs-netherlands/');
  assert.equal(iamexpat.detect({ careers_url: 'https://www.iamexpat.nl/career' }), null);
});
