# Etap 5: ocena kolejnych źródeł

Stan sprawdzony 21 grudnia 2026, a RSO, GDDKiA, zakazy wstępu i woda 22 grudnia. Nowa warstwa trafia na mapę dopiero wtedy, gdy znamy jej pochodzenie, warunki publikacji, zakres oraz zasady aktualizacji i odwołań.

| Źródło | Decyzja | Powód |
|---|---|---|
| GIOŚ, jakość powietrza | **podłączone** | otwarta licencja, publiczne API, znana stacja i powiat |
| Lasy Państwowe / IBL, zagrożenie pożarowe lasów | **w kodzie od 28.12.2026** | BDL potwierdził warunki 28.12.2026, sezon trwa od 1 marca do 30 września |
| Alert RCB, zagrożenia z powietrza | **podłączone w fazie 7** | brak API, ale artykuły podają powiaty i godziny w stałym układzie |
| alerts.in.ua, alarmy na Ukrainie | **działa od 23.12.2026** | odczyt co minutę, [ocena niżej](#alertsinua-alarmy-na-ukrainie) |
| NEPTUN, drony nad Ukrainą | **w kodzie od 29.12.2026** | otwarte API, pozycje szacowane z komunikatów, [ocena niżej](#neptun-drony-nad-ukrainą) |
| Regionalny System Ostrzegania | **podłączone na `/syreny`** | działa eksport XML, na razie używamy tylko komunikatów o syrenach |
| GDDKiA, utrudnienia na drogach | **czeka na decyzję** | znane warunki ponownego użycia, ale dostęp wymaga rejestracji i certyfikatu |
| Lasy Państwowe, zakazy wstępu | **odłożone** | jest RSS, ale bez granic, a każdy wpis ma przyczynę „inne przyczyny” |
| Sanepidy, woda do spożycia | **porzucone 22.12.2026** | lista tytułów nie daje odpowiedzi, [opis próby](proba-woda.md) |
| PAA, moc dawki promieniowania | **poza zakresem** | pomiary bez ostrzeżeń, warunki niesprawdzone |

## GIOŚ, jakość powietrza

- **Pochodzenie.** Główny Inspektorat Ochrony Środowiska, [API portalu Jakość Powietrza](https://powietrze.gios.gov.pl/pjp/content/api), usługa `levels/getWarnings`. Katalog: [zbiór 313 w dane.gov.pl](https://dane.gov.pl/pl/dataset/313).
- **Warunki.** [Regulamin](https://powietrze.gios.gov.pl/pjp/content/terms_of_service) wskazuje CC BY 4.0. Wymaga podpisu „Źródło danych: GIOŚ - EKOINFONET”, czasu wytworzenia informacji, wskazania, czy korzystamy z całości, czy z fragmentów, oraz informacji o przetworzeniu. Dane z API wolno pobierać najwyżej dwa razy na godzinę.
- **Zakres.** Przekroczenia poziomu informowania i alarmowego na stacjach pomiarowych. W odczycie z 21.12 były to 53 powiadomienia od 6 listopada, wszystkie o PM10. Stacja nie opisuje całego powiatu, więc zaznaczamy stację, a powiatu nie kolorujemy.
- **Aktualizacje.** Powiadomienie ma stały numer i pojawia się około 6:00 następnego dnia. W części powiadomień z grudnia są opisy obszaru, prognozy i zalecenia, a w najnowszych ich nie było. GIOŚ prawdopodobnie dopisuje je później. Zmiana treści tworzy nową wersję.
- **Odwołania.** API nie podaje końca ani odwołania. Pole `active` ma wartość `true` także dla powiadomień sprzed ponad sześciu tygodni, więc nie oznacza „obowiązuje teraz”. Stosujemy własną, opisaną na stronie zasadę: powiadomienie jest najnowsze przez 27 godzin od publikacji albo do następnego pomiaru z tej stacji, ale nie dłużej niż 48 godzin po pomiarze. Zniknięcie z listy przed tym czasem oznaczamy jako zniknięcie, nie odwołanie.
- **Niepewne.** Dane są niezweryfikowane i mogą się zmienić. Opis API nie wyjaśnia pola `active`. Godzin pomiaru krótszych niż doba, np. ozonu latem, nie dało się sprawdzić zimą. Warto to zrobić przy pierwszym takim powiadomieniu.

## Zagrożenie pożarowe lasów

- **Pochodzenie.** Prognozy Instytutu Badawczego Leśnictwa w Banku Danych o Lasach. Usługa `WMS_zagrozenie_pozarowe_w_lasach` zwraca strefy z datą, godziną, kodem i opisem.
- **Warunki.** [Regulamin BDL](https://www.bdl.lasy.gov.pl/portal/regulamin) dopuszcza bezpłatne ponowne wykorzystanie. Trzeba podać źródło i czas oraz poinformować o przetworzeniu. Informacje te należy też wysłać na adres bdl@bdl.lasy.gov.pl. Sama usługa ma puste pola licencji.
- **Zakres i aktualizacje.** Strefy prognostyczne nie pokrywają się z powiatami. Ostatni odczyt w usłudze ma datę 22 października 2026, godz. 13. Poza sezonem trzeba pokazać „sezon zakończony”, a nie „brak zagrożenia”.
- **Odpowiedź BDL z 28 grudnia 2026 (BDLPOMOC-3865).** Opisane przez nas wykorzystanie jest zgodne z warunkami. BDL zaleca podać jako źródła zarówno BDL, jak i IBL. Sezon trwa standardowo od 1 marca do 30 września. BDL aktualizuje dane o 6:10, 9:10, 9:20, 9:30, 11:10, 13:10, 13:20, 13:30, 14:10 i 15:10. Częstotliwości pobierania nie ogranicza.
- **Granice stref.** WMS zwraca w GeoJSON same atrybuty, bez geometrii. Strefy z granicami i stopniem podaje [ta sama usługa przez REST](https://mapserver.bdl.lasy.gov.pl/ArcGIS/rest/services/WMS_zagrozenie_pozarowe_w_lasach/MapServer/0), zapytaniem `query`. Sprawdzone 28.12.2026. Poza sezonem sprawdzone strefy mają kod `-2`, „brak danych”.
- **Co dalej.** Warstwa jest napisana, a zasady opisuje [przetwarzanie danych](przetwarzanie-danych.md#zagrożenie-pożarowe-lasów). Usługa nie wyjaśnia pola `typ` (teraz wszędzie `f`). Na początku marca 2027 trzeba sprawdzić prawdziwe odczyty.

## Zagrożenia z powietrza i Alert RCB

- **Pochodzenie.** [Lista komunikatów RCB](https://www.gov.pl/web/rcb/komunikaty) na gov.pl i artykuły, do których prowadzi. API ani RSS nie znaleźliśmy. Dwa zbiory RCB w [dane.gov.pl](https://dane.gov.pl/pl/institution/91,rzadowe-centrum-bezpieczenstwa) to dokumenty z 2017 roku.
- **Warunki.** Teksty gov.pl mają licencję CC BY-SA 4.0. Podajemy źródło i licencję, a treść cytujemy.
- **Sprostowanie.** Wcześniejsza ocena mówiła, że alerty nie podają obszaru. To prawda o liście, ale nie o artykułach. Każda wysyłka ma w artykule zdanie „Alert RCB został wysłany do odbiorców na terenie…”, a przy zagrożeniach z powietrza także godzinę i komunikat o zakończeniu.
- **Sprawdzenie.** W 36 wpisach z 25.11–21.12.2026 były 34 alerty. Reguły odczytały obszar we wszystkich. Dwa pozostałe wpisy (stopnie alarmowe, komunikat o smogu) nie są alertami RCB i ich nie pokazujemy.
- **Zasady.** Odczyt jest ścisły i bez AI ([`rcb.rs`](../importer/src/rcb.rs)). Jeśli choć jedna nazwa lub blok jest niejasny, cały artykuł pokazujemy bez przypisania do powiatu, a w każdym powiecie jest o tym informacja. W danym powiecie decyduje najnowsza wiadomość. Bez komunikatu o zakończeniu zagrożenie z powietrza pokazujemy przez 24 godziny i piszemy, że to nasza zasada.
- **Treningi syren** są osobno, poza mapą i licznikiem alertów.
- **Ograniczenia.** Czytamy listę co 10 minut, a gov.pl może podać kopię sprzed 10 minut. Alert o ataku trwa czasem krócej. Radarek nie zastępuje SMS-a od RCB. Zmiana układu artykułu przeniesie alerty na listę bez obszaru.

## alerts.in.ua, alarmy na Ukrainie

Sprawdzone 23 grudnia 2026.

- **Pochodzenie.** Wolontariacki serwis [alerts.in.ua](https://alerts.in.ua/), [dokumentacja API](https://devs.alerts.in.ua/). Alarmy ogłaszają władze ukraińskie, a serwis je zbiera.
- **Warunki.** Osobisty token, 8–10 zapytań na minutę z jednego adresu IP, dla publicznego serwisu wyłącznie przez własny serwer. Dokumentacja nie mówi, jak podpisać źródło, więc podajemy nazwę i link. API nie wolno używać w infrastrukturze krytycznej.
- **Zakres.** Alarmy ogłaszane są głównie dla rejonów, rzadziej dla obwodów, gmin (hromad) i miast. Każdy ma poziom: czerwony lub żółty. Rodzaj zagrożenia jest osobnym polem i często go brakuje. Pole `location_oblast_uid` przy rejonie powtarza numer rejonu, więc obwód bierzemy z własnej listy.
- **Polska.** Według [raportu serwisu](https://api.alerts.in.ua/v3/alerts/active.md) polskie alerty pochodzą z RCB i dotyczą województw. Czytamy RCB sami, dla powiatów, więc ich nie bierzemy.
- **Porównanie z RCB (nie publikujemy).** Od 24 listopada do 22 grudnia 2026 alarm w obwodzie wołyńskim lub lwowskim trwał przez około 7% czasu. Podczas takiego alarmu wyszło 28 z 29 odczytanych komunikatów RCB o ataku lub zagrożeniu, zwykle około 24 minut po jego początku. W drugą stronę: z 91 okresów alarmu komunikat RCB z podaną godziną wyszedł podczas 22. Próba jest mała, komunikaty z jednej nocy zależą od siebie, a wpisy RCB bez godziny pominęliśmy. To nie pozwala przewidywać polskich alertów.

## NEPTUN, drony nad Ukrainą

Sprawdzone 29 grudnia 2026.

- **Pochodzenie.** Ukraiński serwis [NEPTUN](https://neptun.in.ua/about), [dokumentacja API](https://neptun.in.ua/developers). Zbiera komunikaty władz obwodowych, Sił Powietrznych i innych otwartych źródeł z Telegrama, a pozycje wyznacza AI.
- **Warunki.** [Regulamin API](https://neptun.in.ua/api-terms) z 9 lipca 2026 pozwala na użycie bez klucza, także komercyjne. Wymaga widocznego linku przy danych, informacji, że to nie jest oficjalne ostrzeżenie, i najwyżej jednego zapytania REST na 5 sekund.
- **Zakres.** Dwa odczyty z wieczora 29.12 miały 27 i 21 zgłoszeń, prawie same drony. Typ `fpv` jest w danych i w SDK, choć brakuje go w dokumentacji. Żadnego drona nie było wtedy przy Polsce.
- **Odrzucone.** Cele na oficjalnej mapie [map.ukrainealarm.com](https://map.ukrainealarm.com/) widać dopiero po zalogowaniu. [War Monitor](https://war-monitor.org/en/) nie podaje API ani warunków.

## Pozostałe

- **RSO.** [Eksport XML](https://komunikaty.tvp.pl/komunikatyxml/wszystkie/wszystkie/0?_format=xml) działa, a jego warunki opisuje [przetwarzanie danych](przetwarzanie-danych.md). W odczycie z 22.12 były 73 komunikaty, głównie susza i jakość powietrza, które częściowo powtarzają IMGW i GIOŚ.
- **GDDKiA.** Dawny serwer `archiwum.gddkia.gov.pl` nadal nie odpowiada. Bieżące zdarzenia z dróg krajowych podaje [Krajowy Punkt Dostępowy](https://kpd.gddkia.gov.pl/index.php/pl/metadane-datex/) w DATEX II przez SOAP, po rejestracji i z certyfikatem klienta. [Warunki](https://kpd.gddkia.gov.pl/index.php/pl/warunki-ponownego-wykorzystania-danych) wymagają nazwy źródła, daty i godziny pobrania oraz informacji o przetworzeniu. Samych danych nie widzieliśmy.
- **Zakazy wstępu do lasów.** [RSS](https://zakazywstepu.bdl.lasy.gov.pl/zakazy/Home/GetProhibitionsRSS) miał 22.12 51 zakazów z leśnictwem, numerami oddziałów i terminem. Usługa mapowa z granicami odpowiada nam HTTP 403. Warto sprawdzić ponownie w sezonie pożarowym.
- **PAA.** Usługa WFS zwróciła 72 stacje z mocą dawki. To pomiary, a ich interpretacja jako zagrożenia należałaby do nas, więc ich nie dodajemy.

## Granice zlewni dla ostrzeżeń hydrologicznych

Ostrzeżenia hydro oznaczamy na całym województwie, bo nie znaleźliśmy otwartych granic pasujących do kodów `kod_zlewni`.

- **Kody są własnym podziałem IMGW** (np. `Z_K_LU_26636`): typ obszaru, biuro, województwo i numer hydrograficzny, czasem z literą. Żaden sprawdzony otwarty zbiór ich nie zawiera.
- **Plik aplikacji hydro.imgw.pl** pasował do wszystkich 68 kodów z 21.12, ale nie ma otwartej licencji. Bez zgody IMGW go nie użyjemy.
- **Geobaza planów gospodarowania wodami** ([zbiór 599](https://dane.gov.pl/pl/dataset/599), CC BY 4.0) pozwoliła odtworzyć 24 z 68 obszarów. Przy sześciu kodach numer obejmuje znacznie więcej niż ostrzeżenie, w jednym przypadku około 118 razy. Częściowa warstwa wprowadzałaby w błąd.
- **Co dalej.** Zapytać IMGW o warunki użycia granic obszarów ostrzeżeń.
