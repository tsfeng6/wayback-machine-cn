#!/usr/bin/env python3
"""Match USGS regional MSS metadata to public Collection 1 red-band objects."""

import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
import gzip
import json
from pathlib import Path
import re
import time
from urllib.parse import urlencode
from urllib.request import urlopen

MISSIONS = ('LM01', 'LM02', 'LM03')
REGION = (72, 3, 137, 55)
CORNERS = ('Upper Left', 'Upper Right', 'Lower Left', 'Lower Right')
COLLECTION_1 = re.compile(r'(LM0[1-3])_L1(TP|GT|GS)_(\d{6})_(\d{8})_\d{8}_01_(T1|T2|RT)')
COLLECTION_2 = re.compile(r'(LM0[1-3])_L1(?:TP|GT|GS)_(\d{6})_(\d{8})_\d{8}_02_(T1|T2|RT)')
GCS = 'https://storage.googleapis.com/storage/v1/b/gcp-public-data-landsat/o?'


def read_metadata(path):
    records = {}
    west, south, east, north = REGION
    with gzip.open(path, 'rt', encoding='utf-8-sig', newline='') as source:
        for row in csv.DictReader(source):
            match = COLLECTION_2.fullmatch(row['Display ID'])
            if not match or row['WRS Type'] != '1':
                continue
            mission, track, day, tier = match.groups()
            try:
                if not west - 3 <= float(row['Scene Center Longitude']) <= east + 3:
                    continue
                longitude = [float(row[f'Corner {corner} Longitude']) for corner in CORNERS]
                latitude = [float(row[f'Corner {corner} Latitude']) for corner in CORNERS]
            except ValueError:
                continue
            bounds = [round(value, 5) for value in (min(longitude), min(latitude), max(longitude), max(latitude))]
            left, bottom, right, top = bounds
            if right < west or left > east or top < south or bottom > north or right - left > 12:
                continue
            try:
                value = float(row['Scene Cloud Cover L1'])
                cloud = value if 0 <= value <= 100 else None
            except ValueError:
                cloud = None
            start = row['Start Time']
            date = day[:4] + '-' + day[4:6] + '-' + day[6:]
            if re.fullmatch(r'\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?', start) and start.startswith(date):
                date = start[:19].replace(' ', 'T') + 'Z'
            key = (mission, track, day)
            previous = records.get(key)
            if previous is None or (tier != 'T1', row['Display ID']) < (previous[0] != 'T1', previous[4]):
                records[key] = (tier, date, bounds, cloud, row['Display ID'])
    return records


def read_storage(path):
    mission, track = path
    parameters = {
        'prefix': f'{mission}/01/{track}/',
        'matchGlob': '**/*_B5.TIF',
        'fields': 'items/name,nextPageToken',
        'maxResults': '1000',
    }
    ids = []
    while True:
        for attempt in range(4):
            try:
                with urlopen(GCS + urlencode(parameters), timeout=25) as response:
                    page = json.load(response)
                break
            except (OSError, ValueError):
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
        for item in page.get('items', []):
            identifier = item['name'].split('/')[-2]
            if COLLECTION_1.fullmatch(identifier):
                ids.append(identifier)
        token = page.get('nextPageToken')
        if not token:
            return ids
        parameters['pageToken'] = token


def build_index(source, output):
    metadata = read_metadata(source)
    paths = sorted({(mission, track[:3]) for mission, track, _ in metadata})
    products = {}
    print(f'USGS metadata: {len(metadata)} scenes, {len(paths)} mission/path groups', flush=True)
    with ThreadPoolExecutor(max_workers=12) as executor:
        for ids in executor.map(read_storage, paths):
            for identifier in ids:
                mission, level, track, day, tier = COLLECTION_1.fullmatch(identifier).groups()
                key = (mission, track, day)
                if key not in metadata:
                    continue
                priority = (tier != 'T1', level != 'TP', identifier)
                if key not in products or priority < products[key][0]:
                    products[key] = (priority, identifier)

    groups = defaultdict(list)
    for key, (_, identifier) in products.items():
        _, date, bounds, cloud, metadata_id = metadata[key]
        groups[key[0]].append([identifier, date, bounds, cloud, metadata_id])
    for mission in MISSIONS:
        if not groups[mission]:
            raise RuntimeError(f'No matching products for {mission}')
    write_index(groups, output)


def write_json(path, data):
    temporary = path.with_suffix('.tmp')
    with temporary.open('w', encoding='utf-8') as destination:
        if isinstance(data, list):
            destination.write('[\n' + ',\n'.join(json.dumps(entry, separators=(',', ':')) for entry in data) + '\n]\n')
        else:
            json.dump(data, destination, separators=(',', ':'))
    temporary.replace(path)


def write_index(groups, output):
    output.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for mission in MISSIONS:
        entries = sorted(groups[mission], key=lambda entry: (entry[1], entry[0]))
        tiles = defaultdict(list)
        for entry in entries:
            west, south, east, north = entry[2]
            tiles[(int((west + east) // 16), int((south + north) // 16))].append(entry)

        descriptor = []
        for (x, y), scenes in sorted(tiles.items()):
            name = f'mss-{mission[-1]}-{x}-{y}.json'
            extents = [scene[2] for scene in scenes]
            bounds = [min(extent[0] for extent in extents), min(extent[1] for extent in extents),
                      max(extent[2] for extent in extents), max(extent[3] for extent in extents)]
            descriptor.append([name, bounds])
            write_json(output / name, scenes)

        manifest[f'landsat-mss-{mission[-1]}'] = descriptor
        print(f'{mission}: {len(entries)} playable scenes in {len(tiles)} groups, {entries[0][1]} to {entries[-1][1]}', flush=True)
    write_json(output / 'manifest.json', manifest)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('metadata', type=Path, help='USGS LANDSAT_MSS_C2_L1.csv.gz')
    parser.add_argument('--output', type=Path, default=Path('public/archives'))
    args = parser.parse_args()
    build_index(args.metadata, args.output)
