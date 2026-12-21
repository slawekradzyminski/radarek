# Radarek

**Jedna mapa Polski z ostrzeżeniami z różnych źródeł.**

Radarek to niezależny projekt open source. Chcemy, by po wybraniu miejsca na mapie każdy mógł szybko sprawdzić, jakie alerty obowiązują w okolicy, jakiego obszaru dotyczą i do kiedy są ważne.

**Mapa jest w przygotowaniu.** Radarek nie wyświetla jeszcze bieżących ostrzeżeń. Oficjalne komunikaty publikuje m.in. [Rządowe Centrum Bezpieczeństwa](https://www.gov.pl/web/rcb).

## Co znajdziesz na mapie

Na początek planujemy połączyć komunikaty Alert RCB z ostrzeżeniami meteorologicznymi i hydrologicznymi IMGW-PIB. Docelowo chcemy pokazywać również ostrzeżenia o pożarach, zagrożeniach z powietrza i inne publiczne komunikaty służb.

Jeśli dla wybranego miejsca obowiązują jednocześnie ostrzeżenie przed burzą i alert o zagrożeniu powodziowym, zobaczysz oba. Przy każdym sprawdzisz:

- obszar objęty ostrzeżeniem i czas jego obowiązywania,
- treść komunikatu, nazwę instytucji i link do źródła,
- co się zmieniło od poprzedniej wersji i czy wydawca odwołał alert.

## Jak pokażemy zmiany

W [fikcyjnym przykładzie](examples/history.json) komunikat obejmuje jeden obszar. Aktualizacja dodaje drugi, a odwołanie zamyka zdarzenie. Odbiorca z drugiego obszaru powinien zobaczyć tylko aktualizację i odwołanie. Powtórne wczytanie pliku nie powinno dublować zdarzeń.

Planowany moduł w Rust zachowa oryginał, źródło, identyfikator i chronologię. AI pomoże dopasować nazwy obszarów i opisać różnice. Opis AI będzie wyraźnie oddzielony od tekstu źródłowego. Brak danych nie oznacza odwołania ostrzeżenia.

## Lokalne demo

Demo pokazuje mapę powiatów, wyszukiwarkę, listę i szczegóły alertów na **danych fikcyjnych**. Nie łączy się z żadną usługą: granice powiatów są w repozytorium, a dane buduje lokalny program w Rust.

Potrzebne: Rust (cargo) i Node.js 20+.

```bash
cd web && npm install
```

```bash
npm --prefix web run dev
```

Strona działa pod adresem http://127.0.0.1:5173. Polecenie najpierw uruchamia importer, który z [`examples/history.json`](examples/history.json) i scenariusza [`examples/demo/scenario.json`](examples/demo/scenario.json) zapisuje `web/public/data/demo.json`.

Zegar demo na dole mapy przełącza stan z 1 stycznia 2026 (czas polski, w nawiasie UTC):

| UTC | Co widać |
|---|---|
| 10:00 | test-1 obejmuje tylko obszar A (powiat tarnowski). Niezależne test-2 (RCB) obejmuje powiaty tarnowski i bocheński. |
| 10:30 | test-1 rozszerzone o obszar B (powiat krakowski). W powiecie tarnowskim dwie karty. |
| 11:00 | test-1 odwołane. test-2 nadal obowiązuje. |
| 11:30 | Źródło RCB zwróciło HTTP 500. Mapa i karty pokazują ostatni poprawny stan z oznaczeniem, że dane są nieaktualne. |

Link do powiatu ma postać `?powiat=1216&czas=2026-01-01T10:30:00Z`. Stan w wybranej chwili można też wypisać w terminalu:

```bash
cargo run -q -p radarek-importer -- --scenario examples/demo/scenario.json --at 2026-01-01T10:30:00Z
```

### Testy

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

Testy Rust sprawdzają przebieg zegara, historię widoczną z obszaru B, ponowny import bez duplikatów, konflikt rewizji, nieaktualne źródło, uszkodzony JSON (poprzedni plik wynikowy zostaje) i dopasowanie nazw z [`examples/demo/area-names.json`](examples/demo/area-names.json). Testy strony sprawdzają wyszukiwarkę, karty dla powiatu i filtry. Testy E2E (Playwright, Chromium 1254) uruchamiają build produkcyjny w widoku 1440 × 900 i 390 × 844: przebieg zegara, komunikat o alertach ukrytych przez filtr, synchronizację wyszukiwarki z wyborem oraz otwieranie panelu na telefonie kliknięciem, dotykiem, przeciągnięciem i klawiaturą.

### Granice powiatów

Uproszczone granice PRG (GUGiK) leżą w `web/public/geo/`. Pochodzenie, datę i sposób przetworzenia opisuje [`ZRODLO.md`](web/public/geo/ZRODLO.md). Odświeżenie: `scripts/prg/fetch.sh` (pobiera ok. 60 MB z usługi WFS).

### Publiczne demo

Demo działa jako Worker Cloudflare z samymi plikami statycznymi, pod adresami radarek.pl, www.radarek.pl i `*.workers.dev`. Strefa radarek.pl jest w Cloudflare (serwery nazw `adele.ns.cloudflare.com` i `damian.ns.cloudflare.com`). Poczta zostaje w OVH: rekordy MX i SPF są przepisane do strefy ręcznie. Konfiguracja: [`web/cloudflare.config.ts`](web/cloudflare.config.ts). Wdrożenie (wymaga `cf auth login`):

```bash
cd web && npm run build && npx cf deploy ./dist
```

Adres: https://radarek-demo.slawomir-radzyminski.workers.dev. Te same testy E2E można uruchomić na wdrożonej wersji:

```bash
E2E_BASE_URL=https://radarek-demo.slawomir-radzyminski.workers.dev npm --prefix web run test:e2e
```

## Adapter IMGW meteo (etap 2)

Program `imgw-meteo` czyta [listę ostrzeżeń meteorologicznych IMGW-PIB](https://danepubliczne.imgw.pl/api/data/warningsmeteo), zapisuje własny stan w `data/imgw/state.json` i buduje plik dla strony w `data/imgw/view.json`. Katalog `data/` jest poza repozytorium. Dane IMGW nie trafiają do buildu ani do wdrożenia, dopóki IMGW nie potwierdzi warunków ich wykorzystania.

```bash
cargo run -q -p radarek-importer --bin imgw-meteo -- --state data/imgw/state.json --boundaries web/public/geo/powiaty.geojson --out data/imgw/view.json --fetch
```

Podgląd: `npm --prefix web run dev`, potem http://127.0.0.1:5173/?dane=imgw. Zamiast `--fetch` można podać zapisaną odpowiedź (`--file examples/imgw/02-aktualizacja.json`) albo nieudane sprawdzenie (`--fail "HTTP 500"`), a `--at` ustala czas sprawdzenia.

Zasady adaptera:

- **Czas.** IMGW podaje czasy polskie bez strefy. Wskazuje na to odczyt z 21.12.2026: identyfikator zawiera 10:38 UTC, a pole `opublikowano` ma wartość 11:38. Adapter przelicza czas według reguły zmiany czasu w UE.
- **Wersje.** IMGW nie numeruje wersji. Nowa wersja powstaje tylko wtedy, gdy zmieni się treść, stopień, termin lub lista kodów TERYT danego `id`. Ta sama odpowiedź pobrana ponownie nic nie dodaje.
- **Obszary.** Kody TERYT są sprawdzane z granicami PRG. Kod spoza PRG jest raportowany jako nieprzypisany, nigdy zgadywany.
- **Odrzucanie odpowiedzi.** Odpowiedź jest odrzucana w całości i zapisywana jako nieudane sprawdzenie, gdy: zwróci HTTP 500, minie limit czasu (20 s), JSON jest uszkodzony, kod nie jest czterocyfrowym TERYT, odpowiedź jest starsza niż znana wersja albo czas publikacji wypada po czasie sprawdzenia. Strona pokazuje wtedy ostatni poprawny zestaw, a po 90 minutach bez udanego odczytu oznacza go jako nieaktualny.
- **Znikające ostrzeżenia.** Ostrzeżenie, które znika z listy przed końcem terminu, dostaje stan „zniknęło z listy wydawcy”. To nie jest ani odwołanie, ani upływ terminu. Ostrzeżenie, które znika po terminie, po prostu wygasa. Poprawna pusta lista to inny przypadek niż brak danych.

Testy na fikcyjnych odpowiedziach w kształcie API są w [`importer/tests/imgw.rs`](importer/tests/imgw.rs), a same odpowiedzi w [`examples/imgw/`](examples/imgw/).

## Źródła do sprawdzenia

- [Ostrzeżenia IMGW](https://api.dane.gov.pl/1.4/datasets/919) i [archiwum](https://api.dane.gov.pl/1.4/datasets/922)
- [Alert RCB](https://www.gov.pl/web/rcb/alert-rcb---najwazniejsze-pytania-i-odpowiedzi)
- [Dokumentacja alerts.in.ua](https://devs.alerts.in.ua/)

Przed integracją trzeba ustalić warunki wykorzystania każdego źródła. Repozytorium zawiera wyłącznie przykłady syntetyczne. Tokeny i dane lokalne przechowuj poza repozytorium.

## Licencja

Kod projektu jest udostępniany na licencji [Apache 2.0](LICENSE). Dane zewnętrzne podlegają warunkom swoich dostawców.
