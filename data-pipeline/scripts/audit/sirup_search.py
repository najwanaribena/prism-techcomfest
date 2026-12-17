"""Reproduce the SiRUP 'Cari Paket Penyedia' JSON probe used in docs/data-source-audit.md.

This calls the same AJAX endpoint the public page https://sirup.inaproc.id/sirup/caripaketctr/index
uses (no login). It is NOT a documented API: keep request volume low and add delays.

Usage:
    python3 scripts/audit/sirup_search.py 2023 43480353      # search by kode RUP / keyword
    python3 scripts/audit/sirup_search.py 2025 "" 3           # first 3 rows of TA 2025
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from http.cookiejar import CookieJar

BASE = "https://sirup.inaproc.id/sirup"
UA = "Mozilla/5.0 (research-audit)"


def search(tahun: int, keyword: str = "", length: int = 5, start: int = 0) -> dict:
    jar = CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    opener.addheaders = [("User-Agent", UA)]
    opener.open(f"{BASE}/caripaketctr/index", timeout=30).read()  # session cookie
    time.sleep(1)
    params = {
        "tahunAnggaran": tahun, "jenisPengadaan": "", "metodePengadaan": "", "minPagu": "",
        "maxPagu": "", "bulan": "", "lokasi": "", "kldi": "", "pdn": "", "ukm": "",
        "draw": 1, "start": start, "length": length,
        "search[value]": keyword, "search[regex]": "false",
        "order[0][column]": 5, "order[0][dir]": "desc",
    }
    for i in range(9):
        params[f"columns[{i}][data]"] = ""
        params[f"columns[{i}][searchable]"] = "true"
        params[f"columns[{i}][orderable]"] = "true"
    req = urllib.request.Request(
        f"{BASE}/caripaketctr/search?{urllib.parse.urlencode(params)}",
        headers={"X-Requested-With": "XMLHttpRequest"},
    )
    with opener.open(req, timeout=90) as r:
        return json.load(r)


if __name__ == "__main__":
    tahun = int(sys.argv[1]) if len(sys.argv) > 1 else 2025
    kw = sys.argv[2] if len(sys.argv) > 2 else ""
    n = int(sys.argv[3]) if len(sys.argv) > 3 else 5
    print(json.dumps(search(tahun, kw, n), ensure_ascii=False, indent=1))
