"""Build data/ev.json: large public rapid-charging hubs in Great Britain.
Source: Open Charge Map export (github.com/openchargemap/ocm-export, data/GB + data/referencedata.json).
Usage: python3 -I tools/build_ev.py <ocm-export-dir> data/stops.json data/ev.json"""
import json, glob, math, re, sys, collections
ocm, stops_path, out_path = sys.argv[1:4]
ref = json.load(open(ocm + '/data/referencedata.json'))
OP = {o['ID']: o['Title'] for o in ref['Operators']}
UT = {u['ID']: u['Title'] for u in ref['UsageTypes']}
stops = json.load(open(stops_path))
grid = collections.defaultdict(list)
for s in stops:
    if s['c'] in ('supermarket', 'services', 'mcd_dt', 'fuel'): grid[(int(s['la'] * 100), int(s['lo'] * 60))].append(s)
def km(a, b): return math.hypot((a[1] - b[1]) * math.cos(math.radians(a[0])) * 111.32, (a[0] - b[0]) * 110.54)
def near(la, lo):
    best = None
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for s in grid.get((int(la * 100) + i, int(lo * 60) + j), []):
                d = km((la, lo), (s['la'], s['lo']))
                if d < 0.2 and (best is None or d < best[0]): best = (d, s)
    return best[1] if best else None
MCD = [(s['la'], s['lo']) for s in stops if s['c'] in ('mcd', 'mcd_dt')]
def at_mcd(a, la, lo):
    # McDonald's is named in the site's title, address or access note, or is within 80 m on the map
    return bool(re.search(r"mc\s?donald", ' '.join(str(a.get(k) or '') for k in ('Title', 'AddressLine1', 'AccessComments')), re.I)) or any(abs(m[0] - la) < 0.001 and km((la, lo), m) < 0.08 for m in MCD)
def OPNAME(t):
    n = re.sub(r'\s*\((UK|Tesla-only charging|including non-tesla)\)|\s*Ltd', '', t).replace('GridServe', 'Gridserve').replace('FastNed', 'Fastned').strip()
    if n == 'Electric Highway': n = 'Gridserve Electric Highway'   # Gridserve's motorway services network
    if 'including non-tesla' in t.lower(): n = 'Tesla (open to all)'
    if 'Tesla-only' in t: n = 'Tesla (Teslas only)'
    n = re.sub(r'^The\s+', '', re.sub(r'\s*\([^)]*\)\s*$', '', n)).replace(' Network', '').strip() if not n.startswith('Tesla') else n
    return n
def fixtext(x):
    # some source text was saved with the wrong encoding ("Â£0.80" instead of "£0.80")
    x = x or ''
    try:
        if 'Ã¢Â' in x: x = re.sub('Ã¢Â\x80Â\x99', "'", x)
        if 'Â' in x or 'â€' in x: x = x.encode('latin-1').decode('utf-8')
    except (UnicodeEncodeError, UnicodeDecodeError):
        x = x.replace('Â£', '£').replace('Â', '')
    return x
out = []; skipped = collections.Counter()
for f in glob.glob(ocm + '/data/GB/*.json'):
    d = json.load(open(f))
    if d.get('StatusTypeID') in (30, 100, 150, 200, 210): skipped['not operational'] += 1; continue
    op = OP.get(d.get('OperatorID'), '')
    ut = UT.get(d.get('UsageTypeID'), '')
    if ut.startswith('Private'): skipped['private'] += 1; continue
    conns = d.get('Connections') or []
    rapid = sum((c.get('Quantity') or 1) for c in conns if (c.get('PowerKW') or 0) >= 50)
    ultra = sum((c.get('Quantity') or 1) for c in conns if (c.get('PowerKW') or 0) >= 150)
    maxkw = max([c.get('PowerKW') or 0 for c in conns] or [0])
    bays = d.get('NumberOfPoints') or 0
    # a site counts as a hub with 3+ charging bays (or, when bays are not given, 4+ rapid connectors) and at least one 50 kW+ charger
    # ... except at a McDonald's, where one or two rapid chargers are enough (there is a toilet, food and parking)
    a = d['AddressInfo']; la, lo = a['Latitude'], a['Longitude']
    mcd = maxkw >= 50 and at_mcd(a, la, lo)
    if maxkw < 50 or not (mcd or bays >= 3 or (not bays and rapid >= 4)): skipped['too small'] += 1; continue
    n = near(la, lo)
    txt = ' '.join(str(x or '') for x in (d.get('GeneralComments'), a.get('AccessComments'), a.get('Title')))
    toilet = 'likely' if mcd or (n and n['c'] in ('supermarket', 'services', 'mcd_dt')) or re.search(r'toilet|services|electric forecourt', txt, re.I) or 'Gridserve' in OPNAME(op) else 'unknown'
    out.append({
        'id': 'ev' + str(d['ID']), 'n': fixtext(a.get('Title')).strip()[:70], 'op': OPNAME(op) if op and 'Unknown' not in op else '',
        'la': round(la, 6), 'lo': round(lo, 6), 'a': ', '.join(x for x in (a.get('AddressLine1'), a.get('Town'), a.get('Postcode')) if x),
        'bays': bays or None, 'rapid': rapid, 'ultra': ultra, 'kw': int(maxkw), 'cost': fixtext(d.get('UsageCost'))[:80], 'acc': ut,
        'toilet': toilet, 'at': n['n'] if n else "McDonald's" if mcd else '', 'upd': (d.get('DateLastStatusUpdate') or d.get('DateLastVerified') or d.get('DateCreated') or '')[:7]
    })
    if mcd: out[-1]['mcd'] = 1
    # who can use a Tesla site: 'only' = Teslas only; 'card' = any car, with a card terminal; 'app' = listed as open to
    # any car, but other makes have to start it in the Tesla app
    if 'Tesla-only' in op: out[-1]['tesla'] = 'only'
    elif 'including non-tesla' in op.lower(): out[-1]['tesla'] = 'card' if 'Pay At Location' in ut or re.search(r'contactless|payment terminal', txt, re.I) else 'app'
# the same small McDonald's site is sometimes listed twice: keep the newest entry
drop = set()
for i, h in enumerate(out):
    for g in out[i + 1:]:
        if h.get('mcd') and g.get('mcd') and km((h['la'], h['lo']), (g['la'], g['lo'])) < 0.1: drop.add((h if ((h['bays'] or 0), h['upd']) < ((g['bays'] or 0), g['upd']) else g)['id'])
out = [h for h in out if h['id'] not in drop]
print('tesla', collections.Counter(h.get('tesla') for h in out), file=sys.stderr)
print(len(out), 'hubs', dict(skipped), collections.Counter(h['toilet'] for h in out), file=sys.stderr)
print(collections.Counter(h['op'] for h in out).most_common(12), file=sys.stderr)
json.dump(sorted(out, key=lambda h: h['id']), open(out_path, 'w'), separators=(',', ':'), ensure_ascii=False)
