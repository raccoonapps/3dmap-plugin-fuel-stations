# Zdroj `osm.fuel-stations`

Build zdroj pluginu `fuel-stations`: čerpací stanice (`amenity=fuel`) a nabíječky (`amenity=charging_station`)
z OpenStreetMap přes Overpass, jen ve čtvercích pokrytí mapy (oblasti balíčků měst). Postup je převzatý z izomapy
Rakovník (`nastroje/pumpy.py`).

Výstup `{"stations": [...]}`, stanice: `id` (`node/123`), `lat`, `lon`, `kind` (`fuel`, `ev`, `bike`), volitelně `brand`,
`operator`, `name`, `area` (město oblasti z balíčku), `locality` (nejbližší čtvrť nebo obec z OSM do 3 km), `hours` (OSM `opening_hours`), `website`, `street`, `housenumber`, `evcs`, `customers`;
pumpa `fuels` (`95`, `98`, `100`, `diesel`, `lpg`, `cng`, `lng`, `adblue`, `propane`), `shop`, `carWash`, `air`;
nabíječka `connectors` (`[druh, počet, výkon]`), `capacity`, `fee` (0 zdarma, 1 placené), `auth`.

## Pro agenta: instalace

Je uvnitř repa pluginu `fuel-stations` a instaluje se s ním (jádro ho najde v `plugins/fuel-stations/sources/`).

## Pro agenta: použití

- Snímek se pořídí při `python -m pipeline.packages publish` (dělá i `pipeline.build_html`) do
  `build/sources/osm.fuel-stations.json` a do webu jako `site/sources/osm.fuel-stations.json` s otiskem.
- Nový snímek (nové pumpy v OSM, nové město v mapě): `PYTHONUTF8=1 .venv/Scripts/python -m pipeline.packages publish --refresh-sources`
  (stáhne znovu všechny build zdroje, pár desítek sekund).
- Chybějící nebo špatná pumpa se opravuje v OpenStreetMap, ne tady.
- Test bez sítě: `tests/test_fuel_stations_source.py` v repu pluginu.
