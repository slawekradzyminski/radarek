#!/usr/bin/env python3
"""Convert the PRG WFS layer A02_Granice_powiatow (GML 3.2, EPSG:2180) to GeoJSON.

Standard library only. Coordinates stay in EPSG:2180; mapshaper reprojects
and simplifies them afterwards (see fetch.sh).

Usage: gml_to_geojson.py INPUT.gml OUTPUT.geojson
"""
import json
import sys
import xml.etree.ElementTree as ET

NS = {
    "gml": "http://www.opengis.net/gml/3.2",
    "ms": "http://mapserver.gis.umn.edu/mapserver",
    "wfs": "http://www.opengis.net/wfs/2.0",
}


def ring(el):
    vals = [float(v) for v in el.find("gml:LinearRing/gml:posList", NS).text.split()]
    # urn:ogc:def:crs:EPSG::2180 lists northing first; GeoJSON wants easting first.
    return [[vals[i + 1], vals[i]] for i in range(0, len(vals), 2)]


def polygon(el):
    rings = [ring(el.find("gml:exterior", NS))]
    rings += [ring(i) for i in el.findall("gml:interior", NS)]
    return rings


def geometry(geom_parent):
    poly = geom_parent.find("gml:Polygon", NS)
    if poly is not None:
        return {"type": "Polygon", "coordinates": polygon(poly)}
    multi = geom_parent.find("gml:MultiSurface", NS)
    if multi is None:
        raise ValueError("unsupported geometry")
    polys = [polygon(p) for p in multi.iter(f"{{{NS['gml']}}}Polygon")]
    return {"type": "MultiPolygon", "coordinates": polys}


def main(src, dst):
    root = ET.parse(src).getroot()
    features = []
    for member in root.findall("wfs:member", NS):
        f = member[0]
        code = f.findtext("ms:JPT_KOD_JE", namespaces=NS).strip()
        name = f.findtext("ms:JPT_NAZWA_", namespaces=NS).strip()
        if len(code) != 4 or not code.isdigit():
            raise ValueError(f"unexpected TERYT code {code!r} for {name!r}")
        # Codes 61-79 in the powiat position denote cities with powiat rights.
        city = int(code[2:]) >= 61
        features.append({
            "type": "Feature",
            "properties": {
                "teryt": code,  # string: keeps the leading zero (e.g. 0201)
                "name": name,
                # Display label: "Kraków" for cities, "powiat krakowski" otherwise.
                "label": name.removeprefix("powiat ") if city else name,
                "kind": "city" if city else "county",
                "version": f.findtext("ms:WERSJA_OD", namespaces=NS),
            },
            "geometry": geometry(f.find("ms:msGeometry", NS)),
        })
    features.sort(key=lambda x: x["properties"]["teryt"])
    with open(dst, "w", encoding="utf-8") as out:
        json.dump({"type": "FeatureCollection", "features": features}, out, ensure_ascii=False)
    print(f"{len(features)} features -> {dst}", file=sys.stderr)


if __name__ == "__main__":
    main(*sys.argv[1:3])
