"""Summarise scripts/ui-contrast-audit.mjs output: severe (<3:1) and light-text-on-yellow/gold
groups, by colour pair and element. Usage: python3 scripts/ui-contrast-report.py result.json [...]"""
import json, collections, glob, sys
r=[]
for f in sys.argv[1:]: r+=json.load(open(f))
def rgb(s): return tuple(int(x) for x in s[4:-1].split(','))
def yellowish(c):
    r_,g,b=c; return r_>150 and g>110 and b<110 and r_-b>80
sev=[x for x in r if x['ratio']<3]
ylw=[x for x in r if yellowish(rgb(x['bg'])) and sum(rgb(x['fg']))>600]
print('total', len(r), '| severe <3:1:', len(sev), '| light text on yellow/gold:', len(ylw))
print('themes', dict(collections.Counter(x['theme'] for x in r)))
def show(rows, title, n=30):
    print('\n==', title)
    g=collections.defaultdict(list)
    for x in rows: g[(x['fg'],x['bg'],x['path'].split(' < ')[0][:70])].append(x)
    for k,v in sorted(g.items(), key=lambda kv:-len(kv[1]))[:n]:
        print(f"{len(v):4d} r={v[0]['ratio']} {k[0]} on {k[1]} | {sorted(set(y['theme'] for y in v))} | {v[0]['route']} | '{v[0]['text'][:28]}' | {v[0]['path'][:150]}")
show(sev,'SEVERE (<3:1)')
show(ylw,'LIGHT TEXT ON YELLOW/GOLD')
