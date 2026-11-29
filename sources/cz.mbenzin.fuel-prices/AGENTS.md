# Zdroj `cz.mbenzin.fuel-prices`

Runtime zdroj pro plugin `fuel-stations`: ceny paliv (Natural 95, 98, nafta, LPG) z mBenzin.cz spárované s pumpami
ze snímku `osm.fuel-stations` (do 150 m, přednost má shodná značka). Převzato z izomapy Rakovník
(`functions/api/ceny.js`, `web/ceny_paliv.js`).

Výstup: `{ source: { name, url, text }, stations: { "node/123": { prices: { "95": 39.9, … }, updated, date, url, name } } }`,
bez klíče `{ error: "missing-key", stations: {} }`.

## Pro agenta: instalace

Je uvnitř repa pluginu `fuel-stations` a instaluje se s ním. Klíč nastavuje uživatel sám, agent ho nikdy nevidí ani nezapisuje:

- lokálně řádek `MBENZIN_KLIC=…` v `.dev.vars` v kořeni jádra (je v `.gitignore`), pak znovu `npm run preview`;
- na serveru proměnná prostředí `MBENZIN_KLIC`.

Osobní klíč dává mBenzin na žádost (reklama@mbenzin.cz).

## Pro agenta: použití

- Server jádra ho stahuje jednou za 6 h za všechny návštěvníky (`/api/sources/cz.mbenzin.fuel-prices`, `server/runtime-sources.mjs`).
  Limit klíče je 20 stránek za hodinu, jedna obnova stojí 4. Po HTTP 429 jádro čeká podle Retry-After (nejvýš 24 h),
  po jiné chybě 15 min, a mezitím vrací poslední dobrá data.
- Podmínka mBenzinu: u cen musí být viditelně „Ceny: mbenzin.cz“ jako odkaz. Plugin to dělá v kartě, seznamu a na
  izomapě; při úpravách pluginu to nesmí zmizet.
- Ven jdou jen ceny pump na mapě, ne celá republika. Neměň to.
- Testy bez sítě: `tests/test-mbenzin.mjs` v repu pluginu.
