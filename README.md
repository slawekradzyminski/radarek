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

## Źródła do sprawdzenia

- [Ostrzeżenia IMGW](https://api.dane.gov.pl/1.4/datasets/919) i [archiwum](https://api.dane.gov.pl/1.4/datasets/922)
- [Alert RCB](https://www.gov.pl/web/rcb/alert-rcb---najwazniejsze-pytania-i-odpowiedzi)
- [Dokumentacja alerts.in.ua](https://devs.alerts.in.ua/)

Przed integracją trzeba ustalić warunki wykorzystania każdego źródła. Repozytorium zawiera wyłącznie przykłady syntetyczne. Tokeny i dane lokalne przechowuj poza repozytorium.

## Licencja

Kod projektu jest udostępniany na licencji [Apache 2.0](LICENSE). Dane zewnętrzne podlegają warunkom swoich dostawców.
