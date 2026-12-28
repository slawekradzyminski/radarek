# Granice powiatów — pochodzenie i przetworzenie

- **Źródło:** Państwowy Rejestr Granic (PRG), Główny Urząd Geodezji i Kartografii,
  usługa WFS `https://mapy.geoportal.gov.pl/wss/service/PZGIK/PRG/WFS/AdministrativeBoundaries`,
  warstwa `ms:A02_Granice_powiatow` (GML 3.2, EPSG:2180).
- **Data pobrania:** 22 grudnia 2026, 380 jednostek:
  314 powiatów i 66 miast na prawach powiatu.
- **Przetworzenie:** [`scripts/prg/fetch.sh`](../../../scripts/prg/fetch.sh)
  1. `gml_to_geojson.py` — GML → GeoJSON, zamiana kolejności osi (EPSG:2180 w URN podaje
     najpierw northing), pola `teryt` (tekst, zera wiodące zachowane), `name` (nazwa z PRG),
     `label` (nazwa do wyświetlenia), `kind` (`county` lub `city` dla kodów 61–79), `version` (`WERSJA_OD`).
  2. `sea.py` — morze z BDOO 2026 (warstwa `OT_PTWP_A`, „woda morska”), wycięte z powiatów. PRG zalicza do nich wody
     Zatoki Gdańskiej i zalewów, przez co znikał Hel. Wysp mniejszych niż 1 km² nie rysujemy.
  3. mapshaper — wygładzenie granic na lądzie z tolerancją 1,5 km, a linii brzegu i wysp 300 m (wspólna granica
     raz dla obu powiatów), usunięcie zbędnych punktów z dokładnością do 60 m, czyszczenie topologii, reprojekcja do WGS 84, punkt wewnętrzny `lx`/`ly` na licznik alertów
     (powiat tarnowski otacza Tarnów, więc środek ramki leżałby w mieście), dokładność 0,0001°.
  4. `wojewodztwa.geojson` — 16 województw powstałych przez scalenie jednostek po dwóch pierwszych cyfrach TERYT.
- **Gminy:** `gminy.json` to nazwy gmin i kod powiatu, w którym leżą, bez granic. Służą tylko wyszukiwarce.
  Warstwa `ms:A03_Granice_gmin`, pobrana 22 grudnia 2026 (2479 jednostek), przetworzona przez
  [`scripts/prg/gminy.py`](../../../scripts/prg/gminy.py).
- **Warunki:** dane PRG są udostępniane przez GUGiK bezpłatnie. Uproszczone granice służą do
  orientacji na mapie, nie do celów prawnych ani pomiarowych.

# Obszary ostrzeżeń hydrologicznych — `obszary-hydro.json`

- **Źródło:** Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy, plik mapy hydro.imgw.pl
  `https://hydro.imgw.pl/assets/geo/catchments/warningsCatchments.geojson` (wersja z 5 stycznia 2026). Dane zostały przetworzone.
- **Data pobrania:** 22 grudnia 2026, 559 obszarów. Kod obszaru to `kod_zlewni` z API ostrzeżeń.
- **Przetworzenie:** [`web/scripts/hydro-areas.mjs`](../../scripts/hydro-areas.mjs). Zostają kod, nazwa i rodzaj obszaru.
  Kształty są uproszczone do 45% wierzchołków, z dokładnością 0,001°. Powiaty to suma dwóch list: podanej przez IMGW
  i wynikającej z przecięcia z granicami PRG (od 1% powierzchni powiatu lub obszaru). IMGW podaje same nazwy powiatów,
  więc przy powtórzonej nazwie wybieramy najbliższy. Nazwy odległej o ponad 25 km nie używamy (5 przypadków, skrypt je wypisuje).
- **Warunki:** plik nie jest częścią danepubliczne.imgw.pl, a odpowiedź IMGW-PIB z 22 grudnia 2026 dotyczy adresów API z ostrzeżeniami.
  Warunki dla tego pliku nie są potwierdzone.

# Strefy zagrożenia pożarowego lasów — `strefy-pozarowe.json`

- **Źródło:** Bank Danych o Lasach i Instytut Badawczy Leśnictwa, [usługa BDL](https://mapserver.bdl.lasy.gov.pl/ArcGIS/rest/services/WMS_zagrozenie_pozarowe_w_lasach/MapServer/0). Dane zostały przetworzone.
- **Data pobrania:** 28 grudnia 2026, 60 stref i obszar bez prognozy (`brak`).
- **Przetworzenie:** [`web/scripts/fire-zones.mjs`](../../scripts/fire-zones.mjs). Granice są uproszczone do około 600 m i przycięte do granic powiatów z PRG. Każda strefa ma listę powiatów, w których zajmuje co najmniej 1% powierzchni powiatu lub strefy.
- **Warunki:** [regulamin BDL](https://www.bdl.lasy.gov.pl/portal/regulamin). BDL potwierdził 28 grudnia 2026, że takie wykorzystanie jest z nim zgodne, i zalecił podawać oba źródła.

# Rzeki — `rzeki.json`

- **Źródło:** Baza Danych Obiektów Ogólnogeograficznych (BDOO), Główny Urząd Geodezji i Kartografii, wydanie 2026,
  `https://opendata.geoportal.gov.pl/bdoo/2026/Polska_BDOO.zip`, warstwa `OT_SWRS_L`.
- **Data pobrania:** 22 grudnia 2026.
- **Przetworzenie:** [`web/scripts/rivers.mjs`](../../scripts/rivers.mjs). Odcinki łączymy po identyfikatorze MPHP. Zostają nazwane rzeki,
  które mają w bazie co najmniej 50 km (z ramionami bocznymi), uproszczone do około 400 m. BDOO pomija rzeki na granicy państwa,
  więc odcinki Bugu, Odry i Nysy Łużyckiej uzupełnia linia granicy z PRG. Krótsze rzeki graniczne, np. Olza, mogą mieć przerwy.
- **Warunki:** GUGiK udostępnia BDOO bezpłatnie i do dowolnego wykorzystania. Linie służą do orientacji na mapie.

# Sąsiedzi i Bałtyk — `sasiedzi.json`

- **Źródło:** Natural Earth 1:10 mln, `https://naciscdn.org/naturalearth/10m/cultural/ne_10m_admin_0_countries_pol.zip`
  (wariant z granicami uznawanymi przez Polskę).
- **Data pobrania:** 22 grudnia 2026.
- **Przetworzenie:** [`web/scripts/neighbours.mjs`](../../scripts/neighbours.mjs). Zostaje ląd od wschodniej Anglii po Kaukaz i od Bułgarii po południową Finlandię, wygładzone z tolerancją 1 km, bez wysp mniejszych niż 40 km²,
  i polskie nazwy. Zalewy, które Natural Earth zalicza do jezior (warstwa `ne_10m_lakes`), wycinamy z lądu. Morze to tło mapy. Położenie podpisów ustaliliśmy sami. Polskiego wybrzeża i granic Polski z tego źródła nie rysujemy, bo nasze są z PRG. Obszar Polski i jej wody (`scripts/prg/morze.geojson`, z BDOO i PRG) wycinamy z tego lądu, żeby nie wystawał spod naszego wybrzeża. Cieśninę Pilawską, której w źródle nie ma, dodaliśmy sami; jej szerokość na mapie jest umowna. Granice sąsiadów przedłużamy do najbliższego punktu granicy z PRG.
- **Warunki:** domena publiczna.

# Rejony i obwody Ukrainy — `rejony-ua.json`, `rejony-cale-ua.json`, `obwody-ua.json`

- **Źródło:** OCHA, [Ukraine - Subnational Administrative Boundaries](https://data.humdata.org/dataset/cod-ab-ukr), na podstawie danych przedsiębiorstwa „Kartographia”, wydanie z 11 listopada 2026.
- **Data pobrania:** 23 grudnia 2026, 17 rejonów obwodów wołyńskiego, lwowskiego i zakarpackiego. Obwody całej Ukrainy pobrano 26 grudnia 2026.
- **Przetworzenie:** [`web/scripts/raions.mjs`](../../scripts/raions.mjs). Granice są wygładzone tak jak granice powiatów: 17 rejonów przy Polsce z tolerancją 1,5 km, a rejonów całej Ukrainy 3 km, bo widać je z dwa razy większej odległości. Obwody powstają ze scalenia rejonów. Na mapie całego kraju pomijamy części mniejsze niż 30 km², np. Sławutycz. Czarnobylską strefę wykluczenia, w źródle osobną, dołączamy do rejonu wyszogrodzkiego. Dokładność zapisu to 0,001°. Wysp mniejszych niż 20 km² nie rysujemy. Rejon łączymy z numerem z alerts.in.ua po ukraińskiej nazwie w obwodzie. Polskie nazwy są w [`web/src/model/raions.ts`](../../src/model/raions.ts), zgodne z [wykazami KSNG](https://www.gov.pl/web/ksng/inne-publikacje-ksng) (sprawdzone 27 grudnia 2026). Granicę Polski rysujemy z PRG, nad rejonami.
- **Warunki:** [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/), z podaniem źródła i informacją o zmianach.
