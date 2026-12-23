# Plan: powiadomienia dla powiatu (etap 10)

Stan z 22 grudnia 2026. Plan zaakceptowany. Etap A jest napisany na osobnej gałęzi `powiadomienia`, ale nie ma go na `main` ani na radarek.pl, więc próba jeszcze nie trwa. Etapy B i C nie są zaczęte.

## Cel

Osoba wybiera powiat i włącza powiadomienia. Gdy pojawi się ważne ostrzeżenie dla tego powiatu, telefon lub komputer je pokaże, także przy zamkniętej stronie. Bez konta, e-maila i numeru telefonu.

**Radarek nie zastępuje SMS-a od RCB.** Źródła czytamy co 10 minut, a gov.pl może podać kopię sprzed kolejnych 10. Powiadomienie o zagrożeniu z powietrza może więc przyjść po około 20 minutach. Piszemy to przy włączaniu, a w powiadomieniu podajemy godzinę wydania ostrzeżenia.

## O czym powiadamiamy

| Zdarzenie | Powiadomienie |
|---|---|
| Alert RCB dla powiatu | tak |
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

1. **Wykrycie.** Po udanym cyklu Worker porównuje nowy widok z listą zdarzeń już obsłużonych. Zdarzenie to klucz ostrzeżenia, powiat i powód (nowe, wyższy stopień, odwołanie). Unikalny wpis w bazie sprawia, że powtórzony cykl ani przywrócenie starszych danych nie tworzą go drugi raz. Pierwsze uruchomienie tylko zapisuje obecne ostrzeżenia.
2. **Kolejka.** Zdarzenie trafia do Cloudflare Queues w paczkach odbiorców. Wolna wysyłka nie zatrzymuje odczytu źródeł, a awaria nie psuje mapy.
3. **Wysyłka.** Osobna obsługa kolejki szyfruje i wysyła wiadomości Web Push. Błąd chwilowy ponawia do końca ważności ostrzeżenia. Kod 404 lub 410 oznacza wygasłą subskrypcję, więc ją usuwa. Wspólny `tag` sprawia, że ewentualny duplikat zastępuje poprzednie powiadomienie.
4. **Przeglądarka.** Mały service worker tylko pokazuje powiadomienia i obsługuje kliknięcia. Nie przechowuje stron ani danych, żeby nikt nie zobaczył starej mapy.

**Baza.** D1 z dwiema tabelami: subskrypcje (szukane po powiecie) i obsłużone zdarzenia. KV nie nadaje się do tego, bo nie ma wyszukiwania po powiecie ani unikalnych wpisów.

**Biblioteka.** Kandydat to `@block65/webcrypto-web-push` (MIT, jedna zależność, wydana we wrześniu 2026). Przed użyciem trzeba przeczytać kod i sprawdzić szyfrowanie na przykładzie z RFC 8291.

**Koszt.** Konto ma Workers Paid. W cenie jest milion operacji Queues i 50 milionów zapisów D1 miesięcznie. Zdarzenie dla 10 000 osób w paczkach po 50 to 200 wiadomości, czyli około 600 operacji. Czas procesora na szyfrowanie zmierzymy w etapie B.

## iPhone

Web Push działa na iPhonie od iOS 16.4 i tylko w stronie dodanej do ekranu początkowego. Potrzebne są:

- plik manifestu i ikony PNG (dziś jest tylko `favicon.svg`),
- krótka instrukcja „Udostępnij → Do ekranu początkowego”, pokazywana tylko na iPhonie i iPadzie,
- ponowny wybór powiatu po otwarciu z ekranu początkowego, jeśli przeglądarka go nie przeniesie (do sprawdzenia na telefonie).

Wiadomość ma format [Declarative Web Push](https://webkit.org/?p=16535), który Safari pokaże bez service workera. Dla pozostałych przeglądarek ten sam JSON odczyta service worker.

## Prywatność i bezpieczeństwo

- Zapisujemy adres nadany przez przeglądarkę, dwa klucze szyfrujące, powiat i datę. Nie zapisujemy IP, nazwy urządzenia ani lokalizacji.
- „Wyłącz powiadomienia” od razu usuwa wpis. Zmiana powiatu zastępuje poprzedni.
- Dziś README mówi, że wybór powiatu nie trafia na serwer. Po włączeniu powiadomień trafi, więc trzeba zmienić ten opis i dodać na stronie krótką informację o danych i kontakt. Jej treść zatwierdza właściciel.
- Adresy przyjmujemy tylko od znanych usług push (Google, Mozilla, Apple, Microsoft), żeby nikt nie użył Workera do wysyłania żądań gdzie indziej.
- Zapisy mają limit prób. Adresy subskrypcji nie trafiają do logów.
- Klucz prywatny VAPID jest sekretem Cloudflare. Jego zmiana unieważnia wszystkie subskrypcje, więc właściciel powinien mieć kopię w menedżerze haseł.

## Etapy

| Etap | Co powstaje | Po czym poznamy, że działa |
|---|---|---|
| **A. Próba na sucho** | Wykrywanie zdarzeń i ich zapis, bez wysyłki i bez zmian na stronie. | Po dwóch tygodniach wiemy, ile powiadomień dostałby każdy powiat. Każde zdarzenie zgadza się z komunikatem wydawcy, nie ma duplikatów. |
| **B. Własne urządzenia** | Zapis, wypisanie, wysyłka i manifest pod nieogłoszonym adresem. | Powiadomienie przychodzi na iPhone'a, Androida i komputer przy zamkniętej stronie. Wypisanie usuwa wpis. |
| **C. Dla wszystkich** | Przycisk „Powiadamiaj mnie” przy powiecie, wiadomość próbna po włączeniu, opis prywatności, kontrola produkcji. | Kontrola zgłasza błąd, gdy kolejka stoi lub ponad 10% wysyłek się nie udaje. |

Etap B można budować w czasie próby A. Etap C czeka na jej wynik.

**Próg po etapie A:** jeśli typowy powiat dostałby więcej niż 3 powiadomienia w tygodniu bez wyjątkowej pogody, zawężamy zasady. Dwa zimowe tygodnie nie pokażą letnich burz, więc wracamy do progu w czerwcu.

### Etap A na gałęzi `powiadomienia`

Opis dotyczy kodu, którego nie ma jeszcze na `main`.

- **Reguły i zapis:** `web/worker/notices.ts`, tabele w `web/migrations`. Działa po każdym cyklu, w którym zapisano dane dla mapy, a jego błąd nie wpływa na mapę. Nic nie wysyła i nie ma danych o użytkownikach.
- **Baza:** D1 `radarek`, z danymi w UE. Nową tabelę dodaje `cf d1 migrations apply <id> --dir migrations` w katalogu `web`, przed wdrożeniem kodu, który jej używa.
- **Start:** ostrzeżenia obowiązujące przy pierwszym uruchomieniu są zapisane jako `baseline` i nie liczą się w wynikach.
- **Raport:** `npm --prefix web run powiadomienia` podaje liczbę powiadomień na powiat, listę zdarzeń do porównania z wydawcami, opóźnienia i możliwe powtórzenia. Średnią na tydzień pokazuje dopiero po 7 dniach.
- **Kontrola:** `/data/powiadomienia.json` podaje początek próby, ostatnie uruchomienie i liczbę zapisów. Cogodzinna kontrola produkcji zgłasza błąd po 40 minutach ciszy.

Do ręcznego sprawdzenia w czasie próby:

- **Powtórzenia IMGW.** IMGW może zastąpić ostrzeżenie nowym, z innym numerem. Dla nas to drugie zdarzenie, więc powiat dostałby to samo dwa razy.
- **Powód `left`.** RCB odwołuje zagrożenie w części powiatów, a w pozostałych ono trwa. Zapisujemy to osobno, bo powiat mógł też zniknąć z alertu z innej przyczyny. Bez potwierdzenia nie wolno wysłać „odwołano”.

## Testy

- **Wykrywanie:** nowe, powtórzone, zmieniony tekst, wyższy stopień, dodany powiat, odwołanie, trening, wygasłe po przerwie, przywrócenie starszych danych, pierwsze uruchomienie.
- **Wysyłka:** szyfrowanie z RFC 8291, 404/410, 429 z `Retry-After`, 500, część paczki nieudana.
- **Zapis:** nieznany adres usługi, nieistniejący powiat, powtórny zapis, wypisanie.
- **Przeglądarka:** zgoda, odmowa, brak obsługi, iPhone bez dodania do ekranu początkowego, zmiana powiatu.
- **Ręcznie:** prawdziwy iPhone i Android, bo testy automatyczne nie sprawdzą dostarczenia.

## Czego nie wiemy

- Ile powiadomień wychodzi z obecnych zasad. Historia na produkcji zaczyna się 21 grudnia: do 22 grudnia były w niej 3 wezbrania stopnia 2, a mgły miały stopień 1. Z tego nie da się policzyć średniej.
- Jak szybko usługi push dostarczają wiadomość na uśpiony telefon.

## Poza zakresem

Kilka powiatów naraz, wybór rodzajów zagrożeń, godziny ciszy, treningi syren, e-mail i SMS. Wracamy do nich, jeśli ktoś o nie poprosi.
