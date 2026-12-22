// Prime's fork: ads from towns that location_filter does not list by name are
// kept when the source says which country they are in (2026-12-22).
//  - Arbeitsagentur `country_label` names Germany on German places only.
//  - Per-entry `assume_country` names the country on a single-country board.
//  - German federal states in always_allow admit "<town>, <state>".
import { readFileSync } from 'node:fs';
import { pass, fail } from './helpers.mjs';
import { buildLocation, normalizeJob, parseArbeitsagenturConfig } from '../providers/arbeitsagentur.mjs';
import { applyAssumeCountry, buildLocationFilter } from '../scan.mjs';
import { loadYaml } from '../lib/yaml-document.mjs';

console.log('\nLocation filter — small towns in target countries');

function equal(actual, expected, label) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) pass(label);
  else fail(`${label}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
}

const bochum = [{ adresse: { ort: 'Bochum', land: 'Deutschland' } }];
const linz = [{ adresse: { ort: 'Linz', land: 'OESTERREICH' } }];
const mixed = [{ adresse: { ort: 'Wien', land: 'OESTERREICH' } }, { adresse: { ort: 'Mainz' } }];

equal(buildLocation(bochum), 'Bochum', 'no label: unchanged');
equal(buildLocation(bochum, 'Deutschland'), 'Bochum, Deutschland', 'label added to a German place');
equal(buildLocation(linz, 'Deutschland'), 'Linz, OESTERREICH', 'foreign place keeps only its own country');
equal(buildLocation(mixed, 'Deutschland'), 'Wien, OESTERREICH · Mainz, Deutschland', 'mixed postings label each place');
equal(parseArbeitsagenturConfig({ arbeitsagentur: { country_label: ' Deutschland ' } }).countryLabel, 'Deutschland', 'config reads country_label');
equal(parseArbeitsagenturConfig({ arbeitsagentur: {} }).countryLabel, '', 'country_label defaults to off');
equal(normalizeJob({ referenznummer: '1-A', stellenangebotsTitel: 'Data Engineer', stellenlokationen: bochum }, 'Deutschland').location,
  'Bochum, Deutschland', 'normalizeJob passes the label through');
// Array#map passes the index as the second argument; a number must not become a label.
equal(normalizeJob({ referenznummer: '1-A', stellenangebotsTitel: 'Data Engineer', stellenlokationen: bochum }, /** @type {any} */ (3)).location,
  'Bochum', 'a non-string second argument is ignored');

const jobs = [{ location: 'Brøndby' }, { location: 'København, Denmark' }, { location: '' }];
applyAssumeCountry(jobs, 'Denmark');
equal(jobs.map(j => j.location), ['Brøndby, Denmark', 'København, Denmark', 'Denmark'], 'assume_country names the country once');
const untouched = [{ location: 'Brøndby' }];
applyAssumeCountry(untouched, undefined);
equal(untouched[0].location, 'Brøndby', 'no assume_country: unchanged');

const portals = loadYaml(readFileSync(new URL('../portals.yml', import.meta.url), 'utf8'));
const filter = buildLocationFilter(portals.location_filter);
equal(filter('Bochum, Deutschland'), true, 'labelled small German town passes');
equal(filter('Magdeburg, Saxony-Anhalt'), true, 'German state name passes');
equal(filter('Brøndby, Denmark'), true, 'Danish town with assumed country passes');
equal(filter('Linz, OESTERREICH'), false, 'Austrian town still fails');
equal(filter('Leeds, England, United Kingdom, Hybrid'), false, 'UK still fails');
const aa = portals.job_boards.find(b => b.provider === 'arbeitsagentur');
equal(aa?.arbeitsagentur?.country_label, 'Deutschland', 'portals.yml sets country_label on Arbeitsagentur');
