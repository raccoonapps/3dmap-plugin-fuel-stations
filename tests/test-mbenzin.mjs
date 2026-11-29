import test from 'node:test';
import assert from 'node:assert/strict';
import fetchData from '../sources/cz.mbenzin.fuel-prices/fetch.mjs';
import { bbox, collect, match, updatedDate } from '../sources/cz.mbenzin.fuel-prices/match.mjs';

const NOW = new Date(2026, 10, 29, 15);
const pumps = [
  { id: 'node/1', kind: 'fuel', lat: 50.1, lon: 13.7, brand: 'Benzina' },
  { id: 'node/2', kind: 'fuel', lat: 50.1005, lon: 13.7005, brand: 'Shell' },
  { id: 'node/3', kind: 'ev', lat: 50.1, lon: 13.7 },
];
const marker = (id, lat, lng, price, chain, extra = {}) => ({ id, lat, lng, price, chain, name: `${chain} ${id}`, url: `/stanice/${id}`, fresh: 'Dnes', ...extra });

test('datum aktualizace z textu mBenzinu', () => {
  assert.equal(updatedDate('Dnes 14:30', NOW), '2026-11-29');
  assert.equal(updatedDate('Včera', NOW), '2026-11-28');
  assert.equal(updatedDate('5. 11. 2026', NOW), '2026-11-05');
  assert.equal(updatedDate('před 3 dny', NOW), '2026-11-26');
  assert.equal(updatedDate('', NOW), null);
});

test('obdélník jen kolem pump', () => {
  assert.deepEqual(bbox(pumps).map((v) => v.toFixed(2)), ['50.08', '50.12', '13.68', '13.72']);
  assert.equal(bbox([pumps[2]]), null);
});

test('párování: značka má přednost před vzdáleností, data mimo mapu se zahodí', () => {
  const found = collect([
    ['95', { markers: [marker('a', 50.1004, 13.7004, 39.9, 'ORLEN'), marker('b', 50.1001, 13.7001, 41.5, 'Shell'), marker('far', 49.5, 14.5, 30, 'X')] }],
    ['diesel', { markers: [marker('a', 50.1004, 13.7004, 38.4, 'ORLEN'), marker('bad', 50.1, 13.7, 999, 'Y')] }],
  ], bbox(pumps));
  assert.deepEqual([...found.keys()], ['a', 'b']);
  const result = match(pumps, found, NOW);
  assert.deepEqual(Object.keys(result).sort(), ['node/1', 'node/2']);
  assert.deepEqual(result['node/1'].prices, { 95: 39.9, diesel: 38.4 });          // Benzina = Orlen, i když Shell stojí blíž
  assert.equal(result['node/2'].prices['95'], 41.5);
  assert.equal(result['node/1'].date, '2026-11-29');
  assert.equal(result['node/1'].url, 'https://www.mbenzin.cz/stanice/a');
});

test('zdroj bez klíče nic nestahuje', async () => {
  const data = await fetchData({ fetch: () => assert.fail('stahuje bez klíče'), now: NOW, secrets: {}, depends: { 'osm.fuel-stations': { stations: pumps } } });
  assert.equal(data.error, 'missing-key');
});

test('zdroj s klíčem: hlavička s klíčem, 4 paliva, 429 s pauzou', async () => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push([String(url), options.headers['X-Mbenzin-Klic']]);
    return { ok: true, status: 200, json: async () => ({ markers: [marker('a', 50.1, 13.7, 40, 'Benzina')] }) };
  };
  const data = await fetchData({ fetch, now: NOW, secrets: { MBENZIN_KLIC: 'k' }, depends: { 'osm.fuel-stations': { stations: pumps } } });
  assert.equal(calls.length, 4);
  assert.ok(calls.every(([, key]) => key === 'k'));
  assert.deepEqual(data.stations['node/1'].prices, { 95: 40, 98: 40, diesel: 40, lpg: 40 });
  const limited = async () => ({ ok: false, status: 429, headers: { get: () => '7200' } });
  await assert.rejects(fetchData({ fetch: limited, now: NOW, secrets: { MBENZIN_KLIC: 'k' }, depends: { 'osm.fuel-stations': { stations: pumps } } }),
    (error) => error.retryAfterS === 7200);
});
