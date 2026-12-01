import test from 'node:test';
import assert from 'node:assert/strict';
import plugin from '../plugin.js';

const stations = [
  { id: 'node/1', kind: 'fuel', brand: 'Shell', name: 'Shell Rakovník', area: 'Rakovník', street: 'Žatecká', lon: 13.73, lat: 50.1 },
  { id: 'node/2', kind: 'ev', name: '', operator: 'ČEZ', lon: 13.74, lat: 50.11 },
  { id: 'node/3', kind: 'bike', name: 'Kola', lon: 13.75, lat: 50.12 },
];

function fakeApi({ withMap = true } = {}) {
  const places = [], noop = () => {};
  const element = { innerHTML: '', querySelector: () => null, hidden: true };
  const api = {
    view: '2d', settings: { prices: false },
    toLocal: (lon, lat) => [lon * 1000, lat * 1000], asset: (path) => `http://test/${path}`, invalidate: noop, on: noop,
    sources: { data: async () => ({ stations }), subscribe: noop },
    ui: { corner: (render) => { render(element); return element; }, menu: noop, toast: noop, panel: noop },
    iso: { layer: noop },
  };
  if (withMap) api.map = { places: (group) => { places.push(group); return { set() {}, remove() {} }; } };
  return { api, places };
}

test('benzinky a nabíječky jsou v přehledu mapy jako dvě kategorie (elektrokola jen se showBikes)', async () => {
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"operators":[]}');
  try {
    const { api, places } = fakeApi();
    await plugin.setup(api);
    assert.deepEqual(places.map((group) => [group.id, group.label, group.items.length, group.shown !== false]),
      [['fuel', 'Benzinky', 1, true], ['charging', 'Nabíječky', 1, false]]);
    assert.deepEqual(places[0].items[0], { name: 'Shell · Žatecká', x: 13730, north: 50100 }, 'značka a ulice, ať jdou pumpy rozlišit');
    assert.ok(places[1].items[0].name, 'nabíječka bez názvu dostane popisek');
  } finally { globalThis.fetch = fetch; }
});

test('bez háčku map.places (starší jádro, izomapa) plugin běží dál', async () => {
  const fetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"operators":[]}');
  try {
    const { api } = fakeApi({ withMap: false });
    await plugin.setup(api);
  } finally { globalThis.fetch = fetch; }
});
