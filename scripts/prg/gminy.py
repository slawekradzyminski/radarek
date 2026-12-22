#!/usr/bin/env python3
"""Names of communes and the county each lies in, for the place search.

Usage: gminy.py gminy.gml powiaty.geojson > web/public/geo/gminy.json
Input: PRG WFS layer A03_Granice_gmin, names and codes only (see fetch.sh).
Output: [["Ełk", "2805"], …] sorted; a town and a rural commune of the same
name in one county are one entry, cities with county rights are left out
because the county list has them.
"""

import json
import sys
import xml.etree.ElementTree as ET

MS = "{http://mapserver.gis.umn.edu/mapserver}"


def main() -> None:
    counties = {f["properties"]["teryt"]: f["properties"]["kind"] for f in json.load(open(sys.argv[2]))["features"]}
    out = set()
    for unit in ET.parse(sys.argv[1]).getroot().iter(f"{MS}A03_Granice_gmin"):
        code, name = unit.findtext(f"{MS}JPT_KOD_JE").strip(), unit.findtext(f"{MS}JPT_NAZWA_").strip()
        county = code[:4]
        if county not in counties:
            sys.exit(f"{code} {name}: no county {county}")
        if counties[county] == "county":
            out.add((name, county))
    json.dump(sorted(out), sys.stdout, ensure_ascii=False, separators=(",", ":"))


if __name__ == "__main__":
    main()
