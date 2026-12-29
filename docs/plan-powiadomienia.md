# Powiadomienia dla powiatu (etap 10)

Stan z 28 grudnia 2026. Napisane są wszystkie etapy. Właściciel zdecydował, że powstają od razu, bez dwóch tygodni próby na sucho. Dostarczenia na prawdziwy telefon jeszcze nikt nie sprawdził.

## Cel

Osoba wybiera powiat i włącza powiadomienia. Gdy pojawi się ważne ostrzeżenie dla tego powiatu, telefon lub komputer je pokaże, także przy zamkniętej stronie. Bez konta, e-maila i numeru telefonu.

**Radarek nie zastępuje SMS-a od RCB.** Alerty RCB i ich kopie w RSO czytamy co minutę, a IMGW co 10 minut, ale wydawca nieraz publikuje komunikat później, niż wysłał SMS. Powiadomienie o zagrożeniu z powietrza może więc przyjść po kilku, a czasem kilkunastu minutach. Piszemy to przy włączaniu, a w powiadomieniu podajemy godzinę wydania ostrzeżenia.

## O czym powiadamiamy

| Zdarzenie | Powiadomienie |
|---|---|
| Alert RCB dla powiatu | tak, oprócz informacji „Atak powietrzny na Ukrainę”, która nie ogłasza zagrożenia w Polsce |
| Zagrożenie z powietrza, które zobaczyliśmy ponad 45 minut po wydaniu | nie |
| Odwołanie zagrożenia z powietrza przez RCB | tak, jeśli wcześniej wysłaliśmy alarm |
| IMGW meteo, stopień 2 lub 3 | tak |
| IMGW hydro, stopień 2 lub 3 | tak, gdy znamy powiaty wszystkich obszarów ostrzeżenia |
| Podniesienie stopnia z 1 do 2 lub z 2 do 3, dodanie powiatu do ostrzeżenia | tak |
| IMGW stopień 1, susza hydrologiczna | nie |
| Treningi syren, powietrze z GIOŚ, komunikaty wojewodów z RSO | nie w pierwszej wersji |
| Zmiana treści lub godzin, koniec ważności, zniknięcie z listy | nie |

- Powiadomienie ma nazwę zagrożenia, powiat, wydawcę, godzinę wydania i termin. Kliknięcie otwiera Radarka na tym powiecie. Tekst pochodzi z danych, bez AI i własnych zaleceń.
- Alert RCB i ostrzeżenie IMGW o tej samej burzy to dwa powiadomienia. Nie zgadujemy, że opisują to samo.
- Alert RCB, w którym nie rozpoznaliśmy powiatu, nie wywołuje powiadomienia. Mówimy o tym przy włączaniu.
- Nie wysyłamy ostrzeżeń, które już wygasły, np. po przerwie w odczycie źródła.

## Jak to działa

1. **Wykrycie** (`web/worker/notices.ts`). Po cyklu, w którym zapisano dane dla mapy, Worker porównuje nowy widok z tabelą `notices`. Klucz to ostrzeżenie, powiat i stopień, więc powtórzony cykl ani przywrócenie starszych danych nie tworzą zdarzenia drugi raz. Kolumna `send` mówi, czy je wysyłamy. Ostrzeżenia z pierwszego uruchomienia są tylko zapisane (`baseline`).
2. **Kolejka** (`enqueue` w `web/worker/delivery.ts`). Zdarzenie trafia do Cloudflare Queues w paczkach po 50 przeglądarek, bez ich adresów. Wolna wysyłka nie zatrzymuje odczytu źródeł, a awaria nie psuje mapy. Czego nie udało się przekazać kolejce przez 2 godziny, tego już nie wysyłamy.
3. **Wysyłka** (`deliver`, `web/worker/webpush.ts`). Przed wysłaniem sprawdzamy, czy ostrzeżenie nadal trwa i czy ktoś się nie wypisał. Kody 404 i 410 usuwają subskrypcję. Po 429, 5xx i błędzie sieci ponawiamy tylko nieudane, najwyżej 5 prób, z poszanowaniem `Retry-After` do 15 minut. Awaria między wysyłką a zapisem może dać duplikat, ale wspólny `tag` zastępuje nim poprzednie powiadomienie.
4. **Przeglądarka** (`web/public/sw.js`). Service worker pokazuje powiadomienia, obsługuje kliknięcia i zgłasza adres zmieniony przez przeglądarkę. Strona po otwarciu potwierdza adres na serwerze: nowy od razu, ten sam raz na dobę. Bez potwierdzenia nowego adresu mówi, że powiadomienia mogą nie przychodzić. Nie przechowuje stron ani danych, żeby nikt nie zobaczył starej mapy.

**Baza.** D1 `radarek`, z danymi w UE. Tabele: `notices` i `notices_run` (zdarzenia), `subscriptions` (przeglądarki i ich powiaty), `push_log` (same liczby wysłanych i nieudanych).

**Szyfrowanie.** Własny moduł na Web Crypto, bez nowej zależności. Test porównuje wynik z przykładem z RFC 8291 co do bajta.

**Koszt.** Konto ma Workers Paid. W cenie jest milion operacji Queues i 50 milionów zapisów D1 miesięcznie. Zdarzenie dla 10 000 osób w paczkach po 50 to 200 wiadomości, czyli około 600 operacji. Czasu procesora na szyfrowanie jeszcze nie zmierzyliśmy.

**Raport i kontrola.** `npm --prefix web run powiadomienia` podaje liczbę powiadomień na powiat, listę zdarzeń, opóźnienia i możliwe powtórzenia. `/data/powiadomienia.json` podaje ostatnie uruchomienie i stan wysyłki: `off` (nie ma klucza), `ok`, `stuck` (kolejka stoi) albo `failing` (ponad 10% nieudanych w ciągu doby). Cogodzinna kontrola produkcji zgłasza dwa ostatnie oraz 40 minut ciszy.

## iPhone

Web Push działa na iPhonie od iOS 16.4 i tylko w stronie dodanej do ekranu początkowego. Potrzebne są:

- plik manifestu i ikony PNG,
- krótka instrukcja „Udostępnij → Do ekranu początkowego”, pokazywana tylko na iPhonie i iPadzie,
- ponowny wybór powiatu po otwarciu z ekranu początkowego, jeśli przeglądarka go nie przeniesie (do sprawdzenia na telefonie).

Wiadomość ma format [Declarative Web Push](https://webkit.org/?p=16535), który Safari pokaże bez service workera. Dla pozostałych przeglądarek ten sam JSON odczyta service worker.

## Prywatność i bezpieczeństwo

- Zapisujemy adres nadany przez przeglądarkę, dwa klucze szyfrujące, powiat i datę. Nie zapisujemy IP, nazwy urządzenia ani lokalizacji.
- „Wyłącz powiadomienia” od razu usuwa wpis. Zmiana powiatu zastępuje poprzedni.
- Dane opisuje [radarek.pl/prywatnosc](https://radarek.pl/prywatnosc#powiadomienia).
- Adresy przyjmujemy tylko od znanych usług push (Google, Mozilla, Apple, Microsoft), żeby nikt nie użył Workera do wysyłania żądań gdzie indziej.
- Zapisy mają limit prób. Adresy subskrypcji nie trafiają do logów.
- Klucz prywatny VAPID jest sekretem Cloudflare. Jego zmiana unieważnia wszystkie subskrypcje, więc właściciel powinien mieć kopię w menedżerze haseł.

## Ile tego będzie

Reguły sprawdzone na publicznej historii z 21–28 grudnia (odtworzenie przybliżone, bo historia nie zawiera wszystkich dawnych terminów). Bez informacji „Atak powietrzny na Ukrainę” wyszło 99 powiadomień w kraju, mediana 0 na powiat, najwięcej 5 w powiatach przy granicy na Lubelszczyźnie.

**Próg:** jeśli typowy powiat dostaje więcej niż 3 powiadomienia w tygodniu bez wyjątkowej pogody, zawężamy zasady. Zima nie pokaże letnich burz, więc wracamy do progu w czerwcu.

Do sprawdzania w raporcie:

- **Powtórzenia IMGW.** IMGW może zastąpić ostrzeżenie nowym, z innym numerem. Dla nas to drugie zdarzenie, więc powiat dostaje to samo dwa razy.
- **Powód `left`.** Powiat zniknął z trwającego alertu RCB. Mogło to być odwołanie części powiatów albo inna przyczyna, więc tylko to zapisujemy i nie wysyłamy „odwołano”.

## Testy

- **Wykrywanie:** nowe, powtórzone, zmieniony tekst, wyższy stopień, dodany powiat, odwołanie, trening, wygasłe po przerwie, przywrócenie starszych danych, pierwsze uruchomienie.
- **Wysyłka:** szyfrowanie z RFC 8291, 404/410, 429 z `Retry-After`, 500, część paczki nieudana.
- **Zapis:** nieznany adres usługi, nieistniejący powiat, powtórny zapis, wypisanie.
- **Przeglądarka:** zgoda, odmowa, brak obsługi, iPhone bez dodania do ekranu początkowego, zmiana powiatu.
- **Ręcznie:** prawdziwy iPhone i Android, bo testy automatyczne nie sprawdzą dostarczenia.

## Czego nie wiemy

- Jak szybko usługi push dostarczają wiadomość na uśpiony telefon.

## Poza zakresem

Kilka powiatów naraz, wybór rodzajów zagrożeń, godziny ciszy, treningi syren, e-mail i SMS. Wracamy do nich, jeśli ktoś o nie poprosi.
