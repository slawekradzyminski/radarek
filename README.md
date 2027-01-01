# Radarek

**Jedna mapa Polski z ostrzeżeniami z różnych źródeł.**

Radarek to niezależny projekt open source. Chcemy, by po wybraniu miejsca na mapie każdy mógł szybko sprawdzić, jakie alerty obowiązują w okolicy, jakiego obszaru dotyczą i do kiedy są ważne.

**Mapa działa na [radarek.pl](https://radarek.pl) z ostrzeżeniami meteorologicznymi i hydrologicznymi IMGW-PIB.** Ostrzeżenia hydrologiczne są wydawane dla zlewni rzek, więc na mapie zaznaczamy obszary IMGW-PIB, a obok nich rzeki i wodowskazy powyżej stanu ostrzegawczego. Mapa zaznacza też stacje GIOŚ, które zmierzyły przekroczenie poziomu informowania lub alarmowego zanieczyszczeń powietrza. Pokazuje też alerty RCB, w tym o zagrożeniu z powietrza, w powiatach wymienionych w komunikacie. Radarek nie zastępuje oficjalnych komunikatów, które publikują m.in. [Rządowe Centrum Bezpieczeństwa](https://www.gov.pl/web/rcb) i [IMGW-PIB](https://meteo.imgw.pl/).

Strona [radarek.pl/syreny](https://radarek.pl/syreny) odpowiada na pytanie „Dlaczego wyją syreny?”: pokazuje zapowiedziane treningi, alerty o zagrożeniu z powietrza i komunikaty wojewodów z Regionalnego Systemu Ostrzegania. Radarek czyta komunikaty i nie wie, czy syrena właśnie wyje.

Strona [radarek.pl/schronienie](https://radarek.pl/schronienie) po wpisaniu adresu pokazuje najbliższe punkty schronienia z rejestru Państwowej Straży Pożarnej, z odległością i dostępnością. Zamiast adresu można użyć lokalizacji urządzenia. Podpowiedzi powstają w przeglądarce z rejestru TERYT (GUS), a adresu szuka państwowa usługa GUGiK, bezpośrednio z przeglądarki. Do strony prowadzą też łatwiejsze adresy, na przykład `/schron`, `/ukrycie` i słowa z literówką ([`web/src/model/aliases.ts`](web/src/model/aliases.ts)).

Strona [radarek.pl/ukraina](https://radarek.pl/ukraina) pokazuje na dużej mapie, gdzie na Ukrainie trwa teraz alarm: w których rejonach, na jakim poziomie i od kiedy. Alerty RCB dla Polski są na mapie głównej i na `/syreny`.

## Co znajdziesz na mapie

Łączymy ostrzeżenia IMGW-PIB, powiadomienia GIOŚ i alerty RCB, w tym o zagrożeniach z powietrza. W sezonie od marca do września mapa pokazuje też stopień zagrożenia pożarowego lasów w strefach IBL, z Banku Danych o Lasach. Docelowo chcemy pokazywać również inne publiczne komunikaty służb.

Jeśli dla wybranego miejsca obowiązują jednocześnie ostrzeżenie przed burzą i alert o zagrożeniu powodziowym, zobaczysz oba. Przy każdym sprawdzisz:

- obszar objęty ostrzeżeniem i czas jego obowiązywania,
- treść komunikatu, nazwę instytucji i link do źródła,
- co się zmieniło od poprzedniej wersji i czy wydawca odwołał alert.

## Jak pokażemy zmiany

W [fikcyjnym przykładzie](examples/history.json) komunikat obejmuje jeden obszar. Aktualizacja dodaje drugi, a odwołanie zamyka zdarzenie. Odbiorca z drugiego obszaru powinien zobaczyć tylko aktualizację i odwołanie. Powtórne wczytanie pliku nie powinno dublować zdarzeń.

Planowany moduł w Rust zachowa oryginał, źródło, identyfikator i chronologię. AI pomoże dopasować nazwy obszarów i opisać różnice. Opis AI będzie wyraźnie oddzielony od tekstu źródłowego. Brak danych nie oznacza odwołania ostrzeżenia.

## Lokalne demo

Demo pokazuje mapę powiatów, wyszukiwarkę, listę i szczegóły alertów na **danych fikcyjnych** pod adresem `?dane=demo`. Bez tego parametru strona pokazuje ostrzeżenia IMGW (opis niżej). Nie łączy się z żadną usługą: granice powiatów są w repozytorium, a dane buduje lokalny program w Rust.

Potrzebne: Rust (cargo) i Node.js 20+.

Strona to React 19 z Vite i Leaflet (`web/src`):

- `app/` — stan strony, adres URL i konfiguracja,
- `components/` — mapa, odpowiedź, lista, karty i historia,
- `hooks/` — odświeżanie danych i dopasowanie do telefonu,
- `model/` — czysta logika z testami Vitest: wybór alertów (`alerts`), odpowiedź na górze strony (`answer`), teksty (`wording`, `format`, `errors`), wyszukiwarka, postarzanie danych według zegara (`ageing`) i porównanie wersji (`wordDiff`).

Gwiazdka przy nazwie powiatu zapamiętuje go w `localStorage` tej przeglądarki, a Radarek otwiera się potem na nim. Zapamiętany wybór zostaje w przeglądarce, ale nazwa miejsca jest też w adresie strony, a ten widzą serwer i statystyki odwiedzin.

„Powiadamiaj mnie” przy powiecie włącza powiadomienia Web Push, także przy zamkniętej stronie. Wtedy powiat trafia na serwer razem z adresem nadanym przez przeglądarkę. Na iPhonie i iPadzie trzeba najpierw dodać Radarka do ekranu początkowego. Service worker ([`web/public/sw.js`](web/public/sw.js)) tylko pokazuje powiadomienia i nie przechowuje stron. Zasady i budowa: [`docs/plan-powiadomienia.md`](docs/plan-powiadomienia.md). Ikony rysuje `node web/scripts/icons.mjs`.

Odwiedziny liczy Cloudflare Web Analytics, bez plików cookie. Skrypt dodaje sam Cloudflare (ustawienie konta, także dla odwiedzających z UE), więc nie ma go w tym repozytorium. Co trafia do statystyk i innych usług, opisuje [radarek.pl/prywatnosc](https://radarek.pl/prywatnosc) ([`web/prywatnosc.html`](web/prywatnosc.html)). Zmień tę stronę razem z każdą zmianą w przetwarzaniu danych odwiedzających.

Strona jest ciemna, gdy system używa trybu ciemnego. Przycisk w nagłówku zmienia to dla tej przeglądarki (też w `localStorage`), a powrót do trybu systemu znów za nim podąża. Kolory obu trybów, także na mapie, są zmiennymi na początku `web/src/style.css`.

Backend (adapter w Rust, Worker, skrypt `dane`) zapisuje błędy po angielsku ze stałym kodem, np. `http: HTTP 500` albo `stale_response: …`. Strona pokazuje wyłącznie polskie komunikaty przypisane do kodów ([`web/src/model/errors.ts`](web/src/model/errors.ts)).

```bash
cd web && npm install
```

```bash
npm --prefix web run dev
```

Demo działa pod adresem http://127.0.0.1:5173/?dane=demo. Polecenie najpierw uruchamia importer, który z [`examples/history.json`](examples/history.json) i scenariusza [`examples/demo/scenario.json`](examples/demo/scenario.json) zapisuje `web/public/data/demo.json`.

Zegar demo nad mapą przełącza stan z 1 stycznia 2026. Strona pokazuje wyłącznie czas polski. Scenariusz i testy Rust zapisują czas w UTC:

| Czas polski | UTC | Co widać |
|---|---|---|
| 11:00 | 10:00 | test-1 obejmuje tylko obszar A (powiat tarnowski). Niezależne test-2 (RCB) obejmuje powiaty tarnowski i bocheński. |
| 11:30 | 10:30 | test-1 rozszerzone o obszar B (powiat krakowski). W powiecie tarnowskim dwie karty. |
| 12:00 | 11:00 | test-1 odwołane. test-2 nadal obowiązuje. |
| 12:30 | 11:30 | Źródło RCB zwróciło HTTP 500. Mapa i karty pokazują ostatni poprawny stan z oznaczeniem, że dane są nieaktualne. |

Link do powiatu w demo ma postać `?dane=demo&powiat=1216&czas=2026-01-01T10:30:00Z`. Stan w wybranej chwili można też wypisać w terminalu:

```bash
cargo run -q -p radarek-importer -- --scenario examples/demo/scenario.json --at 2026-01-01T10:30:00Z
```

### Testy

Wszystkie testy (Rust, Clippy, Vitest, Playwright na telefonie i desktopie) jednym poleceniem, ok. minuty:

```bash
npm --prefix web run check
```

Pojedynczo:

```bash
cargo test
```

```bash
npm --prefix web test
```

```bash
npm --prefix web run build
```

```bash
npm --prefix web run test:e2e
```

Testy Rust sprawdzają przebieg zegara, historię widoczną z obszaru B, ponowny import bez duplikatów, konflikt rewizji, nieaktualne źródło, uszkodzony JSON (poprzedni plik wynikowy zostaje) i dopasowanie nazw z [`examples/demo/area-names.json`](examples/demo/area-names.json). Testy strony sprawdzają wyszukiwarkę, karty dla powiatu i filtry. Zasady stanu alertu i źródła są w Rust i na stronie, więc obie strony sprawdzają te same przypadki z [`examples/zasady/stan.json`](examples/zasady/stan.json). Testy E2E (Playwright, Chromium 1260) uruchamiają na localhoście build produkcyjny z podstawionymi danymi. Każdy test idzie raz, w widoku 1440 × 900. Test z tagiem `@phone` idzie też w widoku 390 × 844, a z `@phone-only` tylko tam; tag dostaje test, którego wynik może zależeć od układu telefonu albo dotyku. Sprawdzają: przebieg zegara, komunikat o alertach ukrytych przez filtr, synchronizację wyszukiwarki z wyborem oraz otwieranie panelu na telefonie kliknięciem, dotykiem, przeciągnięciem i klawiaturą.

To, czy kolumna z kartami nie zasłania Polski na mapie, a przycisk „Alarmy na Ukrainie” żadnego powiatu, testy sprawdzają też w oknach 768 × 1024, 1024 × 768 i 1920 × 900.

### Zmiany w wyglądzie

- Po każdej zmianie UI obejrzyj i oceń rendery zmienionych widoków w 390 × 844, 768 × 1024, 1024 × 768 i 1440 × 900. Zielone testy tego nie zastępują. Nic nie może zasłaniać Polski na starcie, ucinać tekstu ani wychodzić poza ekran.
- Używaj istniejących tokenów (zmiennych CSS) z początku [`web/src/style.css`](web/src/style.css), w obu trybach kolorów. Nowy token dodaj tylko wtedy, gdy żaden obecny nie pasuje, od razu dla trybu jasnego i ciemnego.

### Granice powiatów

Uproszczone granice PRG (GUGiK) leżą w `web/public/geo/`. Pochodzenie, datę i sposób przetworzenia opisuje [`ZRODLO.md`](web/public/geo/ZRODLO.md). Odświeżenie: `scripts/prg/fetch.sh` (pobiera ok. 60 MB z usługi WFS i ok. 130 MB z BDOO, z którego bierzemy linię brzegową).

### Rzeki i obszary ostrzeżeń hydrologicznych

`rzeki.json` (BDOO, GUGiK), `obszary-hydro.json` (IMGW-PIB) i tło `sasiedzi.json` (Natural Earth) leżą obok granic i są opisane w tym samym pliku. Odświeżenie: `npm --prefix web run rzeki` (pobiera ok. 130 MB), `npm --prefix web run obszary-hydro`, `npm --prefix web run strefy-pozarowe` (strefy pożarowe z BDL) i `npm --prefix web run sasiedzi`.

### Rejony Ukrainy

`npm --prefix web run grafika` rysuje `web/public/og.png`, obrazek widoczny przy udostępnionym linku. Celowo nie ma na nim żadnych ostrzeżeń.

`rejony-ua.json` to granice 17 rejonów przy Polsce (od 28.12.2026 nieużywane na mapie), `rejony-cale-ua.json` to wszystkie rejony Ukrainy, a `obwody-ua.json` wszystkie obwody, z danych OCHA (CC BY 3.0 IGO). Odświeżenie: `npm --prefix web run rejony-ua` (pobiera ok. 67 MB).

## Alarmy na Ukrainie

Warstwa mapy z danymi [alerts.in.ua](https://alerts.in.ua/), rozwijana w kolumnie obok mapy albo przyciskiem na mapie, a na telefonie przełącznikiem „Polska | Ukraina” nad mapą. Zwinięty wiersz i przełącznik od razu mówią, w ilu obwodach trwa alarm i czy trwa przy Polsce. Rozwinięta jest zawsze jedna z kart, Polska albo Ukraina, a zwinięta Polska nadal pokazuje obowiązujący alert RCB. Pokazuje całą Ukrainę z podziałem na obwody oraz przybliżone pozycje dronów i rakiet z [NEPTUN](https://neptun.in.ua/) ([zasady](docs/przetwarzanie-danych.md#drony-i-rakiety-nad-ukrainą)), które nie wymagają tokena. Zasady alarmów: [`docs/przetwarzanie-danych.md`](docs/przetwarzanie-danych.md#alarmy-na-ukrainie). Token jest sekretem Workera `ALERTS_IN_UA_TOKEN` i trzeba go dodać przed wdrożeniem. Lokalnie `vite preview` czyta go z pliku `web/.env`, który jest poza repozytorium. Plik dla `npm run dev` tworzy, z tokenem w zmiennej środowiskowej:

```bash
node web/scripts/ukraine-read.mjs data/ukraina/alarmy.json
```

Oryginały alertów z innych krajów, jeśli źródło je podało, są w KV pod kluczem `ukraina/spoza-ukrainy`.

## Ostrzeżenia IMGW meteo i hydro

https://radarek.pl pokazuje [ostrzeżenia meteorologiczne](https://danepubliczne.imgw.pl/api/data/warningsmeteo) i [hydrologiczne](https://danepubliczne.imgw.pl/api/data/warningshydro) IMGW-PIB. Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone. Sposób przetwarzania opisuje [`docs/przetwarzanie-danych.md`](docs/przetwarzanie-danych.md).

### Wdrożenie

Strona to Worker Cloudflare: pliki statyczne z buildu Vite oraz kod z [`web/worker/index.ts`](web/worker/index.ts). Co 10 minut cron czyta listy IMGW, a dwa razy na godzinę także listę GIOŚ. Adapter w Rust, skompilowany do WebAssembly ([`wasm/`](wasm/)), przetwarza odpowiedź, a Worker zapisuje stan i plik dla strony w KV. Strona czyta ten plik pod `/data/imgw.json`, a 14-dniową historię pod `/data/history.json`. Komunikaty wojewodów o syrenach są osobno pod `/data/syreny.json`, stany wody pod `/data/wodowskazy.json`, a zagrożenie pożarowe lasów pod `/data/pozary.json`. Drugi cron co minutę czyta alarmy na Ukrainie i zapisuje je pod `/data/alarmy-ua.json`, a także alerty RCB i ich kopie w RSO. Gdy alert się zmienił, od razu powstaje nowy plik dla strony. Konfiguracja: [`web/cloudflare.config.ts`](web/cloudflare.config.ts). Adresy: radarek.pl, www.radarek.pl i https://radarek-demo.slawomir-radzyminski.workers.dev. Strefa radarek.pl jest w Cloudflare (serwery nazw `adele.ns.cloudflare.com` i `damian.ns.cloudflare.com`). Poczta zostaje w OVH: rekordy MX i SPF są przepisane do strefy ręcznie.

Wdrożenie wymaga `cf auth login` oraz rustup. Wersję Rust i cel `wasm32-unknown-unknown` podaje [`rust-toolchain.toml`](rust-toolchain.toml):

```bash
rustup toolchain install
```

```bash
npm --prefix web run deploy
```

Przed wysłaniem [`keep-assets.mjs`](web/scripts/keep-assets.mjs) pobiera z radarek.pl pliki trzech poprzednich wydań i dokłada je do nowych. Przez chwilę po wdrożeniu Cloudflare może jeszcze podawać starą stronę, a bez jej plików byłaby pusta.

Działa to też w drugą stronę: nowa strona mogłaby trafić na serwer, który nie ma jeszcze jej plików, i ładować się po kilka razy. Dlatego [`deploy.mjs`](web/scripts/deploy.mjs) wysyła zmianę w dwóch krokach: najpierw nowe pliki z dotychczasowymi stronami, a gdy przez minutę wszystkie pliki się pobierają, nowe strony. Gdy pliki nie dotrą w 5 minut, wdrożenie się zatrzymuje, a serwis zostaje przy dotychczasowych stronach. Kod Workera zmienia się już w pierwszym kroku, więc musi obsłużyć też poprzednią wersję stron. Wdrażaj tym poleceniem, a nie samym `cf deploy`.

Pliki z `/assets/` mają w nazwie skrót treści, więc przeglądarka trzyma je na stałe ([`_headers`](web/public/_headers)) i przy odświeżeniu o nie nie pyta. Brakującego pliku nie zapamiętuje. Gdy połączenie milczy, na przykład po uśpieniu karty, strona po 5 sekundach pokazuje komunikat zamiast bieli, a po 15 ładuje się ponownie, najwyżej dwa razy, potem co minutę, gdy serwer odpowiada.

Strona może być otwarta cały dzień ([`mount.tsx`](web/src/app/mount.tsx)). Po błędzie rysowania pokazuje komunikat i sama się wczytuje. Nową wersję pobiera, gdy przez pół godziny nikt jej nie używa. `/schronienie` tego nie robi, żeby nie zgubić wpisanego adresu.

Powiadomienia potrzebują kolejki `radarek-powiadomienia`, tabel w D1 i klucza VAPID. Nowe tabele z `web/migrations` dodaje się przed wdrożeniem kodu, który ich używa (w katalogu `web`):

```bash
npx cf d1 migrations apply 54bc13a2-09c1-43ba-acf1-e35cf4054805 --dir migrations
```

Klucz tworzy się raz, przed pierwszym wdrożeniem. Zmiana klucza kończy wszystkie subskrypcje, więc kopię z `web/.env.vapid` trzeba przenieść do menedżera haseł, a plik usunąć:

```bash
node web/scripts/push-key.mjs
```

`npx --prefix web vite preview --port 4174` uruchamia build w lokalnym środowisku Workers (cron: patrz niżej).

Po wdrożeniu krótkie sprawdzenie serwisu. Czeka, aż zbudowana tu wersja się rozejdzie, i otwiera cztery strony z prawdziwymi danymi. Pełne testy E2E działają tylko lokalnie i w GitHub Actions.

```bash
npm --prefix web run test:live
```

### Kontrola

- [`check.yml`](.github/workflows/check.yml) uruchamia te same testy co `npm --prefix web run check` po każdym wypchnięciu zmian. Niczego nie wdraża.
- [`production.yml`](.github/workflows/production.yml) co godzinę sprawdza, czy radarek.pl ma świeże dane z każdego źródła. Lokalnie: `node web/scripts/check-production.mjs`.

### Wycofanie błędnej wersji danych

To wycofuje dane, nie kod. Wersje kodu od etapu 5.1 pomijają nieznane pola stanu, więc można je cofać. Wersje sprzed GIOŚ odrzucą obecny stan i przestaną zapisywać dane, także IMGW.

Po każdym udanym odczycie Worker zapisuje w KV kopię stanu i pliku strony na 48 godzin. Polecenia używają `cf kv` i Twojego logowania do Cloudflare. Strona nie ma panelu administracyjnego.

```bash
npm --prefix web run dane -- list
```

```bash
npm --prefix web run dane -- rollback 2026-12-21T18:20:24.985Z --reason "błędny podział obszarów"
```

```bash
npm --prefix web run dane -- resume
```

`list` pokazuje zapisane wersje z liczbą obowiązujących ostrzeżeń i zmian. `rollback` przyjmuje tylko wersje z udanych odczytów. Wstrzymuje cron, czeka 100 s (60 s na dotarcie wstrzymania do wszystkich lokalizacji KV i 30 s na zakończenie cyklu, który mógł go nie widzieć) i przywraca wybraną wersję. Z 14-dniowej historii usuwa alerty zapisane po tej wersji. `status` pokazuje, czy cron jest wstrzymany, czy wycofanie zostało dokończone i czy plik strony zgadza się z przywróconą wersją. `resume` wznawia cron najwcześniej 70 s po przywróceniu, gdy przywrócony stan dotarł już wszędzie. Kod Workera wycofuje się osobno, przez wersje w Cloudflare.

Z `--local` polecenia działają na lokalnym KV z `vite preview`. Lokalny cron uruchamia:

```bash
curl -X POST -H 'content-type: application/json' -d '{"cron":"*/10 * * * *"}' 'http://127.0.0.1:4174/cdn-cgi/local/explorer/api/local/scheduled?worker=radarek-demo'
```

### Adapter lokalnie

Program `read-sources` robi to samo z linii poleceń. Zapisuje stan w `data/imgw/state.json`, a plik dla strony w `data/imgw/view.json`. Katalog `data/` jest poza repozytorium.

```bash
cargo run -q -p radarek-importer --bin read-sources -- --state data/imgw/state.json --boundaries web/public/geo/powiaty.geojson --out data/imgw/view.json --fetch imgw-meteo --fetch imgw-hydro --fetch gios-air
```

Serwer deweloperski (`npm --prefix web run dev`) podaje ten plik pod `/data/imgw.json`, więc http://127.0.0.1:5173 pokazuje lokalny odczyt. Zamiast `--fetch` można podać zapisaną odpowiedź (`--file imgw-meteo=examples/imgw/02-aktualizacja.json`) albo nieudane sprawdzenie (`--fail "imgw-hydro=http: HTTP 500"`), a `--at` ustala czas sprawdzenia. GIOŚ pozwala na dwa odczyty na godzinę. RCB to lista i artykuły, więc najpierw zapisz je przez `node web/scripts/rcb-read.mjs data/imgw/rcb.json`, a potem podaj `--file rcb-alert=data/imgw/rcb.json`. Stany wody zapisuje `node web/scripts/gauges-read.mjs data/imgw/wodowskazy.json`.

Nowe źródło to moduł adaptera, wpis w [`importer/src/sources.rs`](importer/src/sources.rs) i w [`web/worker/feed.ts`](web/worker/feed.ts). Test pilnuje, żeby oba spisy były zgodne.

Zasady adaptera:

- **Czas.** IMGW podaje czasy polskie bez strefy. Wskazuje na to odczyt z 21.12.2026: identyfikator zawiera 10:38 UTC, a pole `opublikowano` ma wartość 11:38. Adapter przelicza czas według reguły zmiany czasu w UE.
- **Wersje.** IMGW nie numeruje wersji. Nowa wersja powstaje tylko wtedy, gdy zmieni się treść, stopień, termin lub zbiór kodów TERYT danego `id`. Ta sama odpowiedź pobrana ponownie nic nie dodaje, także wtedy, gdy IMGW poda te same kody w innej kolejności.
- **Obszary.** Kody TERYT są sprawdzane z granicami PRG. Kod spoza PRG jest raportowany jako nieprzypisany, nigdy zgadywany.
- **Odrzucanie odpowiedzi.** Odpowiedź jest odrzucana w całości i zapisywana jako nieudane sprawdzenie, gdy: zwróci HTTP 500, minie limit czasu (20 s), JSON jest uszkodzony, kod nie jest czterocyfrowym TERYT, odpowiedź jest starsza niż znana wersja albo czas publikacji wypada po czasie sprawdzenia. Strona pokazuje wtedy ostatni poprawny zestaw, a po 90 minutach bez udanego odczytu oznacza go jako nieaktualny.
- **Hydro.** Adapter [`importer/src/imgw_hydro.rs`](importer/src/imgw_hydro.rs) korzysta z tych samych reguł wersji, znikania i odrzucania co meteo, ale każde źródło ma własne sprawdzenia i status. Ostrzeżenie rozpoznaje po numerze i biurze prognoz, bo feed nie ma `id`. Obszarem jest województwo z opisem zlewni, a kody zlewni trafiają na stronę w polu `parts`. Data `9999-12-31` oznacza „do odwołania”.
- **Znikające ostrzeżenia.** Ostrzeżenie, które znika z listy przed końcem terminu, znika też z mapy i listy na stronie, a w historii dostaje dopisek „Wydawca już tego nie podaje”. To nie jest ani odwołanie, ani upływ terminu. Ostrzeżenie, które znika po terminie, po prostu wygasa. Poprawna pusta lista to inny przypadek niż brak danych.

Testy na fikcyjnych odpowiedziach w kształcie API są w [`importer/tests/imgw.rs`](importer/tests/imgw.rs) i [`importer/tests/imgw_hydro.rs`](importer/tests/imgw_hydro.rs), a same odpowiedzi w [`examples/imgw/`](examples/imgw/) i [`examples/imgw-hydro/`](examples/imgw-hydro/).

## Jakość powietrza GIOŚ

Źródło danych: GIOŚ - EKOINFONET, licencja [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.pl). Pokazujemy wybrane pola, a dane są przetworzone.

- Worker czyta [listę powiadomień](https://api.gios.gov.pl/pjp-api/v1/rest/levels/getWarnings) w cyklach o pełnej godzinie i o wpół do, bo regulamin pozwala na dwa odczyty na godzinę.
- Adapter [`importer/src/gios.rs`](importer/src/gios.rs) łączy stację z powiatem według [`importer/data/gios-stations.json`](importer/data/gios-stations.json). Spis powstaje z listy stacji GIOŚ (CC BY 4.0). Nowa stacja spoza spisu jest pokazywana bez powiatu i bez znacznika na mapie.
- Powiadomienie opisuje pomiar z jednej stacji, więc nie koloruje powiatu i nie liczy się jako obowiązujący alert. Jest najnowsze do następnego pomiaru z tej stacji, najwyżej 27 godzin od publikacji i 48 godzin po pomiarze. To nasza zasada, bo GIOŚ nie podaje końca.

Odświeżenie spisu stacji:

```bash
python3 -I scripts/gios/stations.py
```

Testy na fikcyjnych odpowiedziach ([`examples/gios/`](examples/gios/)) są w [`importer/tests/gios.rs`](importer/tests/gios.rs).

Ocena pozostałych źródeł, m.in. pożarów lasów i zagrożeń z powietrza: [`docs/zrodla-etap-5.md`](docs/zrodla-etap-5.md). Porzucona próba strony o wodzie: [`docs/proba-woda.md`](docs/proba-woda.md).

## Źródła do sprawdzenia

- [Ostrzeżenia IMGW](https://api.dane.gov.pl/1.4/datasets/919) i [archiwum](https://api.dane.gov.pl/1.4/datasets/922)
- [Alert RCB](https://www.gov.pl/web/rcb/alert-rcb---najwazniejsze-pytania-i-odpowiedzi)
- [Dokumentacja alerts.in.ua](https://devs.alerts.in.ua/)
- [Dokumentacja NEPTUN](https://neptun.in.ua/developers) i [regulamin API](https://neptun.in.ua/api-terms)

Przed integracją trzeba ustalić warunki wykorzystania każdego źródła. Przykłady komunikatów w repozytorium są syntetyczne. Dane IMGW są pobierane tylko przez Worker i nie trafiają do repozytorium. Tokeny i dane lokalne przechowuj poza repozytorium.

## Licencja

Kod projektu jest udostępniany na licencji [Apache 2.0](LICENSE). Dane zewnętrzne podlegają warunkom swoich dostawców.

Nagrania sygnałów w [`web/public/audio/`](web/public/audio/) pochodzą z [MSWiA](https://www.gov.pl/web/mswia/alarmowanie-i-ostrzeganie) i nie są objęte Apache 2.0. Obowiązuje je [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/deed.pl): bez użycia komercyjnego i bez zmian.

Punkty schronienia w [`web/public/schronienie/`](web/public/schronienie/) pochodzą ze zbioru [„Punkty schronienia w Polsce”](https://dane.gov.pl/pl/dataset/28058) Komendy Głównej PSP i nie są objęte Apache 2.0. Obowiązuje je [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.pl). Dane przetworzyliśmy.

PSP odnawia zbiór co tydzień. Naszą kopię odświeża polecenie poniżej, a na radarek.pl trafia ona z kolejnym wdrożeniem:

```bash
npm --prefix web run schronienie
```

Nazwy miejscowości i ulic w [`web/public/adresy/`](web/public/adresy/) pochodzą z rejestru [TERYT](https://eteryt.stat.gov.pl/) GUS i też nie są objęte Apache 2.0. Dane przetworzyliśmy. Odświeża je:

```bash
npm --prefix web run adresy
```
