"""Summarise Pit Stop's anonymous daily check-ins (rows of type "usage" in the reports sheet, saved as CSV).

Shows: phones active per day, new phones, installed vs browser, Android/iPhone/computer, where people heard about it,
Drive vs Walk, how often each feature was used, and the areas people use it in (named after the nearest town).
Nothing here identifies a person: each phone sends a random code, the day, rough area (0.1 degree) and counts.

Usage: python3 -I tools/usage_report.py responses.csv [data/stops.json]
"""
import csv, json, sys, math, collections

rows = []
with open(sys.argv[1], newline='', encoding='utf-8') as f:
    for r in csv.reader(f):
        for cell in r:
            cell = cell.strip()
            if cell.startswith('{') and '"usage"' in cell:
                try: rows.append(json.loads(cell))
                except ValueError: pass
if not rows:
    print('No usage check-ins yet.'); sys.exit()

# towns from the supermarket addresses in the stops data, to name rough areas
towns = []
try:
    for s in json.load(open(sys.argv[2] if len(sys.argv) > 2 else 'data/stops.json')):
        parts = [p.strip() for p in (s.get('a') or '').split(',') if p.strip()]
        # supermarket addresses follow 'street, town, postcode', which gives a reliable town name
        if s.get('c') == 'supermarket' and len(parts) == 3 and not any(ch.isdigit() for ch in parts[1]) and parts[1].lower() not in ('england', 'united kingdom'):
            towns.append((s['la'], s['lo'], parts[1] if parts[1] != parts[1].upper() else ' '.join(w.capitalize() for w in parts[1].split())))
except OSError:
    pass
def town(area):
    if not area or not towns: return 'unknown'
    la, lo = area; best = None
    for tla, tlo, name in towns:
        d = math.hypot((tla - la) * 111, (tlo - lo) * 69)
        if best is None or d < best[0]: best = (d, name)
    return best[1] if best and best[0] < 20 else f'{la},{lo}'

by_day = collections.defaultdict(set); new = collections.Counter(); phones = {}
feat = collections.Counter(); plat = collections.Counter(); inst = collections.Counter(); mode = collections.Counter(); ref = collections.Counter(); areas = collections.Counter()
for r in rows:
    day, dev = r.get('day', '?'), r.get('dev', '?')
    by_day[day].add(dev); phones[dev] = r
    if r.get('first') == day: new[day] += 1
    for k, v in (r.get('cnt') or {}).items(): feat[k] += v
for dev, r in phones.items():   # latest check-in per phone
    plat[r.get('plat', '?')] += 1; inst['installed' if r.get('inst') else 'browser'] += 1; mode[r.get('mode', '?')] += 1
    ref[r.get('ref') or 'direct'] += 1; areas[town(r.get('area'))] += 1

print(f'PIT STOP USAGE  ({len(rows)} check-ins, {len(phones)} different phones)\n')
print('Day          Active phones   New')
for d in sorted(by_day): print(f'{d}   {len(by_day[d]):>13}   {new[d]:>3}')
names = {'open': 'App opened', 'now': 'Need a loo', 'stop': 'Stop details viewed', 'nav': 'Directions opened', 'drive': 'Drive mode turned on',
         'alert': 'Drive-mode alerts', 'apt': 'Airports opened', 'walk': 'Switched to Walk', 'check': 'Toilet checks sent', 'share': 'Stops shared',
         'opened-share': 'Shared links opened', 'fav': 'Stops saved', 'demo': 'Test drives'}
print('\nFeatures used (since the first check-in)')
for k, v in feat.most_common(): print(f'  {names.get(k, k):<24} {v}')
show = lambda title, c: print(f'\n{title}: ' + ', '.join(f'{k} {v}' for k, v in c.most_common()))
show('Phones', plat); show('Installed on home screen', inst); show('Usual mode', mode); show('Came from', ref)
print('\nTop areas'); [print(f'  {a:<28} {n}') for a, n in areas.most_common(15)]
