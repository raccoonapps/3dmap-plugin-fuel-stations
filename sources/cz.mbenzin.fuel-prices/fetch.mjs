// Runtime zdroj: ceny paliv z mBenzin.cz pro pumpy z OSM (build zdroj osm.fuel-stations). Server ho stahuje za všechny
// návštěvníky jednou za 6 h (server/runtime-sources.mjs v jádře), 4 paliva = 16 dotazů denně (limit klíče 20 za hodinu).
// Osobní klíč (na žádost z reklama@mbenzin.cz) je jen na serveru: tajemství MBENZIN_KLIC (.dev.vars nebo proměnná
// prostředí), do prohlížeče se nedostane. mBenzin vrací pro palivo celou republiku; zdroj si nechá jen stanice
// spárované s pumpami na mapě, takže data celé republiky dál nešíří. Podmínka mBenzinu: u cen viditelně
// „Ceny: mbenzin.cz“ jako odkaz (dělá plugin). Převzato z izomapy Rakovník (functions/api/ceny.js).
import { bbox, collect, match } from './match.mjs';

const ENDPOINT = 'https://www.mbenzin.cz/Mapa-cen/data';
export const FUELS = { n95: '95', benzinplus: '98', diesel: 'diesel', lpg: 'lpg' };
const USER_AGENT = '3dmap-fuel-prices/1.0 (+https://github.com/raccoonapps/3dmap-plugin-fuel-stations)';
export const SOURCE = { name: 'mbenzin.cz', url: 'https://www.mbenzin.cz', text: 'Ceny: mbenzin.cz' };

export default async function fetchData({ fetch, now, secrets = {}, depends = {} }) {
  const key = secrets.MBENZIN_KLIC;
  if (!key) return { source: SOURCE, error: 'missing-key', stations: {} };       // bez klíče žádné ceny, plugin je nezobrazí
  const stations = depends['osm.fuel-stations']?.stations || [];
  const box = bbox(stations);
  if (!box) return { source: SOURCE, stations: {} };
  const responses = [];
  for (const [code, fuel] of Object.entries(FUELS)) {
    const url = new URL(ENDPOINT);
    url.searchParams.set('fuel', code); url.searchParams.set('ccs', '0');
    const response = await fetch(url, { headers: { 'X-Mbenzin-Klic': key, 'user-agent': USER_AGENT, accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (response.status === 429) {
      const error = new Error('mBenzin: příliš mnoho dotazů (429)');
      error.retryAfterS = Math.min(86400, Math.max(600, parseInt(response.headers.get('retry-after') || '', 10) || 3 * 3600));
      throw error;
    }
    if (!response.ok) throw new Error(`mBenzin HTTP ${response.status}`);
    let body;
    try { body = await response.json(); } catch { throw new Error('mBenzin: odpověď není JSON (klíč nepřijat?)'); }
    responses.push([fuel, body]);
  }
  return { source: SOURCE, stations: match(stations, collect(responses, box), now) };
}
