# Granice powiatów — pochodzenie i przetworzenie

- **Źródło:** Państwowy Rejestr Granic (PRG), Główny Urząd Geodezji i Kartografii,
  usługa WFS `https://mapy.geoportal.gov.pl/wss/service/PZGIK/PRG/WFS/AdministrativeBoundaries`,
  warstwa `ms:A02_Granice_powiatow` (GML 3.2, EPSG:2180).
- **Data pobrania:** 21 grudnia 2026 (znacznik usługi `2026-12-21T16:49:52`), 380 jednostek:
  314 powiatów i 66 miast na prawach powiatu.
- **Przetworzenie:** [`scripts/prg/fetch.sh`](../../../scripts/prg/fetch.sh)
  1. `gml_to_geojson.py` — GML → GeoJSON, zamiana kolejności osi (EPSG:2180 w URN podaje
     najpierw northing), pola `teryt` (tekst, zera wiodące zachowane), `name` (nazwa z PRG),
     `label` (nazwa do wyświetlenia), `kind` (`county` lub `city` dla kodów 61–79), `version` (`WERSJA_OD`).
  2. mapshaper — reprojekcja do WGS 84, uproszczenie Visvalingama (ważone) do 1,5% wierzchołków
     z zachowaniem kształtów, czyszczenie topologii, punkt wewnętrzny `lx`/`ly` na licznik alertów
     (powiat tarnowski otacza Tarnów, więc środek ramki leżałby w mieście), dokładność 0,0001°.
  3. `wojewodztwa.geojson` — 16 województw powstałych przez scalenie jednostek po dwóch pierwszych cyfrach TERYT.
- **Gminy:** `gminy.json` to nazwy gmin i kod powiatu, w którym leżą, bez granic. Służą tylko wyszukiwarce.
  Warstwa `ms:A03_Granice_gmin`, pobrana 22 grudnia 2026 (2479 jednostek), przetworzona przez
  [`scripts/prg/gminy.py`](../../../scripts/prg/gminy.py).
- **Warunki:** dane PRG są udostępniane przez GUGiK bezpłatnie. Uproszczone granice służą do
  orientacji na mapie, nie do celów prawnych ani pomiarowych.
