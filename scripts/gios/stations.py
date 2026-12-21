#!/usr/bin/env python3
"""Builds importer/data/gios-stations.json: GIOŚ station id -> county (TERYT).

    python3 -I scripts/gios/stations.py [saved-response.json]

Without an argument it reads the public station list once (limit: 2 requests a
minute). The county is found twice, by the county and voivodeship names GIOŚ
gives and by the station's coordinates in the PRG boundaries. The names decide;
a difference is reported (boundaries are simplified), and a station whose names
match no county, or several, stops the run.
"""
import json
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
URL = "https://api.gios.gov.pl/pjp-api/v1/rest/station/findAll?page=0&size=500"
WOJ = {
    "dolnośląskie": "02", "kujawsko-pomorskie": "04", "lubelskie": "06", "lubuskie": "08", "łódzkie": "10",
    "małopolskie": "12", "mazowieckie": "14", "opolskie": "16", "podkarpackie": "18", "podlaskie": "20",
    "pomorskie": "22", "śląskie": "24", "świętokrzyskie": "26", "warmińsko-mazurskie": "28",
    "wielkopolskie": "30", "zachodniopomorskie": "32",
}


def in_ring(x, y, ring):
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def contains(geometry, x, y):
    polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return any(in_ring(x, y, p[0]) and not any(in_ring(x, y, h) for h in p[1:]) for p in polygons)


def main():
    if len(sys.argv) > 1:
        doc = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    else:
        with urllib.request.urlopen(URL, timeout=30) as r:
            doc = json.load(r)
    if doc.get("totalPages") != 1:
        sys.exit("the station list no longer fits one page")
    counties = json.loads((ROOT / "web/public/geo/powiaty.geojson").read_text(encoding="utf-8"))["features"]
    out, bad = [], []
    for s in doc["Lista stacji pomiarowych"]:
        lat, lon = float(s["WGS84 φ N"]), float(s["WGS84 λ E"])
        woj, name = WOJ[s["Województwo"].strip().lower()], s["Powiat"].strip().lower()
        named = [
            f["properties"]["teryt"] for f in counties
            if f["properties"]["teryt"].startswith(woj)
            and f["properties"]["label"].lower() in (name, f"powiat {name}")
        ]
        placed = [f["properties"]["teryt"] for f in counties if contains(f["geometry"], lon, lat)]
        if len(named) != 1:
            bad.append(f"{s['Identyfikator stacji']} {s['Nazwa stacji']}: {s['Powiat']} -> {named}, by place {placed}")
            continue
        if placed != named:
            print(f"note: {s['Nazwa stacji']}: named {named}, by place {placed}", file=sys.stderr)
        out.append({"id": s["Identyfikator stacji"], "name": s["Nazwa stacji"].strip(), "teryt": named[0], "lat": lat, "lon": lon})
    if bad:
        sys.exit("\n".join(bad))
    out.sort(key=lambda s: s["id"])
    lines = ",\n".join(json.dumps(s, ensure_ascii=False) for s in out)
    (ROOT / "importer/data/gios-stations.json").write_text(f"[\n{lines}\n]\n", encoding="utf-8")
    print(f"{len(out)} stations")


main()
