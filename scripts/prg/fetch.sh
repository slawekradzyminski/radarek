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
# Needs curl, python3 and the web/ dev dependencies (npm install in web/).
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

# 1.5% of vertices (weighted Visvalingam) keeps county shapes recognisable at
# zoom 6–10 while the file stays under 700 kB (about 175 kB gzipped).
"$MAPSHAPER" -i "$WORK/powiaty-2180.geojson" \
  -proj wgs84 init=EPSG:2180 \
  -simplify 1.5% weighted keep-shapes \
  -clean \
  -each 'lx = +this.innerX.toFixed(4), ly = +this.innerY.toFixed(4)' \
  -o "$OUT/powiaty.geojson" precision=0.0001 \
  -each 'woj = teryt.slice(0, 2)' \
  -filter-fields woj \
  -dissolve woj \
  -o "$OUT/wojewodztwa.geojson" precision=0.0001

echo "Done. Update web/public/geo/ZRODLO.md with today's date if the data changed."
