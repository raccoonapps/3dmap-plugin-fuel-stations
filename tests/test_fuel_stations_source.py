"""python -m unittest tests.test_fuel_stations_source: build zdroj osm.fuel-stations bez sítě (zpracování OSM, filtr oblasti)."""
import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('fuel_stations_snapshot', ROOT / 'sources/osm.fuel-stations/snapshot.py')
snapshot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(snapshot)


class Parse(unittest.TestCase):
    def test_fuel_station(self):
        station = snapshot.parse({'type': 'node', 'id': 1, 'lat': 50.1234567, 'lon': 13.7, 'tags': {
            'amenity': 'fuel', 'brand': 'Benzina', 'opening_hours': 'Mo-Su 05:00-23:00', 'fuel:octane_95': 'yes',
            'fuel:diesel': 'yes', 'fuel:lpg': 'no', 'fuel:adblue:canister': 'yes', 'shop': 'convenience', 'website': 'javascript:x'}})
        self.assertEqual(station, {'id': 'node/1', 'lat': 50.123457, 'lon': 13.7, 'brand': 'Benzina', 'hours': 'Mo-Su 05:00-23:00',
                                   'kind': 'fuel', 'fuels': ['95', 'diesel', 'adblue'], 'shop': 1})

    def test_charger_uses_way_center_and_car_sockets(self):
        station = snapshot.parse({'type': 'way', 'id': 2, 'center': {'lat': 50.0, 'lon': 14.0}, 'tags': {
            'amenity': 'charging_station', 'operator': 'E.ON', 'socket:type2_combo': '2', 'socket:type2_combo:output': '150',
            'socket:type2': '1', 'socket:type2:current': '32 A', 'capacity': '2', 'fee': 'yes', 'authentication:app': 'yes'}})
        self.assertEqual(station['kind'], 'ev')
        self.assertEqual(station['connectors'], [['type2', 1, '32 A'], ['type2_combo', 2, '150 kW']])
        self.assertEqual((station['capacity'], station['fee'], station['auth']), (2, 1, ['app']))

    def test_bike_box(self):
        station = snapshot.parse({'type': 'node', 'id': 3, 'lat': 50, 'lon': 14, 'tags': {'amenity': 'charging_station', 'socket:schuko': '4'}})
        self.assertEqual((station['kind'], station['connectors']), ('bike', [['schuko', 4, '']]))

    def test_private_and_disused_are_skipped(self):
        for tags in ({'amenity': 'fuel', 'access': 'private'}, {'amenity': 'fuel', 'disused': 'yes'}, {'amenity': 'parking'}):
            self.assertIsNone(snapshot.parse({'type': 'node', 'id': 4, 'lat': 50, 'lon': 14, 'tags': tags}))


class Snapshot(unittest.TestCase):
    def test_only_stations_inside_map_sorted_by_kind(self):
        elements = [
            {'type': 'node', 'id': 9, 'lat': 50.0, 'lon': 14.0, 'tags': {'amenity': 'charging_station', 'socket:type2': '1'}},
            {'type': 'node', 'id': 8, 'lat': 50.0, 'lon': 14.0, 'tags': {'amenity': 'fuel'}},
            {'type': 'node', 'id': 7, 'lat': 49.0, 'lon': 14.0, 'tags': {'amenity': 'fuel'}},
        ]
        queries = []

        def fetch(text):
            queries.append(text)
            return {'elements': elements}
        data = snapshot.snapshot({}, fetch=fetch, area=lambda: ([(49.9, 13.9, 50.1, 14.1)], lambda lon, lat: lat > 49.5))
        self.assertEqual([s['id'] for s in data['stations']], ['node/8', 'node/9'])
        self.assertIn('nwr["amenity"="fuel"](49.90000,13.90000,50.10000,14.10000);', queries[0])

    def test_station_gets_city_area_and_nearest_suburb(self):
        elements = [
            {'type': 'node', 'id': 1, 'lat': 50.0, 'lon': 14.0, 'tags': {'amenity': 'fuel', 'brand': 'Shell'}},
            {'type': 'node', 'id': 2, 'lat': 50.0009, 'lon': 14.0, 'tags': {'place': 'city', 'name': 'Město'}},        # 100 m, ale město
            {'type': 'node', 'id': 3, 'lat': 50.002, 'lon': 14.0, 'tags': {'place': 'suburb', 'name': 'Předměstí'}},    # 220 m, čtvrť vyhraje
            {'type': 'node', 'id': 4, 'lat': 50.2, 'lon': 14.0, 'tags': {'place': 'village', 'name': 'Daleko'}},
        ]
        data = snapshot.snapshot({}, fetch=lambda text: {'elements': elements},
                                 area=lambda: ([(49.9, 13.9, 50.1, 14.1)], lambda lon, lat: True, lambda lon, lat: 'Ústí nad Labem'))
        self.assertEqual(data['stations'], [{'id': 'node/1', 'lat': 50.0, 'lon': 14.0, 'brand': 'Shell', 'kind': 'fuel', 'fuels': [],
                                             'area': 'Ústí nad Labem', 'locality': 'Předměstí'}])

    def test_no_area_no_download(self):
        self.assertEqual(snapshot.snapshot({}, fetch=lambda text: self.fail('stahuje'), area=lambda: ([], None)), {'stations': []})


if __name__ == '__main__':
    unittest.main()
