#!/usr/bin/env python3
"""Sea water from BDOO (GUGiK) as GeoJSON in EPSG:2180.

PRG counties on the coast include the waters of the Gulf of Gdańsk and of both
lagoons, which hides the Hel Peninsula and the Vistula Spit on the map.

Usage: sea.py OT_PTWP_A.gml... > sea-2180.geojson
"""
import json
import sys
import xml.etree.ElementTree as ET

GML = "{http://www.opengis.net/gml/3.2}"
OT = "{urn:gugik:specyfikacje:gmlas:bazaDanychObiektowTopograficznych10k:2.0}"


def ring(element):
    n = [float(x) for x in element.find(f".//{GML}posList").text.split()]
    return [[n[i], n[i + 1]] for i in range(0, len(n), 2)]


features = []
for path in sys.argv[1:]:
    for water in ET.parse(path).iter(f"{OT}OT_PTWP_A"):
        if water.findtext(f"{OT}rodzaj") != "woda morska":
            continue
        for polygon in water.iter(f"{GML}Polygon"):
            rings = [ring(polygon.find(f"{GML}exterior"))] + [ring(r) for r in polygon.findall(f"{GML}interior")]
            features.append({"type": "Feature", "properties": {}, "geometry": {"type": "Polygon", "coordinates": rings}})
if not features:
    sys.exit("no sea water found: has the layout of BDOO changed?")
json.dump({"type": "FeatureCollection", "features": features}, sys.stdout)
