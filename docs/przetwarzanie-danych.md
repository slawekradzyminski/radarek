# Jak Radarek przetwarza dane

Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy. Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.

Radarek pokazuje na [radarek.pl](https://radarek.pl) ostrzeżenia meteorologiczne i hydrologiczne opublikowane przez IMGW-PIB w publicznym API ([meteo](https://danepubliczne.imgw.pl/api/data/warningsmeteo), [hydro](https://danepubliczne.imgw.pl/api/data/warningshydro)). Serwis nie zastępuje komunikatów IMGW-PIB ani służb. Brak ostrzeżenia na mapie nie oznacza braku zagrożenia.

Radarek pokazuje też powiadomienia GIOŚ o jakości powietrza. Źródło danych: GIOŚ - EKOINFONET ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.pl)). Ich przetwarzanie opisuje [osobna część](#jakość-powietrza-gioś), a pozostałe rozdziały dotyczą IMGW-PIB, chyba że napisano inaczej.

## Zakres

Radarek pokazuje ostrzeżenia meteorologiczne IMGW-PIB dla powiatów i miast na prawach powiatu oraz ostrzeżenia hydrologiczne IMGW-PIB dla województw i zlewni rzek, a do tego stany wody na wodowskazach IMGW-PIB. Alerty RCB odczytujemy z artykułów na gov.pl, a zasady opisuje [ocena źródeł](zrodla-etap-5.md#zagrożenia-z-powietrza-i-alert-rcb).

## Pobieranie

Worker Cloudflare co 10 minut wysyła po jednym zapytaniu do `https://danepubliczne.imgw.pl/api/data/warningsmeteo` i `https://danepubliczne.imgw.pl/api/data/warningshydro`, wspólne dla wszystkich odwiedzających. Każde źródło ma własny status: błąd jednego nie zmienia danych drugiego. Przeglądarki nie łączą się z IMGW. Odpowiedź, która nie przyjdzie w ciągu 20 sekund, liczy się jako nieudany odczyt. Kod: [`web/worker/feed.ts`](../web/worker/feed.ts) i [`web/worker/index.ts`](../web/worker/index.ts).

Otwarta strona pyta Workera o plik co minutę, a niezmieniony nie jest przesyłany ponownie. Robi to też po powrocie do karty przeglądarki. Naraz trwa najwyżej jedno pobranie, przerywane po 20 sekundach, więc spóźniona odpowiedź nie zastąpi nowszej. Gdy pobranie się nie uda, zostają poprzednie dane.

## Co pokazujemy bez zmian

Pola `nazwa_zdarzenia`, `stopien`, `prawdopodobienstwo`, `tresc`, `biuro` i `komentarz` (meteo) oraz `zdarzenie`, `stopień`, `prawdopodobienstwo`, `przebieg`, `biuro`, `komentarz` i `opis` obszaru (hydro) trafiają na stronę w brzmieniu IMGW. Jedyny wyjątek to komentarz „Brak.”, którego nie wyświetlamy. Stopień pokazujemy w skali IMGW i nie przeliczamy go na inne skale. Kolor na mapie oznacza rodzaj ostrzeżenia, nie stopień.

## Co przetwarzamy

Przetwarzanie wykonuje adapter w Rust: [`importer/src/imgw.rs`](../importer/src/imgw.rs). W Workerze działa ten sam kod skompilowany do WebAssembly: [`wasm/src/lib.rs`](../wasm/src/lib.rs).

1. **Czas.** IMGW podaje czas polski bez oznaczenia strefy. Zamieniamy go na UTC według reguły zmiany czasu w UE i na stronie pokazujemy z powrotem w czasie polskim. Godzina, która nie istnieje przy zmianie czasu w marcu, jest błędem odczytu. Powtórzona godzina w październiku jest czytana jako czas letni.
2. **Obszar.** Kody TERYT z pola `teryt` łączymy z granicami powiatów i miast na prawach powiatu z Państwowego Rejestru Granic (GUGiK). Granice upraszczamy do wyświetlenia, a sposób opisuje [`web/public/geo/ZRODLO.md`](../web/public/geo/ZRODLO.md). Kod, którego nie ma w PRG, pokazujemy jako nieprzypisany. Nie zgadujemy obszaru na podstawie nazwy.
3. **Wersje.** IMGW nie numeruje wersji ostrzeżeń. Nową wersję zapisujemy, gdy pod tym samym `id` zmieni się którekolwiek pole. Ostrzeżenia hydrologiczne nie mają `id`, więc rozpoznajemy je po numerze nadanym przez biuro prognoz razem z nazwą tego biura. Ta sama odpowiedź pobrana ponownie niczego nie dodaje.
   - **Historia zmian.** Historia na karcie („dodano”, „usunięto”, „stopień 1 → 3”, „zmieniono treść”) jest naszym porównaniem kolejnych odczytów, nie komunikatem IMGW. Gdy zmieni się treść, „Pokaż zmiany w treści” zaznacza słowa dodane i usunięte względem poprzedniej wersji. To mechaniczne porównanie słowo po słowie, bez AI i bez interpretacji, więc każdą zmianę można sprawdzić w obu wersjach tekstu. Przy każdej wersji zapisujemy czas odczytu, w którym ją zobaczyliśmy. Gdy wydawca zmienił ostrzeżenie bez nowego czasu publikacji, historia podaje godzinę naszego odczytu i to zaznacza.
   - **Wcześniejsze odczyty.** Plik strony zawiera stan z kilku ostatnich odczytów. Stan wcześniejszego odczytu przepisujemy z poprzedniego pliku bez zmian, a liczymy od nowa tylko najnowszy. Wybrany na zegarze wcześniejszy odczyt pokazuje więc to, co strona pokazała w tamtej chwili. Nie zmieniają tego późniejsze odczyty, usuwanie danych starszych niż 48 godzin ani zmiana formatu stanu.
   - **Obszary hydrologiczne.** Ostrzeżenia hydrologiczne nie mają kodów TERYT. IMGW podaje województwo, opis i kody zlewni rzek, a zlewnia może przecinać kilka powiatów. Kody łączymy z obszarami z mapy [hydro.imgw.pl](https://hydro.imgw.pl/), a sposób opisuje [`ZRODLO.md`](../web/public/geo/ZRODLO.md). Na mapie zaznaczamy te obszary: wezbrania i wzrosty wody innym kolorem niż suszę. Ostrzeżenie dotyczy powiatu, gdy IMGW wymienia go przy obszarze albo gdy obszar zajmuje co najmniej 1% powiatu (lub co najmniej 1% obszaru leży w powiecie). Może obejmować tylko część powiatu. Pozostałe ostrzeżenia z województwa są na osobnej liście. Gdy choć jednego kodu nie znamy, nie zgadujemy: zaznaczamy całe województwo i piszemy, że nie wiadomo, czy ostrzeżenie obejmuje powiat. Liczba ostrzeżeń w nagłówku listy dotyczy całego województwa. Nazwę województwa łączymy z kodem TERYT województwa. Nazwa spoza listy 16 województw zostaje nieprzypisana.
4. **Znikanie z listy.** Ostrzeżenie, które zniknie z listy przed końcem terminu, przestajemy pokazywać na mapie i liście. Zostaje w historii z dopiskiem „Wydawca już tego nie podaje”. IMGW nie podaje przyczyny, więc nie nazywamy tego odwołaniem. Ostrzeżenie, które znika po terminie, oznaczamy jako zakończone. Gdy ostrzeżenie wróci na listę, porównujemy je z ostatnią wersją opublikowaną przez IMGW. Starsza kopia z opóźnionej odpowiedzi jest odrzucana.
5. **Stan na teraz.** Ostrzeżenie przed `obowiazuje_od` oznaczamy jako zaplanowane, a po `obowiazuje_do` jako zakończone. W ostrzeżeniach hydrologicznych IMGW wpisuje `9999-12-31` jako koniec ostrzeżenia obowiązującego do odwołania. Pokazujemy to jako „Do odwołania”. Na mapie liczą się tylko ostrzeżenia obowiązujące. Otwarta strona przelicza to według zegara przeglądarki także między odczytami ([`web/src/model/ageing.ts`](../web/src/model/ageing.ts), funkcja `atNow`). Ostrzeżenie po terminie przestaje więc obowiązywać, nawet gdy nowy plik jeszcze nie przyszedł.

## Wodowskazy IMGW

Kod: [`web/worker/gauges.ts`](../web/worker/gauges.ts). Co 10 minut pobieramy `https://danepubliczne.imgw.pl/api/data/hydro`.

1. **Co pokazujemy.** Stan wody w centymetrach i jego porównanie ze stanem ostrzegawczym i alarmowym tego wodowskazu. Stan równy progowi traktujemy jako osiągnięty. To pomiar, a nie ostrzeżenie, więc nie wliczamy go do liczby ostrzeżeń.
2. **Które stacje.** Tylko te, które mają współrzędne, oba progi i pomiar z ostatnich 6 godzin. Dla kraju wymieniamy wodowskazy powyżej progu, a dla powiatu wszystkie w jego uproszczonych granicach. Wodowskaz na brzegu morza, do 3 km od narysowanego lądu, przypisujemy do najbliższego powiatu. Wodowskaz na rzece granicznej może więc trafić do sąsiedniego powiatu.
3. **Błędy.** Nieudany odczyt nie zmienia danych. Każdy pomiar ma własną godzinę i znika po 6 godzinach. Gdy nie mamy żadnego odczytu, piszemy, że nie znamy stanów wody.

## Zagrożenie pożarowe lasów

Źródła: Bank Danych o Lasach (BDL) i Instytut Badawczy Leśnictwa (IBL). IBL ustala stopień, a BDL go udostępnia. Kod: [`web/worker/fire.ts`](../web/worker/fire.ts) i [`web/src/model/fire.ts`](../web/src/model/fire.ts). Co 10 minut pobieramy z usługi BDL stopnie bez granic. BDL odświeża je w sezonie dziesięć razy dziennie, od 6:10 do 15:10.

1. **Co pokazujemy.** Stopień w brzmieniu BDL (brak zagrożenia, małe, średnie, duże) i godzinę, na którą go podano. Kolory są nasze. To nie jest ostrzeżenie ani informacja o pożarze, więc nie wliczamy go do alertów. Na mapie strefy pojawiają się po rozwinięciu listy.
2. **Powiat.** Strefy nie pokrywają się z powiatami. Powiatowi przypisujemy strefy, które zajmują co najmniej 1% jego powierzchni (lub leżą w nim co najmniej w 1%), i podajemy najwyższy stopień z dopiskiem „w części powiatu”, gdy pozostałe strefy mają inny. Granice opisuje [`ZRODLO.md`](../web/public/geo/ZRODLO.md).
3. **Sezon.** Trwa zwykle od 1 marca do 30 września. Poza nim piszemy „sezon zakończony”, a nie „brak zagrożenia”. Jeśli BDL poda wtedy aktualny stopień, pokażemy go.
4. **Świeżość.** Stopień starszy niż 26 godzin przestajemy pokazywać i piszemy, że nie mamy aktualnych danych. To nasza zasada: ostatni stopień z danego dnia wystarcza do porannego odczytu.
5. **Błędy.** Niepełna lista, nieznany kod albo dwa różne stopnie tej samej strefy na jedną godzinę odrzucają cały odczyt. Zostają poprzednie stopnie, każdy z własną godziną.

## Alarmy na Ukrainie

Kod: [`web/worker/ukraine.ts`](../web/worker/ukraine.ts), [`web/src/model/ukraine.ts`](../web/src/model/ukraine.ts). Osobny cron co minutę pobiera `https://api.alerts.in.ua/v1/alerts/active.json`. Nie uruchamia pozostałych źródeł. Token jest tylko w Workerze.

1. **Co to jest.** Warstwa mapy, którą włącza użytkownik, dla całej Ukrainy z podziałem na obwody. Przycisk warstwy od razu podaje, w ilu miejscach przy Polsce trwa alarm (17 rejonów obwodów wołyńskiego, lwowskiego i zakarpackiego, pole `alarms`). Osobny widok tych rejonów na mapie usunęliśmy 28.12.2026. To nie są ostrzeżenia dla Polski: nie wliczamy ich do alertów i nie przypisujemy do powiatów.
2. **Miejsce.** Alarm dla rejonu, gminy lub miasta zaznacza obwód słabiej, z dopiskiem „część obwodu”. Miejsca spoza naszej listy pokazujemy słownie i nie zgadujemy ich położenia.
3. **Poziom i zagrożenie.** Kolor to poziom podany przez źródło, a brak poziomu oznacza czerwony, tak jak w alerts.in.ua. Znaczenie poziomów podajemy za [raportem alerts.in.ua](https://alerts.in.ua/llm): żółty to drony, czerwony to rakiety lub zmasowany atak. Dokładniejsze zagrożenie podajemy tylko z pola `threat_type`. Gdy go nie ma, piszemy to, co oznacza poziom, a przy alarmie dodajemy, że źródło podało tylko poziom.
4. **Świeżość.** Po 3 minutach bez udanego sprawdzenia oznaczamy alarmy jako nieaktualne i nie piszemy, jak długo trwają. Po godzinie przestajemy je pokazywać i mówimy, że nie wiemy. Wiek danych liczymy według zegara serwera.
5. **Błędy.** Nieudany odczyt, niepełna lista, alarm, którego nie umiemy odczytać, albo lista starsza od zapisanej nie zmieniają alarmów. Kończy je tylko poprawna pełna lista bez nich.
6. **Zapytania.** Wysyłamy `If-Modified-Since`, a odpowiedź 304 potwierdza zapisane dane. Co 10 minut pobieramy całą listę, bo nagłówek ma dokładność do sekundy.
7. **Opóźnienie.** Odczyt jest co minutę, KV może pokazać zmianę po kolejnej minucie lub później, a otwarta strona pyta co 30 sekund, gdy warstwa jest włączona, a co minutę, gdy widać tylko przycisk. Alarm widać więc zwykle po 1–3 minutach.
8. **Cała Ukraina.** Obwód ma kolor najwyższego poziomu, który w nim obowiązuje. Zaznaczamy go w całości, gdy alarm dotyczy całego obwodu albo każdego z jego rejonów. W innym razie piszemy „część obwodu”. Alarmy trwające ponad dwa tygodnie są na osobnej liście i nie mają koloru na mapie, bo alerts.in.ua też nie liczy ich jako bieżących. Obwód, który taki alarm obejmuje w całości (np. Krym), jest zakreskowany, a po dotknięciu piszemy, od kiedy alarm trwa, a nie „bez alarmu”. Alarm, którego nie umiemy odczytać, unieważnia tylko tę listę i panel mówi, że jej nie mamy. Liczba przy Polsce na przycisku od niej nie zależy.
9. **Strona [/ukraina](https://radarek.pl/ukraina).** Pokazuje całą Ukrainę: w ilu obwodach trwa alarm, potem mapę i listę. Mapa przybliża się i przesuwa tak samo jak na stronie głównej, bo obie mają wspólną podstawę ([`baseMap.ts`](../web/src/components/baseMap.ts)). Koloruje tu jednak pojedyncze rejony, a lista pod nią podaje obwody. Alarm dla gminy lub miasta zaznacza swój rejon słabiej (miastu źródło nie podaje rejonu, więc bierzemy go z alarmu gminy ogłoszonego w tej samej chwili), a gdy źródło nie poda rejonu, który znamy, słabiej zaznaczamy cały obwód poza rejonami z własnym alarmem. Alertów dla Polski tu nie ma, bo są na mapie głównej i na `/syreny`. „Nie ma teraz nowych alarmów” piszemy tylko po udanym odczycie z ostatnich 3 minut.
10. **Alerty spoza Ukrainy.** Źródło podaje też alerty z innych krajów, na pewno z Polski. Nie zaliczamy ich do Ukrainy, a błąd w takim alercie nie wpływa na alarmy przy Polsce. Polskie pomijamy, bo czytamy RCB sami. Pozostałe pokazujemy na `/ukraina` z nazwą miejsca ze źródła. Za alert z innego kraju uznajemy tylko taki, w którym nic nie wskazuje na Ukrainę. Pierwszy alert z każdego miejsca zapisujemy w oryginale w KV pod `ukraina/spoza-ukrainy`, najwyżej 50, żeby poznać jego budowę. Brak takich alertów nie znaczy, że w innych krajach jest spokojnie.

## Drony i rakiety nad Ukrainą

Kod: [`web/worker/drones.ts`](../web/worker/drones.ts), [`web/src/model/drones.ts`](../web/src/model/drones.ts). Pozycje pochodzą z `https://neptun.in.ua/api/v1/threats`. API nie wymaga klucza.

1. **Co to jest.** Część warstwy „Alarmy na Ukrainie” i strony `/ukraina`, którą można osobno wyłączyć. NEPTUN szacuje pozycje z komunikatów, głównie z Telegrama, a odczytuje je AI. To nie jest radar ani ostrzeżenie. Nie wliczamy ich do alertów i nie przypisujemy do powiatów.
2. **Co pokazujemy.** Drony uderzeniowe, rozpoznawcze i FPV (kółka) oraz rakiety manewrujące, balistyczne i bomby kierowane KAB (romby). Samoloty (`mig31k`) i cele nieznanego rodzaju (`unknown`) pomijamy. Jeden znacznik to jedno zgłoszenie, czyli jeden obiekt albo grupa. Rakiety są w odpowiedzi w osobnym polu `missiles`. Model (np. Shahed) piszemy tylko wtedy, gdy jest w tytule zgłoszenia, a 29.12.2026 źródło go nie podawało.
3. **Miejsce.** Znacznik stoi w ostatniej zgłoszonej pozycji i nie przesuwamy go po kursie, bo kurs jest zwykle domniemany. Sylwetka i kolor mówią o rodzaju drona i nie zależą od kursu. Kurs pokazuje dziób znacznika, a gdy go nie znamy, dzioba nie ma. Gdy źródło podało tylko obwód (`areaOnly`), dron jest na liście, ale nie na mapie. Nazwy miejscowości zapisujemy po polsku: duże miasta mają polskie nazwy, a pozostałe transkrypcję ([`ukrainianNames.ts`](../web/src/model/ukrainianNames.ts)).
4. **Polska.** Punktów w granicach Polski nie pokazujemy ani na mapie, ani na liście. Pozycja odgadnięta z komunikatu nie może wyglądać jak zagrożenie w polskim powiecie, a o nim informuje RCB. Podajemy odległość od najbliższego punktu granicy w linii prostej, zaokrągloną do 10 km. To odległość ostatniej zgłoszonej pozycji, a nie prognoza lotu.
5. **Świeżość.** Pozycja drona starsza niż 7 minut jest wyblakła, rakiety manewrującej po 5 minutach, bomby po 4, a rakiety balistycznej po 1,5 minuty, podobnie jak na mapie NEPTUN. Rakietę i bombę zdejmujemy po 10 minutach, a balistyczną po 5. Listę starszą niż 3 minuty oznaczamy jako nieaktualną, a po 10 minutach zdejmujemy znaczniki i piszemy, że nie wiemy. Wiek listy liczymy od czasu podanego przez źródło (`serverTime`).
6. **Pusta lista.** Piszemy, że brak zgłoszeń nie znaczy, że dronów lub rakiet nie ma.
7. **Zapytania.** Worker pyta źródło dopiero wtedy, gdy ktoś ma włączone drony lub rakiety, a odpowiedź trzyma 15 sekund w pamięci podręcznej centrum danych Cloudflare, wspólnej dla jego gości. Otwarta strona pyta co 30 sekund. Nic nie zapisujemy w KV.
8. **Błędy.** Nieudany odczyt zwraca błąd, a nie pustą listę. Zgłoszenie, którego nie umiemy odczytać, pomijamy i podajemy ich liczbę.
9. **Panel.** Panel warstwy jest zarazem legendą: przy każdym rodzaju jest znak i liczba, a alarmy, drony i rakiety można osobno ukryć. Legenda pod mapą opisuje tylko Polskę.

## Jakość powietrza GIOŚ

Kod: [`importer/src/gios.rs`](../importer/src/gios.rs). Listę `levels/getWarnings` czytamy dwa razy na godzinę, w cyklach o pełnej godzinie i o wpół do, bo tyle dopuszcza regulamin GIOŚ.

1. **Co to jest.** Powiadomienie mówi, że stacja zmierzyła przekroczenie poziomu informowania lub alarmowego, zwykle jako średnią z poprzedniej doby. Nie jest prognozą ani bieżącym pomiarem. Dane GIOŚ są niezweryfikowane i mogą się zmienić.
2. **Co pokazujemy.** Wybrane pola: zanieczyszczenie, stężenie, definicję poziomu, okres pomiaru, czas publikacji oraz teksty GIOŚ (obszar, prognoza, zalecenia, grupy wrażliwe, ograniczenia, informacje dodatkowe, przyczyny). Teksty mają brzmienie GIOŚ, a dodajemy do nich tylko etykiety. Tytuł karty układamy z nazwy zanieczyszczenia i poziomu.
3. **Miejsce.** Numer stacji łączymy ze [spisem](../importer/data/gios-stations.json) zbudowanym z listy stacji GIOŚ. Powiat stacji ustalają nazwy powiatu i województwa, a położenie w granicach PRG to sprawdza. Na mapie zaznaczamy stację. Powiatu nie kolorujemy, bo wynik jednej stacji go nie opisuje. Stacja spoza spisu pozostaje bez powiatu.
4. **Jak długo.** GIOŚ nie podaje końca, a stare powiadomienia pozostają na liście jako `active`. Nasza zasada: powiadomienie jest oznaczone jako najnowsze do następnego powiadomienia tej stacji o tym samym zanieczyszczeniu, najwyżej 27 godzin od publikacji i 48 godzin po końcu pomiaru. Starszych z listy nie wczytujemy.
5. **Zmiany.** Wersje, znikanie z listy, odrzucanie odpowiedzi i 90 minut do oznaczenia danych jako nieaktualne działają tak samo jak dla IMGW. Powiadomienie z `active: false` traktujemy jak nieobecne na liście. Są trzy różnice. Usterka w starym wpisie, którego i tak nie pokazujemy, nie odrzuca całej listy. Pokazujemy tylko powiadomienia rodzaju „Przekroczenie”, a inne zapisujemy w logach. GIOŚ nie zmienia czasu publikacji przy poprawkach, więc opóźnionej, starszej kopii listy nie umiemy rozpoznać i jej treść zapisałaby się jako kolejna wersja.

## Alerty RCB

Kod: [`web/worker/rcb.ts`](../web/worker/rcb.ts) (pobieranie) i [`importer/src/rcb.rs`](../importer/src/rcb.rs) (znaczenie). RCB nie ma API, więc co minutę czytamy listę komunikatów na gov.pl i artykuły z dziś i wczoraj, a co 10 minut także te sprzed dwóch dni. Dane zapisujemy, gdy coś się zmieniło, i przy odczycie co 10 minut. Po zmianie czytamy od razu także listy IMGW, żeby zapis był spójny, ale nie GIOŚ, które ogranicza liczbę zapytań.

1. **Nic nie znika przez błąd.** Gdy nie uda się lista lub choć jeden artykuł, odczyt liczy się jako nieudany i strona mówi, że nie wie, czy są alerty. Pozostałe artykuły i tak przyjmujemy. Zamiast nieodczytanego bierzemy jego ostatnią kopię, żeby nie wyglądał jak odwołany alert, a gdy jej nie mamy, zapisany błąd podaje jego adres. Serwery gov.pl mają osobne kopie stron i nieraz część z nich długo pamięta, że nowego artykułu nie ma (404 lub przekierowanie na stronę główną). O artykuł z listy pytamy wtedy do pięciu razy, także pod tym samym adresem z ukośnikiem na końcu i z `?show-bip=true`. Lista i artykuły mają razem 20 sekund, żeby wolne gov.pl nie zatrzymało pozostałych źródeł. Na jedną stronę czekamy 6 sekund i po przekroczeniu czasu, błędzie połączenia lub HTTP 5xx pytamy o nią jeszcze raz. Zapisany błąd podaje, która strona zawiodła. Źródła czytamy z serwerów Cloudflare blisko Polski, bo zadanie cykliczne może się uruchomić w dowolnym miejscu sieci.
2. **Obszar.** Bierzemy go tylko ze zdania „Alert RCB został wysłany do odbiorców na terenie…”. Gdy jakaś nazwa, nagłówek z godziną lub układ artykułu są niejasne, pokazujemy treść bez przypisania do powiatu.
   - Gdy jeden alert wygląda na starszy niż wersja, którą już znamy, zostaje znana wersja, nowe alerty przyjmujemy, a niczego nie uznajemy za zdjęte. Odczyt liczy się wtedy jako nieudany, więc strona nadal mówi, że nie wie, czy są alerty.
3. **Zagrożenie z powietrza.** W każdym powiecie decyduje najnowsza wiadomość. Wiadomości ze wszystkich artykułów czytamy w kolejności czasu, bo jeden artykuł bywa uzupełniany przez wiele godzin. Zagrożenie zastępuje wcześniejszą informację o ataku na Ukrainę, a komunikat o zakończeniu kończy alert tylko w wymienionych powiatach. Pozostałe zachowują swój tekst, link i termin. Gdy dwa artykuły podają tę samą minutę albo zagrożenie nie ma godziny, nie zgadujemy, że już się skończyło.
4. **Koniec.** Jeśli RCB go nie podaje, karta mówi to wprost i podaje, do kiedy pokazujemy alert: 24 godziny od ostatniej wiadomości dla danego powiatu przy zagrożeniu z powietrza (gdy nie ma godziny, do 12:00 następnego dnia), koniec ostatniego dnia z treści dla pogody, a bez dnia w treści 12:00 następnego dnia.
5. **Treningi syren** pokazujemy osobno. Na mapie mają własny kolor, a do liczby alertów ich nie wliczamy. Trening rozpoznajemy po słowach „ćwiczenia” lub „trening” w dowolnym miejscu treści, zanim ocenimy, czy to zagrożenie. Gdy tytuł i treść sobie przeczą, pokazujemy komunikat bez przypisania do powiatu.
6. **Kopie w RSO.** Wojewodowie powtarzają alerty RCB w Regionalnym Systemie Ostrzegania, nieraz wcześniej, niż RCB dopisze je do artykułu. Bierzemy stamtąd tylko komunikaty z „Alert RCB” w tytule (także „Alert-RCB” i „uwagaALERT RCB”) albo ze słowami „wysłano Alert RCB” w treści, które mówią o zagrożeniu z powietrza, ataku na Ukrainę albo ich zakończeniu.
   - Powiaty czytamy z listy po słowie „Dotyczy” lub „dla powiatów:”, z ostatniego wiersza albo z wierszy pisma w rodzaju „PODKARPACKIEGO: dębicki, Rzeszów”, w granicach podanego województwa. Gdy choć jednej nazwy nie rozpoznamy albo listy nie ma, zagrożenie pokazujemy z całą treścią, bez powiatu. W powiatach tego województwa piszemy wtedy, że nie wiemy, czy alert ich dotyczy, a nie „Brak alertów RCB”. Taki alert kończy się, gdy wojewoda zdejmie go z listy i ogłosi zakończenie, a najpóźniej z jego terminem w RSO.
   - „Alarm powietrzny” oraz atak na Ukrainę z wezwaniem do szukania schronienia to zagrożenie, a nie sama informacja o ataku.
   - Zakończenie bez żadnej listy powiatów, samo „Brak zagrożenia na terenie Polski”, kończy tylko te alerty tego samego województwa, które wojewoda zdjął już z listy RSO. Tych, które na niej zostały, nie kończy.
   - Komunikat z RSO i wiadomość z artykułu uznajemy za ten sam alert, gdy są tego samego rodzaju, mają wspólny powiat i dzieli je najwyżej 30 minut, a między nimi nie było zakończenia. Zostaje jeden alert, z treścią, powiatami i linkiem z artykułu.
   - Komunikat, który zniknął z RSO, a nie ma go w artykule, pokazujemy najdłużej do jego terminu z RSO. Wyjątek: jeśli zniknął najwyżej 30 minut od chwili, gdy inny wojewoda powtórzył zakończenie ze słowami „Brak zagrożenia na terenie Polski”, uznajemy go za zakończony w chwili zniknięcia.
   - Gdy gov.pl nie odpowiada, nowe komunikaty z RSO i tak pokazujemy, a odczyt RCB jest oznaczony jako nieudany.
7. **Ten sam alert w kilku miejscach.** Gdy trwa kilka alertów RCB o identycznym tytule i treści, strona główna pokazuje je na jednej karcie: treść raz, a pod nią każdy obszar z własną godziną, linkiem i historią. Łączymy je tylko na ekranie i bez AI. W danych zostają osobne, więc odwołanie w jednym miejscu usuwa z karty tylko to miejsce. Różnica choćby jednego znaku zostawia dwie karty. Odwołane alerty RCB o tym samym tytule też są w jednym wierszu, z godziną ostatniego odwołania, a w środku każdy ma swoje godziny. Po wybraniu powiatu widać tylko jego alerty, bez łączenia.
8. **Opóźnienie.** Alert pojawia się u nas zwykle w ciągu kilku minut od publikacji na gov.pl lub w RSO. Radarek nie zastępuje SMS-a od RCB.

Przykłady testowe są fikcyjne: [`examples/rcb/`](../examples/rcb/), [`importer/tests/rcb.rs`](../importer/tests/rcb.rs).

### Co jest najpierw

Kolejność na stronie wynika ze stałych reguł, bez oceny treści:

1. Na górze jest obowiązujący Alert RCB, najpierw o zagrożeniu z powietrza. „Brak alertów” piszemy tylko wtedy, gdy mamy aktualne odczyty RCB i ostrzeżeń pogodowych, żaden alert ani ostrzeżenie pogodowe nie obowiązuje i nie ma ostrzeżeń hydrologicznych innych niż susza ani powiadomień o alarmowym poziomie zanieczyszczenia powietrza. Gdy spełniony jest tylko warunek dla RCB, piszemy „Brak alertów RCB”. Bez aktualnego odczytu RCB albo z alertem, którego obszaru nie rozpoznaliśmy, piszemy, że nie wiemy. Ostrzeżenie hydrologiczne wymieniamy pod nagłówkiem z dopiskiem, że dotyczy województwa lub części kraju. Suszy tam nie ma: trwa miesiącami, więc jest tylko w części o rzekach. „Ostatnie sprawdzenie” to godzina najstarszego odczytu poza GIOŚ, który czytamy rzadziej. Godziny wszystkich źródeł są na liście pod spodem.
2. Dalej są ostrzeżenia pogodowe, od najwyższego stopnia, zapowiedzi i treningi syren. Zapowiedzi są na mapie jaśniejsze niż obowiązujące ostrzeżenia.
3. Na mapie podpisujemy pokolorowane obszary nazwą ostrzeżenia. Sąsiednie obszary z tą samą nazwą mają jeden podpis. Gdy podpisy by się zasłaniały, zostaje ważniejszy. Krótkie wyjaśnienia nazw ostrzeżeń hydrologicznych są nasze, a treść pod nimi pochodzi od IMGW.
4. Rzeki i jakość powietrza czekają zwinięte w części „Mniej pilne”. Na mapie pojawiają się po rozwinięciu listy. Najwyższy stopień, czyli 3 w skali hydrologicznej IMGW i poziom alarmowy GIOŚ, jest od razu na liście i na mapie.

## Strona o syrenach

Strona [`/syreny`](https://radarek.pl/syreny) łączy dwa źródła: treningi i zagrożenia z powietrza z Alertów RCB (opis wyżej) oraz komunikaty wojewodów z Regionalnego Systemu Ostrzegania (RSO). Nie wiemy, czy syrena w danym miejscu wyje. Żadne z tych źródeł tego nie podaje, a zgłoszeń mieszkańców nie zbieramy.

- **Odczyt RSO.** Co minutę pobieramy publiczny eksport XML z [komunikaty.tvp.pl](https://komunikaty.tvp.pl/) ([`web/worker/rso.ts`](../web/worker/rso.ts)): całą listę i listę kategorii „atak z powietrza”. Gdy liczba komunikatów nie zgadza się z podaną w pliku albo nazwa województwa jest nieznana, odrzucamy cały odczyt i zostaje poprzedni.
- **Wybór.** Zostawiamy komunikaty, w których jest mowa o syrenach, treningu alarmowania lub zagrożeniu z powietrza. Pozostałe (drogi, woda, smog) pomijamy.
- **Rodzaj.** Stałe reguły rozpoznają po słowach trening, zagrożenie i odwołanie. Reguła treningu jest wspólna z adapterem RCB, a obie wersje sprawdza ten sam plik [`examples/zasady/cwiczenia.json`](../examples/zasady/cwiczenia.json). Komunikat, który mówi jednocześnie o treningu i zagrożeniu, ma etykietę „Przeczytaj treść”.
- **Obszar.** RSO podaje tylko województwo, a miejsce jest w treści. Dlatego komunikatów wojewodów nie przypisujemy do powiatów i nie liczymy jako alertów. Wyjątkiem są kopie alertów RCB o zagrożeniu z powietrza, opisane wyżej. Termin komunikatu to czas jego ważności, a nie godziny syren.
- **Mapa.** Powiaty z alertu RCB są wypełnione kolorem. Przy komunikacie wojewody zaznaczamy całe województwo obrysem, bo powiatu nie znamy. Komunikat wojewody bez podanego województwa traktujemy jako dotyczący całego kraju.
- **Kolejność odpowiedzi.** Zagrożenie jest zawsze przed treningiem. „Nie znaleźliśmy” piszemy tylko wtedy, gdy oba źródła są aktualne (RSO: odczyt z ostatniej godziny). W przeciwnym razie strona mówi, że nie wie.
- **Widoki.** „Aktualne” to alerty i treningi, które trwają, oraz ważne komunikaty wojewodów. „Nadchodzące” jeszcze się nie zaczęły. „Minione” obejmują ostatnie 14 dni z Alertów RCB i RSO. Zagrożenie odwołane przez wojewodę przechodzi do minionych.
- **Dźwięki.** Przykłady to [nagrania MSWiA](https://www.gov.pl/web/mswia/alarmowanie-i-ostrzeganie) na licencji CC BY-NC-ND 4.0. Pliki są niezmienione, strona tylko odtwarza je ciszej. Wczytują się dopiero po kliknięciu.
- **Te same ćwiczenia w obu źródłach.** Gdy zapowiedź wojewody ma ten sam dzień, godziny i powiaty co trening z RCB, pokazujemy jeden wpis z obiema treściami, a na mapie tylko powiaty z RCB. Porównujemy je stałą regułą, bez AI. Jeśli coś się nie zgadza albo nie umiemy tego odczytać, zostają dwa wpisy. Alarmów i odwołań nie łączymy. Wyjątkiem jest alert RCB odczytany najpierw z RSO: wtedy pokazujemy sam alert.
- **Historia.** Zakończone komunikaty wojewodów trzymamy 14 dni w `/data/syreny.json`. Komunikat, który zniknął z listy przed terminem, ma godzinę naszego odczytu.
- **Czego nie obejmuje.** Syren uruchomionych przez gminę, straż pożarną lub zakład bez komunikatu w RCB albo RSO.
- **Warunki.** RSO to [usługa MSWiA](https://www.gov.pl/web/mswia/regionalny-system-ostrzegania) prowadzona we współpracy z TVP. Przy samym eksporcie nie ma warunków, więc stosujemy [ogólne warunki MSWiA](https://www.gov.pl/web/mswia/ponowne-wykorzystywanie-informacji-sektora-publicznego): podajemy źródło, czas publikacji i naszego odczytu oraz informujemy o przetworzeniu. Treść cytujemy bez zmian.

Wyszukiwarka zna też gminy (nazwy z PRG). Wybór gminy otwiera jej powiat, bo RCB podaje powiaty.

Wybrane miejsce jest w adresie strony, np. `/powiat-prudnicki` albo `/syreny/zakopane`, więc serwer dostaje je przy otwarciu takiego linku. Adres strony trafia też do statystyk odwiedzin (Cloudflare Web Analytics, bez plików cookie). Powtarzające się nazwy mają dopisek: powiat dostaje województwo (`/powiat-brzeski-malopolskie`), a gmina powiat (`/tarnow-powiat-tarnowski`). Starsze linki z `?powiat=` nadal działają.

## Strona o punktach schronienia

Strona `/schronienie` pokazuje dziesięć najbliższych punktów schronienia od wpisanego adresu.

- **Źródło.** Zbiór [„Punkty schronienia w Polsce”](https://dane.gov.pl/pl/dataset/28058) Komendy Głównej PSP, CC BY 4.0. PSP odnawia go co tydzień. Skrypt [`web/scripts/shelters.mjs`](../web/scripts/shelters.mjs) pobiera plik CSV i zapisuje jeden plik na powiat oraz indeks. Uruchamiamy go ręcznie, a strona podaje datę pliku PSP i po 30 dniach mówi, że kopia jest stara.
- **Kontrola.** Odrzucamy cały plik, gdy zmienią się kolumny, powtórzy się identyfikator, pojawi się nieznany powiat lub rodzaj dostępności albo liczba punktów zmieni się o ponad 10%. Zostaje wtedy poprzednia wersja.
- **Złe współrzędne.** Punktu, który leży dalej niż 3 km od swojego powiatu, nie szukamy i nie pokazujemy. W pliku z 21 grudnia 2026 jest ich 49 z 90 044. Mniejszych błędów położenia nie wykryjemy.
- **Łączenie.** Punkty o tym samym adresie, położeniu i dostępności to jeden wpis z ich liczbą.
- **Podpowiedzi.** Nazwy miejscowości i ulic pochodzą z rejestru [TERYT](https://eteryt.stat.gov.pl/) GUS (SIMC i ULIC, stan z 22 grudnia 2026, pobrane tego samego dnia). Dane przetworzyliśmy skryptem [`web/scripts/teryt.mjs`](../web/scripts/teryt.mjs): pliki są podzielone według dwóch pierwszych liter słów, a dzielnice pięciu miast połączone w jedno miasto. Dopasowanie odbywa się w przeglądarce. Serwer Radarka widzi tylko prośby o pliki dla dwuliterowych początków słów. Większe miejscowości, czyli te z większą liczbą ulic, są wyżej. Numerów domów nie podpowiadamy.
- **Adres.** Dopiero po naciśnięciu „Szukaj” albo wybraniu podpowiedzi z numerem przeglądarka pyta bezpośrednio [usługę GUGiK](https://services.gugik.gov.pl/uug/). Wybraną podpowiedź rozpoznajemy w odpowiedzi po kodach TERYT, a nie po nazwie. Serwer Radarka nie dostaje adresu. Gdy numeru nie ma w ewidencji, liczymy od punktu na ulicy i mówimy o tym. Gdy pasuje kilka miejsc albo tylko podobna nazwa, wybiera użytkownik.
- **Lokalizacja.** Przeglądarka pyta o zgodę dopiero po naciśnięciu „Użyj mojej lokalizacji”. Położenie nie jest nigdzie zapisywane ani wysyłane. Najpierw prosimy urządzenie o dokładne położenie, a gdy się nie uda, o przybliżone. Przy dokładności gorszej niż 150 m mówimy, że kolejność punktów może być inna. Okolicę zdradzają prośby o pliki powiatów (Radarek) i o fragmenty mapy (GUGiK).
- **Najbliższe.** Odległość jest w linii prostej. Pobieramy pliki kolejnych powiatów, dopóki któryś może mieć bliższy punkt, więc granica powiatu niczego nie ukrywa.
- **Dostępność.** Podajemy ją za PSP. Zbiór nie mówi, kto otwiera punkt „na żądanie”, w jakich godzinach ani ile osób pomieści. [Według MSWiA](https://www.gov.pl/web/kgpsp/aplikacje-gdzie-sie-ukryc-pl-mozesz-juz-pobrac-na-telefon) obowiązek udostępnienia powstaje w chwili zagrożenia lub ogłoszenia alarmu.
- **Mapa.** Podkład GUGiK z geoportal.gov.pl w układzie EPSG:2180, pobierany przez przeglądarkę.
- **Liczba schronów.** Liczby schronów, ukryć i miejsc doraźnego schronienia wpisaliśmy ręcznie z [odpowiedzi MSWiA na interpelację nr 20219](https://api.sejm.gov.pl/sejm/term10/interpellations/20219/reply/DZHKFJ/body) z 3 listopada 2026. Nie odświeżają się same, dlatego strona podaje ich datę.

## Błędy źródła

Odpowiedź odrzucamy w całości, gdy przyjdzie z kodem innym niż 200 (także 206, czyli odpowiedź częściowa), nie przyjdzie w ciągu 20 sekund, zawiera uszkodzony JSON, kod spoza formatu TERYT (meteo) albo ostrzeżenie bez numeru, treści lub obszaru (hydro), jest starsza niż ostatnio zapisana wersja lub ma czas publikacji późniejszy niż czas odczytu o więcej niż 15 minut. Tolerancja pokrywa różnicę zegarów między IMGW a Workerem. Wersja opublikowana do 15 minut „w przyszłości” jest pokazywana od odczytu, w którym ją zobaczyliśmy. Odrzucona odpowiedź nie zmienia danych na stronie. Strona pokazuje czas ostatniego poprawnego odczytu, a po 90 minutach bez poprawnego odczytu oznacza dane jako nieaktualne. Poprawna pusta lista oznacza brak ostrzeżeń IMGW. To samo znaczy komunikat „Brak ostrzeżeń meteorologicznych” (lub hydrologicznych), który IMGW odsyła zamiast pustej listy. Każdy inny komunikat w miejscu listy odrzucamy. Brak odczytu to inna sytuacja.

Każde źródło ma własny status. Błąd jednego (np. hydro) nie zmienia danych ani statusu drugiego. Adapter zapisuje przyczynę po angielsku, ze stałym kodem na początku (`http`, `timeout`, `network`, `invalid_response`, `stale_response`, `future_publication`, `clock_went_back`; Worker dodaje `no_data_yet`, gdy nie ma jeszcze żadnego pliku). Strona pokazuje wyłącznie polski opis przypisany do kodu ([`web/src/model/errors.ts`](../web/src/model/errors.ts)).

## Przechowywanie

W Cloudflare KV trzymamy stan adaptera, czyli odczyty i wersje ostrzeżeń z ostatnich 48 godzin, oraz gotowy plik dla strony. Po każdym cyklu, w którym udał się odczyt przynajmniej jednego źródła, zapisujemy też kopię stanu i pliku strony, przechowywaną 48 godzin. Opis kopii podaje wynik każdego źródła ([`web/worker/refresh.ts`](../web/worker/refresh.ts)). W tych plikach nie ma danych o odwiedzających. Dane z powiadomień i statystyk odwiedzin opisuje [polityka prywatności](https://radarek.pl/prywatnosc).

Osobny plik `/data/history.json` zawiera alerty z ostatnich 14 dni w ich ostatniej znanej postaci, razem z wersjami ([`web/worker/history.ts`](../web/worker/history.ts)). Alert znika z niego 14 dni po zakończeniu lub odwołaniu. Zakładka „Historia” odtwarza z niego listę zmian w danym dniu i mapę z wybranej chwili. Zasady:

- Godzina zmiany to czas podany przez wydawcę. Gdy wydawca zmienił ostrzeżenie bez nowego czasu publikacji, jest to godzina naszego odczytu. Mapa z przeszłości pokazuje więc stan według wydawcy, a nie to, co strona wyświetlała w tamtej chwili.
- Lista pokazuje wydanie, zmianę i odwołanie. Upływu terminu nie wpisujemy osobno, bo termin jest w pozycji, która go ustaliła. Podajemy go tylko wtedy, gdy podał go wydawca.
- Zmianę opisujemy krótko, na przykład „Przedłużone do…”. Pełna lista zmian jest na karcie ostrzeżenia, dopóki widać ją w zakładce „Teraz”.
- Wybrane ostrzeżenie, które w danej chwili jeszcze nie obowiązywało, jest na mapie z dopiskiem „Zapowiedź”.
- Zapis zaczął się 21 grudnia 2026. Wcześniejsze dni są oznaczone jako brak zapisu. Historia nie podaje przerw w działaniu źródeł.

Zakładka „Teraz” nie pokazuje ostrzeżeń, których termin minął. Zostają w „Historii”. Tak samo jest z zakończonymi treningami syren i wcześniejszymi powiadomieniami GIOŚ. Alert odwołany przez wydawcę zostaje w „Teraz” przez 6 godzin od odwołania, pod pozostałymi, z dopiskiem „Odwołano” i godzinami, w których trwał. Potem jest już tylko w „Historii”. Gdy wydawca nie podał godziny odwołania, podajemy, kiedy je zauważyliśmy.

## Wycofanie błędnej wersji

Jeśli strona pokaże błędne dane, na przykład po błędzie w adapterze, przywracamy kopię z wybranego odczytu ([`web/scripts/imgw-data.mjs`](../web/scripts/imgw-data.mjs)). Do czasu wznowienia odczyty są wstrzymane, a dane się nie zmieniają. Strona pokazuje wtedy czas ostatniego odczytu i jego wiek, a po 90 minutach od tego odczytu oznacza dane jako nieaktualne. Przywrócić można tylko kopię z udanego odczytu. Przed przywróceniem czekamy, aż zakończy się każdy cykl, który mógł nie zauważyć wstrzymania. Każdy cykl kończy zapis najpóźniej 30 sekund po sprawdzeniu wstrzymania, a w przeciwnym razie niczego nie zapisuje. Nie poprawiamy treści ostrzeżeń ręcznie.

## Testy

Testy adaptera działają na fikcyjnych odpowiedziach w kształcie API IMGW: [`examples/imgw/`](../examples/imgw/), [`importer/tests/imgw.rs`](../importer/tests/imgw.rs). Sprawdzają czas, przypisanie TERYT, duplikaty, aktualizacje, HTTP 500 i 206, przekroczenie czasu, uszkodzony JSON, opóźnione odpowiedzi, znikające ostrzeżenia i to, że późniejsze odczyty nie zmieniają wcześniejszych. Zachowanie otwartej strony w czasie sprawdzają testy Playwright z kontrolowanym zegarem: [`web/e2e/imgw.e2e.ts`](../web/e2e/imgw.e2e.ts).

## Warunki

Korzystamy z danych zgodnie z [regulaminem udostępniania danych IMGW-PIB](https://danepubliczne.imgw.pl/): bezpłatnie, w celu niezarobkowym, bez reklam, z podaniem źródła i informacją o przetworzeniu. Kod Radarka jest dostępny na licencji Apache 2.0. Ta licencja nie obejmuje danych IMGW-PIB. Treść alertów RCB pochodzi z gov.pl i jest dostępna na licencji [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.pl).
