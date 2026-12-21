# Jak Radarek przetwarza dane IMGW-PIB

Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.

Radarek pokazuje na [radarek.pl](https://radarek.pl) ostrzeżenia meteorologiczne opublikowane przez IMGW-PIB w [publicznym API](https://danepubliczne.imgw.pl/api/data/warningsmeteo). Serwis nie zastępuje komunikatów IMGW-PIB ani służb. Brak ostrzeżenia na mapie nie oznacza braku zagrożenia.

## Pobieranie

Worker Cloudflare co 10 minut wysyła jedno zapytanie do `https://danepubliczne.imgw.pl/api/data/warningsmeteo`, wspólne dla wszystkich odwiedzających. Przeglądarki nie łączą się z IMGW. Odpowiedź, która nie przyjdzie w ciągu 20 sekund, liczy się jako nieudany odczyt. Kod: [`web/worker/index.ts`](../web/worker/index.ts).

## Co pokazujemy bez zmian

Pola `nazwa_zdarzenia`, `stopien`, `prawdopodobienstwo`, `tresc`, `biuro` i `komentarz` trafiają na stronę w brzmieniu IMGW. Jedyny wyjątek to komentarz „Brak.”, którego nie wyświetlamy. Stopień pokazujemy w skali IMGW i nie przeliczamy go na inne skale. Kolor na mapie oznacza rodzaj ostrzeżenia, nie stopień.

## Co przetwarzamy

Przetwarzanie wykonuje adapter w Rust: [`importer/src/imgw.rs`](../importer/src/imgw.rs). W Workerze działa ten sam kod skompilowany do WebAssembly: [`wasm/src/lib.rs`](../wasm/src/lib.rs).

1. **Czas.** IMGW podaje czas polski bez oznaczenia strefy. Zamieniamy go na UTC według reguły zmiany czasu w UE i na stronie pokazujemy z powrotem w czasie polskim. Godzina, która nie istnieje przy zmianie czasu w marcu, jest błędem odczytu. Powtórzona godzina w październiku jest czytana jako czas letni.
2. **Obszar.** Kody TERYT z pola `teryt` łączymy z granicami powiatów i miast na prawach powiatu z Państwowego Rejestru Granic (GUGiK). Granice upraszczamy do wyświetlenia, a sposób opisuje [`web/public/geo/ZRODLO.md`](../web/public/geo/ZRODLO.md). Kod, którego nie ma w PRG, pokazujemy jako nieprzypisany. Nie zgadujemy obszaru na podstawie nazwy.
3. **Wersje.** IMGW nie numeruje wersji ostrzeżeń. Nową wersję zapisujemy, gdy pod tym samym `id` zmieni się którekolwiek pole. Ta sama odpowiedź pobrana ponownie niczego nie dodaje. Historia zmian na karcie („dodano”, „usunięto”, „zmieniono treść”) jest naszym porównaniem kolejnych odczytów, nie komunikatem IMGW.
4. **Znikanie z listy.** Ostrzeżenie, które zniknie z listy przed końcem terminu, oznaczamy jako „zniknęło z listy wydawcy”. IMGW nie podaje przyczyny, więc nie nazywamy tego odwołaniem. Ostrzeżenie, które znika po terminie, oznaczamy jako zakończone.
5. **Stan na teraz.** Ostrzeżenie przed `obowiazuje_od` oznaczamy jako zaplanowane, a po `obowiazuje_do` jako zakończone. Na mapie liczą się tylko ostrzeżenia obowiązujące.

## Błędy źródła

Odpowiedź odrzucamy w całości, gdy przyjdzie z kodem innym niż 200, nie przyjdzie w ciągu 20 sekund, zawiera uszkodzony JSON albo kod spoza formatu TERYT, jest starsza niż ostatnio zapisana wersja lub ma czas publikacji późniejszy niż czas odczytu. Odrzucona odpowiedź nie zmienia danych na stronie. Strona pokazuje czas ostatniego poprawnego odczytu, a po 90 minutach bez poprawnego odczytu oznacza dane jako nieaktualne. Poprawna pusta lista oznacza brak ostrzeżeń IMGW. Brak odczytu to inna sytuacja.

## Przechowywanie

W Cloudflare KV trzymamy stan adaptera, czyli odczyty i wersje ostrzeżeń z ostatnich 48 godzin, oraz gotowy plik dla strony. Nie zbieramy danych o odwiedzających.

## Testy

Testy adaptera działają na fikcyjnych odpowiedziach w kształcie API IMGW: [`examples/imgw/`](../examples/imgw/), [`importer/tests/imgw.rs`](../importer/tests/imgw.rs). Sprawdzają czas, przypisanie TERYT, duplikaty, aktualizacje, HTTP 500, przekroczenie czasu, uszkodzony JSON, opóźnione odpowiedzi i znikające ostrzeżenia.

## Warunki

Korzystamy z danych zgodnie z [regulaminem udostępniania danych IMGW-PIB](https://danepubliczne.imgw.pl/): bezpłatnie, w celu niezarobkowym, bez reklam, z podaniem źródła i informacją o przetworzeniu. Kod Radarka jest dostępny na licencji Apache 2.0. Ta licencja nie obejmuje danych IMGW-PIB.
