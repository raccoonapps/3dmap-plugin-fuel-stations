"""Build zdroj: čerpací stanice a nabíječky z OpenStreetMap pro plugin `fuel-stations`.

Stáhne z Overpass `amenity=fuel` a `amenity=charging_station` v oblastech balíčků měst (live_3d.regions, jen
čtverce pokrytí mapy) a vrátí seznam stanic. Druhy: `fuel` (paliva), `ev` (nabíječka aut), `bike` (box pro elektrokola).
Soukromé (access=private/no) a zrušené se vynechají. Snímek se pořídí jednou (`build/sources/osm.fuel-stations.json`),
nový až `python -m pipeline.packages publish --refresh-sources`. Bez sítě stavba skončí chybou, nic se nevymýšlí.
Postup převzatý z izomapy Rakovník (nastroje/pumpy.py).
"""
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request

ENDPOINT = 'https://overpass-api.de/api/interpreter'
FUELS = [('octane_95', '95'), ('octane_98', '98'), ('octane_100', '100'), ('diesel', 'diesel'), ('lpg', 'lpg'), ('cng', 'cng'),
         ('lng', 'lng'), ('adblue', 'adblue'), ('propane', 'propane')]
CAR_SOCKETS = ('type2', 'type2_combo', 'type2_cable', 'chademo', 'type1', 'type1_combo', 'tesla_supercharger', 'tesla_standard', 'gb_dc')
TEXT = (('brand', 'brand'), ('operator', 'operator'), ('name', 'name'), ('opening_hours', 'hours'), ('website', 'website'),
        ('addr:street', 'street'), ('addr:housenumber', 'housenumber'), ('ref:CZ:evcs', 'evcs'))


def yes(value):
    return str(value or '').lower() not in ('', 'no', '0', 'false')


def power(tags, socket):
    """Výkon konektoru jako text („50 kW“, „32 A“) z `socket:<druh>:output` nebo `:current`."""
    value = (tags.get(f'socket:{socket}:output') or '').strip()
    match = re.match(r'^([\d.,]+)\s*(kw|kva)?$', value, re.I)
    if match:
        return f'{match.group(1).replace(",", ".")} kW'
    if value:
        return value[:20]
    current = (tags.get(f'socket:{socket}:current') or '').strip().rstrip('Aa ').strip()
    return f'{current} A' if current else ''


def parse(element):
    """Jedna stanice z prvku Overpass (`out tags center`), nebo None, když na mapu nepatří."""
    tags = element.get('tags', {})
    if tags.get('access') in ('private', 'no') or yes(tags.get('disused')) or tags.get('amenity') not in ('fuel', 'charging_station'):
        return None
    point = element.get('center') or element
    if 'lat' not in point or 'lon' not in point:
        return None
    station = {'id': f"{element['type']}/{element['id']}", 'lat': round(point['lat'], 6), 'lon': round(point['lon'], 6)}
    for key, name in TEXT:
        value = str(tags.get(key, '')).strip()
        if value and not (key == 'website' and not re.match(r'^https?://', value, re.I)):    # jen http(s) odkaz
            station[name] = value[:200]
    if tags.get('access') == 'customers':
        station['customers'] = 1
    if tags['amenity'] == 'fuel':
        station['kind'] = 'fuel'
        station['fuels'] = [name for key, name in FUELS if yes(tags.get(f'fuel:{key}')) or (key == 'adblue' and yes(tags.get('fuel:adblue:canister')))]
        for key, name in (('shop', 'shop'), ('car_wash', 'carWash'), ('compressed_air', 'air')):
            if yes(tags.get(key)):
                station[name] = 1
        return station
    sockets = {key.split(':')[1]: value for key, value in tags.items() if key.startswith('socket:') and key.count(':') == 1}
    # box pro kola jen s kolovými zásuvkami (schuko, Bosch…) nebo bicycle=yes; bez údajů o konektorech je to nabíječka aut
    bike = ((tags.get('bicycle') == 'yes' or any(s not in CAR_SOCKETS for s in sockets))
            and not any(s in CAR_SOCKETS for s in sockets) and tags.get('motorcar') != 'yes')
    station['kind'] = 'bike' if bike else 'ev'
    station['connectors'] = [[s, int(n) if str(n).isdigit() else 1, power(tags, s)] for s, n in sorted(sockets.items()) if (s in CAR_SOCKETS) != bike]
    if str(tags.get('capacity', '')).isdigit():
        station['capacity'] = int(tags['capacity'])
    if tags.get('fee'):
        station['fee'] = 0 if tags['fee'] == 'no' else 1
    auth = sorted(key.split(':')[1] for key in tags if key.startswith('authentication:') and yes(tags[key]))
    if auth:
        station['auth'] = auth
    return station


def query(bboxes):
    """Overpass dotaz na všechny obdélníky (jih, západ, sever, východ)."""
    parts = ''.join(f'nwr["amenity"="{amenity}"]({s:.5f},{w:.5f},{n:.5f},{e:.5f});'
                    for s, w, n, e in bboxes for amenity in ('fuel', 'charging_station'))
    return f'[out:json][timeout:90];({parts});out tags center;'


def download(text, attempts=3):
    for attempt in range(attempts):        # Overpass bývá přetížený (429/504): zkusit znovu po chvíli
        request = urllib.request.Request(ENDPOINT, data=urllib.parse.urlencode({'data': text}).encode(),
                                         headers={'User-Agent': '3dmap-build/1.0'})
        try:
            with urllib.request.urlopen(request, timeout=150) as response:
                return json.load(response)
        except (urllib.error.URLError, TimeoutError) as error:
            if attempt == attempts - 1:
                raise RuntimeError(f'Overpass nejde stáhnout ({error}); zkus stavbu později') from error
            time.sleep(20 * (attempt + 1))


def map_area():
    """Obdélníky oblastí balíčků měst a test, jestli bod (lon, lat) leží ve čtverci pokrytí mapy."""
    from pipeline.core import city as city_config, geo
    from pipeline.live3d.coverage import coverage_chunks
    city = city_config.read()
    chunks = set(coverage_chunks(city, allow_empty=True))
    regions = [[tuple(t) for t in region.get('tiles', [])] for region in city.get('live_3d', {}).get('regions', [])]
    bboxes = []
    for tiles in [r for r in regions if r] or ([sorted(chunks)] if chunks else []):
        corners = [geo.to_lonlat(cx + dx * geo.HALF, cy + dy * geo.HALF)
                   for cx, cy in map(geo.chunk_center, tiles) for dx in (-1, 1) for dy in (-1, 1)]
        bboxes.append((min(c[1] for c in corners), min(c[0] for c in corners), max(c[1] for c in corners), max(c[0] for c in corners)))

    def inside(lon, lat):
        return geo.chunk_of(*geo.to_local(lon, lat)) in chunks
    return bboxes, inside


def snapshot(context, fetch=download, area=map_area):
    bboxes, inside = area()
    if not bboxes:
        return {'stations': []}
    stations = {}
    for element in fetch(query(bboxes))['elements']:
        station = parse(element)
        if station and inside(station['lon'], station['lat']):
            stations[station['id']] = station
    order = {'fuel': 0, 'ev': 1, 'bike': 2}
    return {'stations': sorted(stations.values(), key=lambda s: (order[s['kind']], s['id']))}
