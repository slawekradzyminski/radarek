# Radarek | Plan pierwszej wersji

21 grudnia 2026 · Plan do realizacji w Claude Desktop · [Wizja i stan projektu](README.md)

**Po wybraniu miejsca na mapie Polski użytkownik ma zobaczyć wszystkie dotyczące go ostrzeżenia z podłączonych źródeł.** Powinien od razu wiedzieć, kto wydał komunikat, gdzie i kiedy obowiązuje, co się zmieniło oraz kiedy ostatnio udało się sprawdzić źródło.

Repozytorium zawiera README, licencję Apache 2.0 i [fikcyjną historię alertu](examples/history.json). Nie ma jeszcze aplikacji. Proponowana kolejność poniżej pozwala zacząć bez kluczy, płatnych usług i oczekiwania na odpowiedzi instytucji.

## 1. Pierwszy widok

Na komputerze mapa zajmuje większość ekranu. Obok jest lista alertów widocznych dla wybranego obszaru. Na telefonie najpierw jest odpowiedź, pod nią mapa, a niżej lista. Wyszukiwarka po nazwie powiatu lub miasta na prawach powiatu działa lokalnie i pozwala korzystać z serwisu bez wskazywania miejsca na mapie.

- Po otwarciu widoczna jest odpowiedź, czy jest alert o zagrożeniu z powietrza, czas sprawdzenia źródeł, mapa Polski i legenda tego, co na niej jest. Filtry rodzaju ostrzeżenia są w historii.
- Kliknięcie obszaru lub wybranie nazwy pokazuje wszystkie pasujące alerty. Licznik i opis uzupełniają kolor. Różne skale zagrożeń zachowują znaczenia nadane przez wydawców.
- Szczegóły zawierają nazwę źródła, pełny tekst, zakres terytorialny, termin, aktualizacje i odnośnik do wydawcy. Jeśli termin nie został podany, interfejs mówi o tym wprost.
- Użytkownik może skopiować link do wybranego powiatu. Nie potrzebuje konta ani zgody na geolokalizację.

**Przykład odbioru.** Dla tego samego powiatu istnieją alert pogodowy oraz komunikat RCB. Użytkownik widzi dwie karty. Po odwołaniu jednego ostrzeżenia drugie pozostaje widoczne. Gdy źródło przestaje odpowiadać, mapa sygnalizuje brak aktualnych danych.

## 2. Kolejność prac

| Etap | Co powstaje | Po czym poznamy, że działa |
|---|---|---|
| 1. Lokalne demo | Mapa powiatów, wyszukiwarka, lista i szczegóły. Stały napis „Demo · dane fikcyjne”. Rust przetwarza przykładowe zdarzenia. | Na telefonie i komputerze można znaleźć powiat, zobaczyć dwa równoczesne alerty i odtworzyć zmianę zasięgu. Demo działa bez dostępu do usług po przygotowaniu lokalnych plików. |
| 2. Pierwsze źródło | Osobny adapter IMGW meteo w Rust. Najpierw testy na fikcyjnych odpowiedziach zgodnych ze schematem. Potem sprawdzenie bieżących danych lokalnie. | Kody TERYT wskazują właściwe obszary. Duplikat, opóźniona odpowiedź, HTTP 500 i uszkodzony JSON nie psują ostatniego poprawnego widoku. |
| 3. Wersja publiczna | Po potwierdzeniu zasad wykorzystania danych i decyzji właściciela uruchomić read-only na radarek.pl. Zacząć z jednym źródłem i jawnie pokazać zakres pokrycia. | Automatyczne odświeżanie działa bez otwartej przeglądarki. Użytkownik widzi opóźnienie źródła. Można wycofać błędną wersję danych. |
| 4. Kolejne źródła i AI | RCB po uzyskaniu dostępu, hydrologia po ustaleniu geometrii zlewni. Dodać porównanie kolejnych wersji komunikatu. | Każdy dostawca ma własny status. Ta sama wiadomość z pośrednika nie podwaja liczby alertów. Wyniki AI można sprawdzić w oryginale. |
| 5. Rozszerzenie pokrycia | Ocenić źródła o pożarach, zagrożeniach z powietrza i pozostałych zdarzeniach. | Każda nowa warstwa ma potwierdzone pochodzenie, warunki publikacji, zakres, zasady aktualizacji i odwołań. Wynik: [ocena źródeł](docs/zrodla-etap-5.md), podłączona jakość powietrza GIOŚ. |
| 6. Niezawodność i codzienne użycie | Testy na GitHubie po każdej zmianie, cogodzinna kontrola świeżości danych, powiat zapamiętany w przeglądarce. | Zatrzymany cron albo źródło bez odczytu dłużej niż jego limit kończy kontrolę błędem. Strona otwiera się na zapamiętanym powiecie bez konta i bez wysyłania go na serwer. |
| 7. Rozszerzenie źródeł | Alerty RCB odczytane z artykułów. Alarmy z alerts.in.ua po otrzymaniu tokena, zlewnie po zgodzie IMGW, pożary po odpowiedzi BDL. | Zagrożenie z powietrza jest tylko w powiatach z komunikatu i znika po jego odwołaniu. Nierozpoznany komunikat nie trafia do powiatu. Treningi syren nie liczą się jako alerty. |
| 7.1. Wygląd i krótka historia | Alert jako krótki wiersz, ostrzeżenia o tej samej nazwie w grupie, zakładka „Historia” z 14 dniami. | Najpierw widać co, gdzie i do kiedy, a pełny tekst wydawcy jest po rozwinięciu. Wybrana zmiana cofa mapę do swojej chwili. |
| 7.2. Poprawki RCB | Wiadomości ze wszystkich artykułów w kolejności czasu, osobny termin i link dla każdego powiatu, trening rozpoznany przed oceną zagrożenia. | Odwołanie z innego artykułu kończy alarm, a alarm w jednym powiecie nie przedłuża go w drugim. |
| 8. Dlaczego wyją syreny? | Strona `/syreny`: zapowiedziane treningi, zagrożenia i odwołania z RCB, komunikaty wojewodów z RSO, wyszukiwarka z gminami, 14 dni historii. | Zagrożenie jest zawsze przed treningiem. Brak komunikatu nie jest pokazany jako brak alarmu, a bez aktualnych danych strona mówi, że nie wie. |
| 8.1. Gdzie się schronić? | Strona `/schronienie`: najbliższe punkty schronienia PSP od wpisanego adresu (z podpowiedziami) lub lokalizacji urządzenia, lista, mapa i filtr całodobowych. | Najbliższy punkt jest pierwszy także za granicą powiatu. Adres nie trafia na serwer Radarka. Strona mówi, że punkt może być zamknięty. |
| 9. alerts.in.ua | Osobna warstwa mapy „Alarmy na Ukrainie” dla obwodów wołyńskiego, lwowskiego i zakarpackiego. Etapy 9.1–9.3 (odczyt co minutę, granice 17 rejonów, warstwa) działają od 23.12.2026. Strona `/ukraina` i osobna lista alertów spoza Ukrainy: gotowe w kodzie 27.12.2026. Później: 9.4 kontekst na stronach pobliskich powiatów, na podstawie geometrii, i 9.5 historia oraz porównanie z RCB. | Ukraińskie alarmy nie trafiają do polskich powiatów ani do liczby alertów. Po 3 minutach bez sprawdzenia dane są oznaczone jako nieaktualne, a błąd odczytu nie kończy alarmu. |
| 10. Powiadomienia Web Push | Powiadomienie o ważnym ostrzeżeniu w wybranym powiecie. [Plan](docs/plan-powiadomienia.md) jest zaakceptowany. Etap A (próba bez wysyłki) jest napisany na osobnej gałęzi i nie jest wdrożony. | Po dwóch tygodniach wiadomo, ile powiadomień dostałby powiat. Potem własne urządzenia. |
| 11. AI (odłożone decyzją z 21.12.2026) | Prosty opis zmian i pomoc przy niejednoznacznych obszarach. | Wyniki AI można sprawdzić w oryginale, a niepewne nie trafiają na mapę. |
| 12. Zgłoszenia mieszkańców | Zgłoszenia o syrenach, wyraźnie oddzielone od komunikatów. | Do ustalenia przed startem. |
| 13. Pożary lasów i zlewnie | Pożary lasów są w kodzie od 28.12.2026, a w marcu 2027 trzeba sprawdzić prawdziwe odczyty. Obszary ostrzeżeń hydrologicznych, rzeki i wodowskazy są w kodzie od 22.12.2026. Zostało potwierdzenie IMGW warunków dla pliku obszarów z hydro.imgw.pl. | Źródło ma potwierdzone warunki. |

Etapy 3–5 można zmienić kolejnością zależnie od dostępu do źródeł. Pierwsza wersja nie obejmuje szkoleń, kont użytkowników, powiadomień push ani śledzenia lotów. Radarek pokazuje opublikowane ostrzeżenia. Nie zastępuje komunikatów służb.

## 3. Co można wykorzystać na start

Stan sprawdzony 21.12.2026. Dostęp techniczny i warunki dalszego udostępniania to oddzielne kwestie.

| Źródło | Ustalenie i decyzja |
|---|---|
| [Granice PRG, GUGiK](https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/) | GUGiK udostępnia dane bezpłatnie. Przygotować uproszczone granice powiatów i miast na prawach powiatu w GeoJSON, zapisać źródło, datę i sposób przetworzenia. Zachować zera wiodące kodów. [Leaflet](https://leafletjs.com/examples/geojson/) wyświetli je bez płatnego podkładu mapowego. |
| [IMGW meteo](https://danepubliczne.imgw.pl/api/data/warningsmeteo) | Dzisiejszy odczyt bez klucza zwrócił HTTP 200 i JSON z polami id, teryt, stopien, tresc i okresem obowiązywania. Najprostsze źródło do połączenia z PRG. Przed użyciem potwierdzić strefę czasową oraz sposób identyfikowania aktualizacji. |
| [IMGW hydro](https://danepubliczne.imgw.pl/api/data/warningshydro) | Dzisiejszy odczyt bez klucza zwrócił HTTP 200 i obszary z polami wojewodztwo, opis, kod_zlewni. Zlewnia może przecinać kilka powiatów. Bez wiarygodnego dopasowania pokazać opis w osobnej liście i nie kolorować całego województwa. |
| [Katalog 919](https://api.dane.gov.pl/1.4/datasets/919) i [archiwum 922](https://api.dane.gov.pl/1.4/datasets/922) | Odczyt metadanych działa bez klucza. Katalog wskazuje CC BY-NC-ND 4.0. Wyjaśnić z [IMGW](https://bip.imgw.pl/ponowne-wykorzystanie-danych/) warunki mapowania, buforowania, publikacji i opisów AI. Do tego czasu w repozytorium tylko syntetyczne komunikaty. |
| [Alert RCB](https://www.gov.pl/web/rcb/alert-rcb---najwazniejsze-pytania-i-odpowiedzi) | Nie potwierdzono kompletnego publicznego API. Zapytanie przygotowane, niewysłane. [alerts.in.ua](https://devs.alerts.in.ua/) wymaga tokena. Dostęp do polskich zdarzeń i warunki redystrybucji nadal nieznane. [Twórcy wskazują RCB jako źródło dla Polski](https://blog.alerts.in.ua/p/october-2026-updates). |
| [MeteoAlarm](https://api.meteoalarm.org/) | Alternatywa do sprawdzenia. Publiczny dostęp przez MeteoGate wymaga uzyskania klucza. Zweryfikować polskie pokrycie, licencję i nakładanie się z IMGW przed integracją. |

## 4. Prosta architektura i koszty

**Propozycja na pierwszy etap:** Rust jako lokalny program budujący plik JSON, TypeScript z Vite i Leaflet jako strona. Bez bazy danych, serwera aplikacyjnego i płatnego modelu na start.

1. Adapter źródła pobiera dane raz dla wszystkich użytkowników. Rust sprawdza poprawność, porządkuje wersje, przypisuje obszary i zapisuje ostatni prawidłowy zestaw.
2. Strona czyta gotowy JSON oraz lokalny plik granic. Wyszukiwanie i filtrowanie odbywa się w przeglądarce. Klucze zostają po stronie procesu pobierającego.
3. Dla wdrożenia rozważyć [Cloudflare Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/). Obsługa plików statycznych jest bezpłatna. Osobno oszacować cykliczne uruchamianie importera, przechowywanie danych i koszt AI. Przed wyborem harmonogramu poznać limity wydawcy. Bez zmian DNS w ramach prototypu.

### Reguły, których warto pilnować od początku

- Rozdzielić źródło, identyfikator zdarzenia i wersję od czasu pobrania. Jeśli wydawca nie podaje wersji, porównać treść i czas publikacji. Nie łączyć komunikatów tylko dlatego, że mają podobny tekst.
- Stan ostrzeżenia i kondycja źródła są niezależne. Odróżnić „wydawca odwołał”, „minął termin”, „brak bieżących danych” i „źródło zwróciło poprawną pustą listę”. W obu API IMGW 20.12 wystąpił błąd HTTP 500, a 21.12 dane były dostępne.
- Ustalić próg nieaktualności dla każdego źródła. Czas ostatniego udanego pobrania pokazywać również wtedy, gdy sam importer przestanie działać. Brak danych nie oznacza braku zagrożeń.
- Od etapu 1 przygotować fikcyjne przypadki dla AI, np. „Tarnów” i „powiat tarnowski”. Model proponuje dopasowanie i opis zmiany raz na wersję. Kody i geometria ze źródła mają pierwszeństwo. Wynik niejednoznaczny pozostaje bez przypisania. AI nie ustala stopnia zagrożenia ani nie odwołuje alertu. Awaria modelu nie blokuje dostępu do oryginału.

## 5. Start w Claude Desktop

Otwórz katalog repozytorium Radarek. Poniższe polecenie obejmuje wyłącznie pierwszy etap.

> Przeczytaj PLAN.md, README.md, examples/history.json i ewentualne instrukcje repozytorium. Zrealizuj lokalne demo z etapu 1. Zacznij od najkrótszej działającej ścieżki od przykładowego JSON przez Rust do kliknięcia powiatu i odczytania alertu. Użyj lokalnych granic powiatów PRG, zapisz sposób ich pozyskania i datę. W osobnym pliku testowym przypisz A i B do dwóch powiatów i dodaj drugie, niezależne zdarzenie. Zachowaj oryginalny przykład. Użyj kontrolowanego zegara, aby historyczne daty demonstracyjne działały. Dla zdarzenia test-1 sprawdź o 10:00 UTC tylko A, o 10:30 A i B, o 11:00 odwołanie bez zamknięcia drugiego zdarzenia. Sprawdź również ponowny import i widok telefonu. Dodaj do README komendy uruchomienia i testów. Nie podłączaj bieżących alertów, płatnych usług ani kluczy. Nie publikuj i nie zmieniaj DNS. Na koniec pokaż działające demo, wyniki testów i decyzje potrzebne do etapu 2.
