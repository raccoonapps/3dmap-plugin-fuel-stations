// Párování cen z mBenzin.cz s pumpami z OpenStreetMap (bez sítě, testuje tests/test-mbenzin.mjs).
// Převzato z izomapy Rakovník (web/ceny_paliv.js): stanice mBenzinu se k pumpě přiřadí do 150 m, při víc kandidátech
// vyhraje shodná značka; každá pumpa i každá stanice mBenzinu jen jednou.
export const MAX_M = 150;
export const MARGIN_DEG = 0.02;              // okraj kolem pump (~2 km), dál se data mBenzinu nešíří

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const brand = (s) => { const n = norm(s); return n.includes('benzina') ? 'orlen' : n.includes('robinoil') ? 'eurooil' : n; };
export const metres = (lat1, lon1, lat2, lon2) => Math.hypot(lat1 - lat2, (lon1 - lon2) * Math.cos(lat1 * Math.PI / 180)) * 111320;

/** Obdélník [jih, sever, západ, východ] kolem pump s okrajem, nebo null bez pump. */
export function bbox(stations) {
  const fuel = stations.filter((s) => s.kind === 'fuel');
  if (!fuel.length) return null;
  const lat = fuel.map((s) => s.lat), lon = fuel.map((s) => s.lon);
  return [Math.min(...lat) - MARGIN_DEG, Math.max(...lat) + MARGIN_DEG, Math.min(...lon) - MARGIN_DEG, Math.max(...lon) + MARGIN_DEG];
}

/** „Dnes“, „Včera 14:30“, „5. 11. 2026“, „před 3 dny“ → datum RRRR-MM-DD (místní), jinak null. */
export function updatedDate(text, now = new Date()) {
  const s = String(text || '').trim().toLowerCase(), d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  if (s.startsWith('dnes')) return iso(d);
  if (s.startsWith('včera') || s.startsWith('vcera')) { d.setDate(d.getDate() - 1); return iso(d); }
  let m = s.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if (m) return iso(new Date(+m[3], +m[2] - 1, +m[1], 12));
  m = s.match(/(\d+)\s*d/);
  if (m) { d.setDate(d.getDate() - +m[1]); return iso(d); }
  return null;
}

/** Stanice mBenzinu z odpovědí jednotlivých paliv: Map id → { lat, lng, name, chain, url, prices, updated }. */
export function collect(responses, box) {
  const found = new Map();
  for (const [fuel, body] of responses) {
    for (const m of body?.markers || []) {
      if (typeof m.lat !== 'number' || typeof m.lng !== 'number' || typeof m.price !== 'number' || !Number.isFinite(m.price)) continue;
      if (m.lat < box[0] || m.lat > box[1] || m.lng < box[2] || m.lng > box[3] || m.price < 5 || m.price > 100) continue;
      const id = String(m.id).slice(0, 12);
      const station = found.get(id) || { id, lat: m.lat, lng: m.lng, name: String(m.name || '').slice(0, 80), chain: String(m.chain || '').slice(0, 60),
        url: /^\/[\w\-/.%]*$/.test(m.url || '') ? `https://www.mbenzin.cz${m.url}` : 'https://www.mbenzin.cz', prices: {}, updated: {} };
      station.prices[fuel] = Math.round(m.price * 100) / 100;
      station.updated[fuel] = String(m.fresh || '').slice(0, 20);
      found.set(id, station);
    }
  }
  return found;
}

/** Ceny pro pumpy z OSM: { 'node/1': { prices, updated, date, url, name } }. */
export function match(stations, mbenzin, now = new Date()) {
  const pairs = [];
  for (const p of stations.filter((s) => s.kind === 'fuel')) {
    for (const m of mbenzin.values()) {
      const distance = metres(p.lat, p.lon, m.lat, m.lng);
      if (distance > MAX_M) continue;
      const a = brand(p.brand || p.name), b = brand(m.chain || m.name);
      pairs.push({ p, m, score: distance - (a && b && (a.includes(b) || b.includes(a)) ? 100 : 0) });
    }
  }
  pairs.sort((x, y) => x.score - y.score);
  const result = {}, used = new Set();
  for (const { p, m } of pairs) {
    if (result[p.id] || used.has(m.id) || !Object.keys(m.prices).length) continue;
    used.add(m.id);
    const updated = m.updated['95'] || m.updated.diesel || Object.values(m.updated)[0] || '';
    result[p.id] = { prices: m.prices, updated, date: updatedDate(updated, now), url: m.url, name: m.name };
  }
  return result;
}
