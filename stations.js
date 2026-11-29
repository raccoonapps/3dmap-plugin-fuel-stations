// Texty a výpočty pro čerpací stanice a nabíječky (bez DOM a three.js, testuje tests/test-fuel-stations.mjs).
// Data: build zdroj osm.fuel-stations (OpenStreetMap), ceníky nabíjení z charging-prices.json.
export const FUEL = { 95: 'Natural 95', 98: 'Natural 98', 100: 'Natural 100', diesel: 'Nafta', lpg: 'LPG', cng: 'CNG', lng: 'LNG', adblue: 'AdBlue', propane: 'Propan-butan' };
export const FUEL_SHORT = { 95: '95', 98: '98', 100: '100', diesel: 'NAFTA', lpg: 'LPG', cng: 'CNG', lng: 'LNG', adblue: 'AdBlue', propane: 'PB' };
export const CONNECTOR = { type2: 'Type 2', type2_cable: 'Type 2 (kabel)', type2_combo: 'CCS', chademo: 'CHAdeMO', type1: 'Type 1', type1_combo: 'CCS1', tesla_supercharger: 'Tesla', tesla_standard: 'Tesla', gb_dc: 'GB/T' };
const BRAND_COLOR = [[/orlen|benzina/i, '#c8102e'], [/euro ?oil|robin/i, '#0a7a3c'], [/prim/i, '#1d5fae'], [/shell/i, '#e8b400'], [/omv/i, '#0b3d7a'],
  [/\bmol\b/i, '#d6001c'], [/tank ?ono/i, '#f28c00'], [/globus|makro|tesco/i, '#2a6e2a']];
export const EV_COLOR = '#2c9a4b', FUEL_COLOR = '#1f6f8b';
const DAYS = [['Mo', 'po'], ['Tu', 'út'], ['We', 'st'], ['Th', 'čt'], ['Fr', 'pá'], ['Sa', 'so'], ['Su', 'ne'], ['PH', 'svátky'], ['off', 'zavřeno']];

const LEGAL = /,?\s*(spol\.\s*s\s*r\.\s*o\.?|s\.\s*r\.\s*o\.?|a\.\s*s\.)/gi;
const tidy = (text, area = '') => {
  let out = String(text || '').split(',')[0].replace(LEGAL, '');
  if (area) out = out.replace(area, '');
  return out.replace(/\s{2,}/g, ' ').replace(/[\s,–-]+$/, '').trim();
};

/** Název do seznamu a karty: značka, jinak název bez města a „s.r.o.“, jinak provozovatel nebo název z mBenzinu. */
export function title(s) {
  const fallback = s.kind === 'fuel' ? 'Čerpací stanice' : s.kind === 'bike' ? 'Nabíjení elektrokol' : 'Nabíječka';
  return tidy(s.brand, s.area) || tidy(s.name, s.area) || tidy(s.operator, s.area) || tidy(s.price?.name, s.area) || fallback;
}

/** Čtvrť nebo obec bez opakovaného názvu města („Ústí nad Labem-u západního nádraží“ → „u západního nádraží“). */
export function place(s) {
  const area = s.area || '';
  const local = String(s.locality || '').replace(new RegExp(`^${area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-–]\\s*`), '');
  return [local !== area ? local : '', s.street].filter(Boolean).join(', ');
}

/** Největší výkon nabíječky v kW, nebo null. */
export function maxPower(s) {
  const values = (s.connectors || []).map((c) => kilowatts(c[2])).filter((v) => v !== null);
  return values.length ? Math.max(...values) : null;
}

/** Nejnižší cena nabíjení (Kč/kWh bez registrace) podle ceníku provozovatele; 0 = zdarma; null = neznámá. */
export function chargeFrom(s, operators) {
  if (s.fee === 0) return 0;
  const t = tariff(s, operators);
  return t ? Math.min(...t.bands.map((b) => b.price)) : null;
}

/** Cena paliva `fuel` z posledního týdne, nebo null. */
export function priceOf(s, fuel, now = new Date()) {
  return (freshPrices(s, now).find(([k]) => k === fuel) || [])[1] ?? null;
}

/** Skupiny podle města oblasti, uvnitř od nejlevnějšího paliva `fuel` (bez ceny na konec, podle názvu). */
export function groups(stations, value) {
  const byArea = new Map();
  for (const s of stations) {
    const key = s.area || '';
    if (!byArea.has(key)) byArea.set(key, []);
    byArea.get(key).push(s);
  }
  const order = (a, b) => {
    const pa = value(a), pb = value(b);
    if (pa !== null && pb !== null && pa !== pb) return pa - pb;
    if ((pa === null) !== (pb === null)) return pa === null ? 1 : -1;
    return title(a).localeCompare(title(b), 'cs') || place(a).localeCompare(place(b), 'cs');
  };
  return [...byArea].sort(([a], [b]) => a.localeCompare(b, 'cs')).map(([area, items]) => [area, items.sort(order)]);
}
export const brandColor = (s) => (s.kind !== 'fuel' ? EV_COLOR : (BRAND_COLOR.find(([re]) => re.test(`${s.brand || ''} ${s.name || ''}`)) || [0, FUEL_COLOR])[1]);
export const decimal = (v) => v.toFixed(2).replace('.', ',');

/** OSM opening_hours česky („Mo-Fr 06:00-22:00; Sa,Su 08:00-20:00“ → „po-pá 06:00-22:00, so,ne 08:00-20:00“). */
export function hours(text) {
  if (!text) return '';
  if (text.trim() === '24/7') return 'nonstop';
  let out = text;
  for (const [en, cs] of DAYS) out = out.replace(new RegExp(`\\b${en}\\b`, 'g'), cs);
  return out.replace(/\s*;\s*/g, ', ');
}

/** Výkon v kW z textu „50 kW“ / „32 A“ (proud: třífázově 230 V); bez údaje null. */
export function kilowatts(text) {
  const match = /([\d.,]+)\s*(kW|A)/i.exec(text || '');
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  return match[2].toLowerCase() === 'kw' ? value : Math.round(value * 0.69);
}

/** Ceník provozovatele pro nabíječku: jen pásma, do kterých spadají její konektory (bez údaje o výkonu všechna). */
export function tariff(station, operators) {
  if (station.kind !== 'ev') return null;
  const text = ['operator', 'brand', 'name'].map((k) => station[k] || '').join(' ');
  const match = (operators || []).find((o) => o.match && new RegExp(o.match, 'i').test(text));
  if (!match?.bands?.length) return null;
  const limit = (band) => band.max_kw ?? Infinity;
  const floor = (band) => Math.max(0, ...match.bands.filter((b) => limit(b) < limit(band)).map(limit));
  const powers = (station.connectors || []).map((c) => kilowatts(c[2])).filter((v) => v !== null);
  const picked = powers.length ? match.bands.filter((b) => powers.some((v) => v > floor(b) && v <= limit(b))) : match.bands;
  return { ...match, bands: (picked.length ? picked : match.bands).map((b) => ({ ...b, min_kw: floor(b) })) };
}

export const PRICE_MAX_DAYS = 7, PRICE_STALE_DAYS = 2;      // starší ceny se neukazují, po 2 dnech zešednou
const PRICE_ORDER = ['95', '98', 'diesel', 'lpg'];

/** Stáří ceny ve dnech podle data aktualizace (RRRR-MM-DD), bez data Infinity. */
export function priceAge(price, now = new Date()) {
  if (!price?.date) return Infinity;
  const [y, m, d] = price.date.split('-').map(Number);
  return (new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(y, m - 1, d)) / 86400000;
}

/** Aktuální ceny stanice jako [[palivo, cena], …] v pevném pořadí, nebo [] (žádné nebo starší než týden). */
export function freshPrices(station, now = new Date()) {
  const price = station.price;
  if (!price?.prices || priceAge(price, now) > PRICE_MAX_DAYS) return [];
  return PRICE_ORDER.filter((k) => Number.isFinite(price.prices[k])).map((k) => [k, price.prices[k]]);
}

/** Kdy byla cena aktualizovaná, česky („dnes“, „včera“, „před 3 dny“). */
export function priceWhen(price, now = new Date()) {
  const days = Math.round(priceAge(price, now));
  return days <= 0 ? 'dnes' : days === 1 ? 'včera' : `před ${days} dny`;
}

/** Řádky karty: [popisek, hodnota, tučně]. */
export function rows(station, operators = [], now = new Date()) {
  const out = [];
  if (station.kind === 'fuel') {
    const prices = freshPrices(station, now);
    for (const [k, v] of prices) out.push([FUEL[k] || k, `${decimal(v)} Kč`, true]);
    const rest = (station.fuels || []).filter((k) => !prices.some(([p]) => p === k));
    if (!prices.length || rest.length) out.push([prices.length ? 'Další paliva' : 'Paliva', rest.map((k) => FUEL[k] || k).join(', ') || 'neuvedeno']);
    const extra = [station.shop && 'obchod', station.carWash && 'myčka', station.air && 'vzduch'].filter(Boolean);
    if (extra.length) out.push(['Služby', extra.join(', ')]);
  } else {
    out.push(['Konektory', (station.connectors || []).map(([s, n, p]) => `${n > 1 ? `${n}× ` : ''}${CONNECTOR[s] || s}${p ? ` ${p}` : ''}`).join(', ') || 'neuvedeno']);
    if (station.capacity) out.push(['Stání', String(station.capacity)]);
    if (station.fee !== undefined) out.push(['Nabíjení', station.fee ? 'placené' : 'zdarma']);
    const t = tariff(station, operators);
    for (const b of t?.bands || []) {
      const band = b.max_kw != null ? (b.min_kw ? `${b.min_kw + 1}–${b.max_kw} kW` : `do ${b.max_kw} kW`) : `nad ${b.min_kw} kW`;
      out.push([band, `${decimal(b.price)} Kč/kWh${b.night != null ? ` (noc ${decimal(b.night)})` : ''}${b.reg != null ? `, s registrací ${decimal(b.reg)}` : ''}`, true]);
    }
  }
  if (station.operator && station.operator !== title(station)) out.push(['Provozovatel', station.operator]);
  if (station.hours) out.push(['Otevřeno', hours(station.hours)]);
  if (station.street) out.push(['Adresa', `${station.street}${station.housenumber ? ` ${station.housenumber}` : ''}`]);
  if (station.customers) out.push(['Přístup', 'jen pro zákazníky']);
  return out;
}

/** Nejbližší stanice k bodu [x, sever] v metrech mapy do `max` m, nebo null. */
export function nearest(stations, x, north, max = 25) {
  let best = null, distance = max;
  for (const s of stations) {
    const d = Math.hypot(s.x - x, s.north - north);
    if (d < distance) { distance = d; best = s; }
  }
  return best;
}
