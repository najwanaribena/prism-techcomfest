import gzip, json, sys, collections
path = sys.argv[1]
paths = collections.Counter()
n = 0
cats = collections.Counter(); status = collections.Counter(); buyercls = collections.Counter()
method = collections.Counter(); years = collections.Counter(); rel = collections.Counter()
buyers=set(); suppliers=set(); multi_award=0; dupe=collections.Counter()
samples = {}
def walk(o, p):
    if isinstance(o, dict):
        for k,v in o.items(): walk(v, p+"."+k if p else k)
    elif isinstance(o, list):
        for v in o: walk(v, p+"[]")
    else:
        if o not in (None, "", " | "): 
            paths[p]+=0  # ensure key
            seen.add(p)
            samples.setdefault(p, o)
for line in gzip.open(path, 'rt'):
    r = json.loads(line); n += 1
    seen=set(); walk(r, "")
    for p in seen: paths[p]+=1
    t=r.get('tender',{})
    cats[t.get('mainProcurementCategory')]+=1; status[t.get('status')]+=1
    method[t.get('procurementMethodDetails') or t.get('procurementMethod')]+=1
    years[(r.get('date') or '')[:4]]+=1
    b=r.get('buyer',{}); buyers.add(b.get('id'))
    for pt in r.get('parties',[]):
        if 'buyer' in pt.get('roles',[]):
            for c in pt.get('details',{}).get('classifications',[]): buyercls[c.get('description')]+=1
    for a in r.get('awards',[]):
        for s in a.get('suppliers',[]): suppliers.add(s.get('id'))
    if len(r.get('awards',[]))>1: multi_award+=1
    for rp in r.get('relatedProcesses',[]): rel[rp.get('scheme')]+=1
    dupe[r['ocid']]+=1
print("records", n, "distinct ocid", len(dupe), "dupe ocids", sum(1 for v in dupe.values() if v>1))
print("distinct buyers", len(buyers), "distinct supplier ids", len(suppliers), "multi-award", multi_award)
print("date years", years.most_common(10))
print("category", cats.most_common()); print("status", status.most_common()); print("method", method.most_common(10))
print("buyer classification", buyercls.most_common(10)); print("relatedProcesses scheme", rel.most_common())
print("\nFIELD COVERAGE (% records with non-empty value) | sample")
for p,c in sorted(paths.items()):
    print(f"{100*c/n:6.1f}%  {p}  | {str(samples.get(p))[:70]}")
