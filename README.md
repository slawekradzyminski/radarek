# Radarek

Radarek to projekt otwartej aplikacji do śledzenia ostrzeżeń publicznych w Polsce. Pierwszy cel to odpowiedź na pytanie „Co zmieniło się w komunikacie dla mojego powiatu?”.

Projekt jest w przygotowaniu. Nie dostarcza bieżących ostrzeżeń. Oficjalne informacje publikuje m.in. [Rządowe Centrum Bezpieczeństwa](https://www.gov.pl/web/rcb).

## Pierwszy scenariusz

W [fikcyjnym przykładzie](examples/history.json) komunikat obejmuje jeden obszar. Aktualizacja dodaje drugi, a odwołanie zamyka zdarzenie. Odbiorca z drugiego obszaru powinien zobaczyć tylko aktualizację i odwołanie. Powtórne wczytanie pliku nie powinno dublować zdarzeń.

Planowany moduł w Rust zachowa oryginał, źródło, identyfikator i chronologię. AI pomoże dopasować nazwy obszarów i opisać różnice. Opis AI będzie wyraźnie oddzielony od tekstu źródłowego. Brak danych nie oznacza odwołania ostrzeżenia.

## Źródła do sprawdzenia

- [Ostrzeżenia IMGW](https://api.dane.gov.pl/1.4/datasets/919) i [archiwum](https://api.dane.gov.pl/1.4/datasets/922)
- [Alert RCB](https://www.gov.pl/web/rcb/alert-rcb---najwazniejsze-pytania-i-odpowiedzi)
- [Dokumentacja alerts.in.ua](https://devs.alerts.in.ua/)

Przed integracją trzeba ustalić warunki wykorzystania każdego źródła. Repozytorium zawiera wyłącznie przykłady syntetyczne. Tokeny i dane lokalne przechowuj poza repozytorium.

## Licencja

Kod projektu jest udostępniany na licencji [Apache 2.0](LICENSE). Dane zewnętrzne podlegają warunkom swoich dostawców.
