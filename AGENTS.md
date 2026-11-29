# Plugin `fuel-stations` (benzinky a nabíječky)

Balíček pro jádro [raccoonapps/3dmap](https://github.com/raccoonapps/3dmap): čerpací stanice a nabíječky elektromobilů
z OpenStreetMap a ceny paliv z mBenzin.cz pro všechna města mapy. Převzato z izomapy Rakovník
(`nastroje/pumpy.py`, `web/jizda_pumpy.js`, `functions/api/ceny.js`, `web/ceny_paliv.js`).

Komunikuj česky. Společná pravidla rep raccoonapps: [.agents/shared-rules.md](.agents/shared-rules.md).

- **Živé 3D:** u pumpy cenový totem v barvě značky (paliva, s cenou z mBenzinu červené číslice), u nabíječky
  1–3 stojany. Klik do terénu u stanice ukáže kartu v rohu (ceny, paliva, služby, konektory, otevírací doba, adresa,
  ceník nabíjení). Okno „Pumpy“ v liště: přepínač Pumpy/Nabíječky, volba paliva (95, Nafta, LPG), skupiny podle města, uvnitř od
  nejlevnější (cena vpravo, čtvrť a stáří ceny pod názvem), přepínač zobrazení na mapě.
- **Izomapa (2D):** ikony nad mapou (pumpa, blesk); od přiblížení 0,22 cena Naturalu 95 (jinak nafty), od 0,55
  název. Klik na ikonu ukáže kartu.
- **Ceny paliv:** runtime zdroj `sources/cz.mbenzin.fuel-prices` (osobní klíč `MBENZIN_KLIC` jen na serveru,
  obnova jednou za 6 h za všechny). Ceny starší než 7 dní se nezobrazí, po 2 dnech zešednou. Podmínka mBenzinu:
  u cen viditelně „Ceny: mbenzin.cz“ jako odkaz (karta, seznam, rohový odkaz, dokud jsou na mapě ceny). Bez klíče
  plugin funguje dál, jen bez cen.
- **Ceny nabíjení:** `charging-prices.json`, veřejné ceníky provozovatelů (E.ON Drive, futurego) podle výkonu
  konektorů. Ceníky se mění: jednou za čas je ověř u zdroje a uprav `verified`.

| soubor | co to je |
|---|---|
| `plugin.js` | prohlížeč, oba pohledy (nic neimportuje z jádra, three.js je v `api.three`) |
| `stations.js` | texty a výpočty bez DOM (karta, otevírací doba, ceník nabíjení, stáří cen) |
| `charging-prices.json` | ceníky nabíjení |
| `sources/osm.fuel-stations/` | build zdroj: stanice z OSM přes Overpass jen ve čtvercích mapy |
| `sources/cz.mbenzin.fuel-prices/` | runtime zdroj: ceny z mBenzinu spárované s pumpami (do 150 m, přednost má značka) |
| `tests/` | testy bez sítě |

## Pro agenta: instalace

Jádro musí umět zdroje uvnitř pluginu a tajemství runtime zdrojů (raccoonapps/3dmap, větev `feat/plugin-runtime-secrets`
nebo novější `main`). V jádře:

```
npm install github:raccoonapps/3dmap-plugin-fuel-stations#semver:^1.0
PYTHONUTF8=1 .venv/Scripts/python -m pipeline.packages install     # odkaz plugins/fuel-stations
PYTHONUTF8=1 .venv/Scripts/python -m pipeline.packages check
```

Vývoj bez vydávání: v jádře `packages.local.json` `{"paths": {"fuel-stations": "../3dmap-plugin-fuel-stations"}}` a znovu `install`.

Klíč mBenzinu nastavuje uživatel sám (agent ho nikdy nevidí ani nezapisuje): řádek `MBENZIN_KLIC=…` v `.dev.vars`
v kořeni jádra (je v `.gitignore`), na serveru proměnná prostředí. Osobní klíč dává mBenzin na žádost (reklama@mbenzin.cz).

## Pro agenta: použití

- `PYTHONUTF8=1 .venv/Scripts/python -m pipeline.packages publish` (dělá i `pipeline.build_html`) pořídí snímek stanic
  (`build/sources/osm.fuel-stations.json`) a zveřejní plugin do `site/plugins/fuel-stations/`. Nové pumpy z OSM:
  `publish --refresh-sources`.
- Ceny: `npm run preview` v jádře, `/api/sources/cz.mbenzin.fuel-prices`. Po startu náhled vypíše, jestli je klíč nastavený.
  Limit klíče je 20 dotazů za hodinu, jedna obnova stojí 4; jádro po chybě čeká (po 429 podle Retry-After).
- Nastavení (`defaults`): `showBikes` (výchozí `false`) zobrazí i boxy pro elektrokola, `prices` (výchozí `true`) ceny paliv.
- Chybějící pumpa, špatný název nebo otevírací doba se opravuje v OpenStreetMap, ne tady.
- Testy: `npm test` (Node a Python, bez sítě).
- Vydání: skill `release-package` (větev `release/<verze>`, tag `vX.Y.Z`, v jádře `npm install`). Zdroje uvnitř se verzují
  s pluginem; při změně zdroje zvyš i jeho `version`.
