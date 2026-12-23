#!/usr/bin/env bash
# Rebuild the simplified county boundaries used by the demo map.
#
# Source: Państwowy Rejestr Granic (PRG), GUGiK, WFS layer
# ms:A02_Granice_powiatow (powiaty and cities with powiat rights), EPSG:2180.
# Output (EPSG:4326, simplified, committed to the repository):
#   web/public/geo/powiaty.geojson     380 units, properties teryt/name/label/kind/version,
#                                      lx/ly = interior point for the alert counter
#   web/public/geo/wojewodztwa.geojson 16 voivodeships dissolved from the units above
#
# The sea comes off the counties: PRG counts the Gulf of Gdańsk and both lagoons
# as counties, which hides the Hel Peninsula. Sea water is from BDOO (GUGiK).
#
# Needs curl, unzip, python3 and the web/ dev dependencies (npm install in web/).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${PRG_WORK_DIR:-$(mktemp -d)}"
OUT="$ROOT/web/public/geo"
WFS="https://mapy.geoportal.gov.pl/wss/service/PZGIK/PRG/WFS/AdministrativeBoundaries"
MAPSHAPER="$ROOT/web/node_modules/.bin/mapshaper"

mkdir -p "$OUT"
echo "Downloading PRG counties to $WORK (about 60 MB)…"
curl -fsS -m 600 -o "$WORK/powiaty.gml" \
  "$WFS?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:A02_Granice_powiatow"

python3 -I "$ROOT/scripts/prg/gml_to_geojson.py" "$WORK/powiaty.gml" "$WORK/powiaty-2180.geojson"

BDOO="https://opendata.geoportal.gov.pl/bdoo/2026/Polska_BDOO.zip"
echo "Downloading BDOO for the coastline (about 130 MB)…"
[ -f "$WORK/bdoo.zip" ] || curl -fsS -m 900 -o "$WORK/bdoo.zip" "$BDOO"
water=()
for woj in 22 28 32; do
  unzip -o -q "$WORK/bdoo.zip" "PL.PZGiK.201.$woj.zip" -d "$WORK"
  unzip -p "$WORK/PL.PZGiK.201.$woj.zip" "PL.PZGiK.201.$woj/BDOO/PL.PZGiK.201.${woj}__OT_PTWP_A.gml" >"$WORK/water-$woj.gml"
  water+=("$WORK/water-$woj.gml")
done
python3 -I "$ROOT/scripts/prg/sea.py" "${water[@]}" >"$WORK/sea-2180.geojson"

# The coast and the borders on land are smoothed apart: 1.5 km suits a border,
# but rounds off islands and shortens spits, so the coast gets 300 m. For that the
# sea stands in as one more county, and the coast is whatever borders on it.
# Thinning the points alone kept the sharpest ones, and the borders had teeth.
CRS="init=EPSG:2180"
"$MAPSHAPER" -i "$WORK/powiaty-2180.geojson" -proj $CRS \
  -erase "$WORK/sea-2180.geojson" -filter-islands min-area=1km2 -o "$WORK/land.geojson" format=geojson
"$MAPSHAPER" -i "$WORK/sea-2180.geojson" -proj $CRS -dissolve -each 'teryt = "sea"' -o "$WORK/sea.geojson" format=geojson
"$MAPSHAPER" -i "$WORK/land.geojson" "$WORK/sea.geojson" combine-files -proj $CRS 'target=*' \
  -merge-layers 'target=*' force -clean -simplify dp interval=30 keep-shapes -clean \
  -lines each='a = A.teryt, b = B ? B.teryt : ""' -filter '!(a == "sea" && b == "")' \
  -each 'kind = a == "sea" || b == "sea" ? "coast" : "inland"' \
  -split kind -o "$WORK/" 'target=*' format=geojson extension=geojson
"$MAPSHAPER" -i "$WORK/inland.geojson" -proj $CRS -smooth 1.5km -simplify dp interval=60 -o "$WORK/inland-smooth.geojson" format=geojson
"$MAPSHAPER" -i "$WORK/coast.geojson" -proj $CRS -smooth 300m -simplify dp interval=40 -o "$WORK/coast-smooth.geojson" format=geojson
# Counties again, from the lines; each takes the name of the one it covers most.
# That join leaves a point wherever the two outlines cross; the -simplify
# drops them. Crumbs under 0.5 km2 go too.
"$MAPSHAPER" -i "$WORK/inland-smooth.geojson" "$WORK/coast-smooth.geojson" combine-files -proj $CRS 'target=*' \
  -merge-layers 'target=*' force -polygons gap-tolerance=5 \
  -join "$WORK/land.geojson" largest-overlap 'fields=*' -filter 'teryt != null' \
  -dissolve teryt copy-fields=name,label,kind,version -clean -simplify dp interval=2 \
  -explode -filter 'this.area > 5e5' -dissolve teryt copy-fields=name,label,kind,version -o "$WORK/counties.geojson" format=geojson

"$MAPSHAPER" -i "$WORK/counties.geojson" -proj $CRS -proj wgs84 \
  -each 'lx = +this.innerX.toFixed(4), ly = +this.innerY.toFixed(4)' \
  -o "$OUT/powiaty.geojson" precision=0.0001 \
  -each 'woj = teryt.slice(0, 2)' \
  -filter-fields woj \
  -dissolve woj \
  -o "$OUT/wojewodztwa.geojson" precision=0.0001

# Polish waters up to the coast as drawn, for scripts/neighbours.mjs in web/: the
# land around Poland comes from a coarser map and must not show through them.
"$MAPSHAPER" -i "$WORK/sea.geojson" -proj $CRS -simplify dp interval=100 -buffer 1km -o "$WORK/by-the-sea.geojson" format=geojson
"$MAPSHAPER" -i "$WORK/powiaty-2180.geojson" -proj $CRS -simplify dp interval=30 keep-shapes -clean -dissolve \
  -clip "$WORK/by-the-sea.geojson" -o "$WORK/shore.geojson" format=geojson
"$MAPSHAPER" -i "$WORK/shore.geojson" "$WORK/sea.geojson" combine-files -proj $CRS 'target=*' \
  -merge-layers 'target=*' force -dissolve -erase "$WORK/counties.geojson" -simplify dp interval=30 \
  -proj wgs84 -o "$ROOT/scripts/prg/morze.geojson" format=geojson geojson-type=FeatureCollection precision=0.0001

# Names of communes only, for the place search (about 0.5 MB, no geometry).
curl -fsS -m 300 -o "$WORK/gminy.gml" \
  "$WFS?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:A03_Granice_gmin&PROPERTYNAME=JPT_KOD_JE,JPT_NAZWA_"
python3 -I "$ROOT/scripts/prg/gminy.py" "$WORK/gminy.gml" "$OUT/powiaty.geojson" >"$OUT/gminy.json"

# rzeki.json and sasiedzi.json follow this outline.
echo "Done. Run scripts/rivers.mjs and scripts/neighbours.mjs in web/ next. Update web/public/geo/ZRODLO.md with today's date if the data changed."
