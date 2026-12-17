import json, sys, time, urllib.parse, urllib.request
from http.cookiejar import CookieJar
B="https://sirup.inaproc.id/sirup"; UA="Mozilla/5.0 (research-audit)"
cols=["","paket","pagu","jenisPengadaan","isPDN","isUMK","metode","pemilihan","kldi","satuanKerja","lokasi","id"]
jar=CookieJar(); op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)); op.addheaders=[("User-Agent",UA)]
op.open(f"{B}/caripaketctr/index",timeout=30).read()
def q(tahun,col,dir,length,start=0):
    p={"tahunAnggaran":tahun,"jenisPengadaan":"","metodePengadaan":"","minPagu":"","maxPagu":"","bulan":"","lokasi":"","kldi":"","pdn":"","ukm":"",
       "draw":1,"start":start,"length":length,"search[value]":"","search[regex]":"false","order[0][column]":col,"order[0][dir]":dir}
    for i,c in enumerate(cols): p[f"columns[{i}][data]"]=c; p[f"columns[{i}][searchable]"]="true"; p[f"columns[{i}][orderable]"]="true"
    r=urllib.request.Request(f"{B}/caripaketctr/search?{urllib.parse.urlencode(p)}",headers={"X-Requested-With":"XMLHttpRequest"})
    t=time.time(); raw=op.open(r,timeout=120).read(); dt=time.time()-t
    return json.loads(raw), dt, len(raw)
for col,d in [(11,"desc"),(11,"asc")]:
    j,dt,n=q(2026,col,d,5); print(f"order col{col} {d}: ids={[x['id'] for x in j['data']]} pemilihan={[x['pemilihan'] for x in j['data']]} {dt:.2f}s"); time.sleep(2)
for L in (500,1000):
    j,dt,n=q(2026,11,"desc",L); rows=len(j['data'] or []); print(f"length={L}: rows={rows} {dt:.2f}s {n}B avg {n//max(1,rows)}B/row"); time.sleep(2)
