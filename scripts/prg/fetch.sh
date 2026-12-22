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

# 1.5% of vertices (weighted Visvalingam) keeps county shapes recognisable at
# zoom 6–10 while the file stays near 700 kB (about 185 kB gzipped).
"$MAPSHAPER" -i "$WORK/powiaty-2180.geojson" \
  -erase "$WORK/sea-2180.geojson" \
  -proj wgs84 init=EPSG:2180 \
  -filter-islands min-area=1km2 \
  -simplify 1.5% weighted keep-shapes \
  -clean \
  -each 'lx = +this.innerX.toFixed(4), ly = +this.innerY.toFixed(4)' \
  -o "$OUT/powiaty.geojson" precision=0.0001 \
  -each 'woj = teryt.slice(0, 2)' \
  -filter-fields woj \
  -dissolve woj \
  -o "$OUT/wojewodztwa.geojson" precision=0.0001

# Names of communes only, for the place search (about 0.5 MB, no geometry).
curl -fsS -m 300 -o "$WORK/gminy.gml" \
  "$WFS?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=ms:A03_Granice_gmin&PROPERTYNAME=JPT_KOD_JE,JPT_NAZWA_"
python3 -I "$ROOT/scripts/prg/gminy.py" "$WORK/gminy.gml" "$OUT/powiaty.geojson" >"$OUT/gminy.json"

echo "Done. Update web/public/geo/ZRODLO.md with today's date if the data changed."
