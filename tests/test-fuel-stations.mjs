import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { brandColor, freshPrices, hours, kilowatts, nearest, priceWhen, rows, tariff, title } from '../stations.js';

const operators = JSON.parse(readFileSync(new URL('../charging-prices.json', import.meta.url), 'utf8')).operators;
const NOW = new Date(2026, 10, 29, 15);

test('ceny paliv: pořadí, stáří, karta', () => {
  const station = { kind: 'fuel', fuels: ['95', 'diesel', 'adblue'], price: { prices: { diesel: 38.4, 95: 39.9 }, date: '2026-11-28' } };
  assert.deepEqual(freshPrices(station, NOW), [['95', 39.9], ['diesel', 38.4]]);
  assert.equal(priceWhen(station.price, NOW), 'včera');
  assert.deepEqual(rows(station, [], NOW), [['Natural 95', '39,90 Kč', true], ['Nafta', '38,40 Kč', true], ['Další paliva', 'AdBlue']]);
  assert.deepEqual(freshPrices({ ...station, price: { ...station.price, date: '2026-11-20' } }, NOW), []);   // starší než týden
  assert.deepEqual(freshPrices({ kind: 'fuel' }, NOW), []);
});

test('otevírací doba z OSM česky', () => {
  assert.equal(hours('24/7'), 'nonstop');
  assert.equal(hours('Mo-Fr 06:00-22:00; Sa,Su,PH 08:00-20:00'), 'po-pá 06:00-22:00, so,ne,svátky 08:00-20:00');
});

test('název a barva stanice', () => {
  assert.equal(title({ kind: 'fuel' }), 'Čerpací stanice');
  assert.equal(title({ kind: 'ev', operator: 'E.ON' }), 'E.ON');
  assert.equal(brandColor({ kind: 'fuel', brand: 'Benzina' }), '#c8102e');
  assert.equal(brandColor({ kind: 'fuel', name: 'Molitan' }), '#1f6f8b');      // „mol“ jen jako slovo
  assert.equal(brandColor({ kind: 'ev', brand: 'Shell' }), '#2c9a4b');
});

test('výkon konektoru v kW', () => {
  assert.equal(kilowatts('150 kW'), 150);
  assert.equal(kilowatts('32 A'), 22);
  assert.equal(kilowatts(''), null);
});

test('ceník nabíjení jen pro pásma konektorů', () => {
  const station = { kind: 'ev', operator: 'E.ON Drive', connectors: [['type2_combo', 2, '150 kW']] };
  const t = tariff(station, operators);
  assert.equal(t.name, 'E.ON Drive');
  assert.deepEqual(t.bands.map((b) => [b.min_kw, b.max_kw]), [[100, 200]]);
  assert.equal(tariff({ ...station, connectors: [] }, operators).bands.length, 3);
  assert.deepEqual(tariff({ kind: 'ev', connectors: [['type2', 1, '400 kW']], operator: 'futurego' }, operators).bands.map((b) => [b.min_kw, b.max_kw]), [[149, null]]);
  assert.equal(tariff({ kind: 'ev', operator: 'Neznámý' }, operators), null);
  assert.equal(tariff({ kind: 'fuel', operator: 'E.ON' }, operators), null);
});

test('řádky karty', () => {
  assert.deepEqual(rows({ kind: 'fuel', fuels: ['95', 'diesel'], shop: 1, hours: '24/7', street: 'Pražská', housenumber: '12' }), [
    ['Paliva', 'Natural 95, Nafta'], ['Služby', 'obchod'], ['Otevřeno', 'nonstop'], ['Adresa', 'Pražská 12']]);
  const ev = rows({ kind: 'ev', operator: 'E.ON', connectors: [['type2_combo', 2, '50 kW']], fee: 1 }, operators);
  assert.deepEqual(ev[0], ['Konektory', '2× CCS 50 kW']);
  assert.deepEqual(ev.find((r) => r[2]), ['do 100 kW', '10,50 Kč/kWh (noc 8,50), s registrací 9,50', true]);
});

test('nejbližší stanice ke kliknutí', () => {
  const list = [{ id: 'a', x: 0, north: 0 }, { id: 'b', x: 30, north: 0 }];
  assert.equal(nearest(list, 22, 0)?.id, 'b');
  assert.equal(nearest(list, 100, 100), null);
});
