"""Turn drivers' reports (the Pit Stop Google Form's response sheet, saved as CSV) into data/reports.json.

Rules:
- A place becomes "verified" when at least 2 different phones say the toilet works and they outnumber "no toilet" answers.
- A place is hidden when at least 2 different phones say there is no toilet and they outnumber "works" answers.
- Entries already in reports.json that were added by hand (no "auto": true) are always kept.
- New places and feedback are printed for a person to review; they are never added automatically.

Usage: python3 -I tools/apply_reports.py responses.csv data/reports.json
"""
import csv, json, sys, collections, datetime

csv_path, out_path = sys.argv[1], sys.argv[2]
rows = []
with open(csv_path, newline='', encoding='utf-8') as f:
    for r in csv.reader(f):
        for cell in r:
            cell = cell.strip()
            if cell.startswith('{'):
                try: rows.append(json.loads(cell))
                except ValueError: pass

checks = collections.defaultdict(lambda: {'yes': set(), 'no': set(), 'extras': collections.Counter(), 'last': ''})
adds, feedback = [], []
for r in rows:
    t = r.get('type')
    if t == 'check' and r.get('sid') and r.get('toilet') in ('yes', 'no'):
        c = checks[(r['sid'], r.get('name', ''), r.get('la'), r.get('lo'))]
        c[r['toilet']].add(r.get('dev', '?'))
        for x in r.get('extras') or []: c['extras'][x] += 1
        c['last'] = max(c['last'], r.get('ts', ''))
    elif t == 'add': adds.append(r)
    elif t == 'feedback': feedback.append(r)

import os
old = json.load(open(out_path)) if out_path and os.path.exists(out_path) else []
manual = [e for e in old if not e.get('auto')]
manual_names = {(e['name']) for e in manual}
auto = []
for (sid, name, la, lo), c in checks.items():
    if name in manual_names: continue
    y, n = len(c['yes']), len(c['no'])
    month = datetime.datetime.fromisoformat(c['last'].replace('Z', '+00:00')).strftime('%b %Y') if c['last'] else ''
    if y >= 2 and y > n:
        extras = [k for k, v in c['extras'].items() if v * 2 >= y]
        auto.append({'name': name, 'near': [la, lo], 'toilet': True, 'yes': y, 'note': 'Toilet works' + (': ' + ', '.join(extras).lower() if extras else ''), 'by': 'Drivers', 'date': month, 'auto': True})
    elif n >= 2 and n > y:
        auto.append({'name': name, 'near': [la, lo], 'toilet': False, 'no': n, 'note': 'No toilet for customers', 'by': 'Drivers', 'date': month, 'auto': True})

json.dump(manual + auto, open(out_path, 'w'), indent=1, ensure_ascii=False)
print(f'{len(rows)} reports read: {sum(1 for r in rows if r.get("type") == "check")} checks, {len(adds)} new places, {len(feedback)} feedback')
print(f'reports.json: {len(manual)} hand-made entries kept, {sum(1 for a in auto if a["toilet"])} verified, {sum(1 for a in auto if not a["toilet"])} hidden')
waiting = [(k[1], len(v['yes']), len(v['no'])) for k, v in checks.items() if not any(a['name'] == k[1] for a in auto) and k[1] not in manual_names]
if waiting: print('Waiting for a second driver:', '; '.join(f'{n} (yes {y}, no {no})' for n, y, no in waiting[:30]))
for a in adds: print('NEW PLACE:', a.get('name'), '|', a.get('kind'), '|', a.get('note'), '|', a.get('la'), a.get('lo'))
for fb in feedback: print('FEEDBACK:', fb.get('text'))
