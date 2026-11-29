"""Build zdroj: čerpací stanice a nabíječky z OpenStreetMap pro plugin `fuel-stations`.

Stáhne z Overpass `amenity=fuel` a `amenity=charging_station` v oblastech balíčků měst (live_3d.regions, jen
čtverce pokrytí mapy) a vrátí seznam stanic. Druhy: `fuel` (paliva), `ev` (nabíječka aut), `bike` (box pro elektrokola).
Soukromé (access=private/no) a zrušené se vynechají. Snímek se pořídí jednou (`build/sources/osm.fuel-stations.json`),
nový až `python -m pipeline.packages publish --refresh-sources`. Bez sítě stavba skončí chybou, nic se nevymýšlí.
Postup převzatý z izomapy Rakovník (nastroje/pumpy.py).
"""
import json
import math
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


PLACES = {'suburb': 1.0, 'quarter': 1.0, 'neighbourhood': 1.0, 'village': 1.0, 'hamlet': 1.0, 'town': 1.6, 'city': 2.5}
PLACE_MAX_M = 3000


def query(bboxes):
    """Overpass dotaz na všechny obdélníky (jih, západ, sever, východ): stanice a pojmenovaná místa (čtvrť, obec)."""
    box = lambda s, w, n, e: f'({s:.5f},{w:.5f},{n:.5f},{e:.5f})'
    places = '|'.join(PLACES)
    parts = ''.join(f'nwr["amenity"="{amenity}"]{box(*b)};' for b in bboxes for amenity in ('fuel', 'charging_station'))
    parts += ''.join(f'node["place"~"^({places})$"]["name"]{box(*b)};' for b in bboxes)
    return f'[out:json][timeout:90];({parts});out tags center;'


def locality(lon, lat, places):
    """Název nejbližší čtvrti nebo obce (do 3 km; město a městys mají menší váhu, ať vyhraje čtvrť)."""
    best, score = '', PLACE_MAX_M
    for name, kind, plon, plat in places:
        metres = math.hypot((lon - plon) * math.cos(math.radians(lat)), lat - plat) * 111320
        if metres <= PLACE_MAX_M and metres * PLACES[kind] < score:
            best, score = name, metres * PLACES[kind]
    return best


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
    """Obdélníky oblastí balíčků měst, test, jestli bod (lon, lat) leží ve čtverci pokrytí mapy, a město oblasti v bodě."""
    from pipeline.core import city as city_config, geo
    from pipeline.live3d.coverage import coverage_chunks
    from pipeline import packages
    city = city_config.read()
    owners = city_config.sources()
    titles = {}
    for region in city.get('live_3d', {}).get('regions', []):
        owner = owners.get(('regions', region['id']))
        package = packages.get(owner, 'city') if owner else None
        title = package.header.get('title', '') if package else ''
        for tile in region.get('tiles', []):
            titles[tuple(tile)] = title
    chunks = set(coverage_chunks(city, allow_empty=True))
    regions = [[tuple(t) for t in region.get('tiles', [])] for region in city.get('live_3d', {}).get('regions', [])]
    bboxes = []
    for tiles in [r for r in regions if r] or ([sorted(chunks)] if chunks else []):
        corners = [geo.to_lonlat(cx + dx * geo.HALF, cy + dy * geo.HALF)
                   for cx, cy in map(geo.chunk_center, tiles) for dx in (-1, 1) for dy in (-1, 1)]
        bboxes.append((min(c[1] for c in corners), min(c[0] for c in corners), max(c[1] for c in corners), max(c[0] for c in corners)))

    def inside(lon, lat):
        return geo.chunk_of(*geo.to_local(lon, lat)) in chunks

    def area_of(lon, lat):
        return titles.get(geo.chunk_of(*geo.to_local(lon, lat)), '')
    return bboxes, inside, area_of


def snapshot(context, fetch=download, area=map_area):
    bboxes, inside, area_of = (*area(), None)[:3]
    if not bboxes:
        return {'stations': []}
    stations, places = {}, []
    for element in fetch(query(bboxes))['elements']:
        tags = element.get('tags', {})
        if tags.get('place') in PLACES and tags.get('name') and 'lat' in element:
            places.append((tags['name'], tags['place'], element['lon'], element['lat']))
            continue
        station = parse(element)
        if station and inside(station['lon'], station['lat']):
            stations[station['id']] = station
    for station in stations.values():         # kde stanice je: město oblasti (balíček) a čtvrť nebo obec z OSM
        if area_of and (title := area_of(station['lon'], station['lat'])):
            station['area'] = title
        if place := locality(station['lon'], station['lat'], places):
            station['locality'] = place
    order = {'fuel': 0, 'ev': 1, 'bike': 2}
    return {'stations': sorted(stations.values(), key=lambda s: (order[s['kind']], s['id']))}
