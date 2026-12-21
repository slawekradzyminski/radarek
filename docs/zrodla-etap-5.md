# Etap 5: ocena kolejnych źródeł

Stan sprawdzony 21 grudnia 2026. Nowa warstwa trafia na mapę dopiero wtedy, gdy znamy jej pochodzenie, warunki publikacji, zakres oraz zasady aktualizacji i odwołań.

| Źródło | Decyzja | Powód |
|---|---|---|
| GIOŚ, jakość powietrza | **podłączone** | otwarta licencja, publiczne API, znana stacja i powiat |
| Lasy Państwowe / IBL, zagrożenie pożarowe lasów | **odłożone** | zgłoszenie do BDL wysłane 21.12.2026, czekamy na odpowiedź, a sezon jest zamknięty |
| Alert RCB, zagrożenia z powietrza | **niepodłączone** | brak znalezionego API, obszar i czas tylko w treści artykułu |
| Regionalny System Ostrzegania | **niepodłączone** | dawny adres XML nie działa, nie znaleziono innego |
| GDDKiA, utrudnienia na drogach | **niepodłączone** | licencja CC0, ale serwer z danymi nie odpowiada |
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
- **Co dalej.** Zgłoszenie wysłane 21 grudnia 2026. Pytamy w nim o warunki, podpis IBL, terminy sezonu, godziny aktualizacji i zalecaną usługę. Warstwę podłączymy po odpowiedzi, przed wiosną 2027.

## Zagrożenia z powietrza i Alert RCB

RCB publikuje komunikaty jako artykuły na gov.pl, np. [Alert RCB o zagrożeniu z powietrza](https://www.gov.pl/web/rcb/alert-rcb---zagrozenie-z-powietrza2). Teksty serwisu mają licencję CC BY-SA 4.0, więc przeszkodą nie jest licencja. Nie znaleźliśmy API ani kanału z obszarem, początkiem, końcem i odwołaniem. Odczytywanie ich z tekstu mogłoby pokazać nieaktualne zagrożenie albo zły powiat, a przy zagrożeniu z powietrza to błąd nie do przyjęcia. alerts.in.ua wymaga tokena, a warunki dalszego udostępniania danych dla Polski są nieznane. Warstwa wymaga odpowiedzi RCB.

Sprawdzone ponownie 21 grudnia 2026: RCB ma w dane.gov.pl [dwa zbiory](https://dane.gov.pl/pl/institution/91,rzadowe-centrum-bezpieczenstwa), oba z dokumentami z 2017 roku i bez alertów. Dawny serwis `alert.rcb.gov.pl` przekierowuje na gov.pl. Pełne treści alertów są na [liście komunikatów RCB](https://www.gov.pl/web/rcb/komunikaty), ale to strona HTML bez RSS. Alert o wietrze z 19/20.12 i alerty o zagrożeniu z powietrza z 19.12 nie podają na niej obszaru, więc nie da się ich przypisać do powiatów.

## Pozostałe

- **RSO.** Adres `komunikaty.tvp.pl` z plikami XML zwraca 404. [Strona MSWiA](https://www.gov.pl/web/mswia/regionalny-system-ostrzegania) nie podaje zamiennika.
- **GDDKiA.** [Zbiór 2752](https://dane.gov.pl/pl/dataset/2752) jest na licencji CC0 1.0. Serwer `archiwum.gddkia.gov.pl` nie odpowiedział w dwóch próbach. Dane dotyczą dróg krajowych, nie ostrzeżeń dla powiatu.
- **PAA.** Usługa WFS zwróciła 72 stacje z mocą dawki. To pomiary, a ich interpretacja jako zagrożenia należałaby do nas, więc ich nie dodajemy.

## Granice zlewni dla ostrzeżeń hydrologicznych

Ostrzeżenia hydro oznaczamy na całym województwie, bo nie znaleźliśmy otwartych granic pasujących do kodów `kod_zlewni`.

- **Kody są własnym podziałem IMGW** (np. `Z_K_LU_26636`): typ obszaru, biuro, województwo i numer hydrograficzny, czasem z literą. Żaden sprawdzony otwarty zbiór ich nie zawiera.
- **Plik aplikacji hydro.imgw.pl** pasował do wszystkich 68 kodów z 21.12, ale nie ma otwartej licencji. Bez zgody IMGW go nie użyjemy.
- **Geobaza planów gospodarowania wodami** ([zbiór 599](https://dane.gov.pl/pl/dataset/599), CC BY 4.0) pozwoliła odtworzyć 24 z 68 obszarów. Przy sześciu kodach numer obejmuje znacznie więcej niż ostrzeżenie, w jednym przypadku około 118 razy. Częściowa warstwa wprowadzałaby w błąd.
- **Co dalej.** Zapytać IMGW o warunki użycia granic obszarów ostrzeżeń.
