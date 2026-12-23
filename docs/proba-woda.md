# Próba: strona `/woda`

Stan z 22 grudnia 2026. Strona powstała lokalnie, ale **została porzucona**. Nie trafiła na `main` ani na radarek.pl, a jej kod usunięto. Ten opis zostaje, żeby nie powtarzać tej samej pracy.

## Co miała robić

Po wyborze miejscowości pokazywała komunikaty powiatowego sanepidu o wodzie z ostatniego roku: tytuł, datę i link do oryginału. Nie oceniała, czy wodę można pić.

## Dlaczego jej nie ma

Człowiek pyta „czy mogę pić wodę z kranu?”, a dostawał listę urzędowych tytułów i radę, żeby sprawdził sam. Z tytułów 526 komunikatów z ostatnich 30 dni wynikało (zgrubny podział według słów):

| Co mówi tytuł | Komunikaty |
|---|---|
| woda przydatna, zgodna z normą lub lepsza | 113 |
| przekroczona norma lub gorsza jakość | 82 |
| brak przydatności | 13 |
| przydatność warunkowa | 5 |
| nie wiadomo, np. „Komunikat w sprawie jakości wody” | 313 |

Zakaz lub warunkową przydatność było widać w tytułach tylko 15 stacji. Brak komunikatu nie oznacza dobrej wody, więc większość osób nie dostałaby odpowiedzi.

## Co wiemy o źródle

- **Adresy.** [Lista GIS](https://www.gov.pl/web/gis/stacje-sanitarno-epidemiologiczne) prowadzi do 318 stacji, wszystkie są na gov.pl. Teksty mają licencję CC BY-SA 4.0.
- **Zasięg.** Listę komunikatów dało się czytać w 312 stacjach. W pierwszym pomiarze 264 stacje (83%) miały czytelny komunikat o wodzie z ostatniego roku. 37 stacji zbiera informacje o wodzie na osobnej stronie, której program nie czytał.
- **Układ.** Lista ma 10 wpisów na stronie i jeden z dwóch układów HTML. Część stacji nie podaje dat, a usunięta strona gov.pl zwraca kod 200 i stronę główną.
- **Daty w treści.** Trzeba pomijać daty aktów prawnych. Rozporządzenie o jakości wody z 22 maja 2026 r. jest cytowane w wielu komunikatach i było brane za datę wpisu.
- **Limit.** gov.pl odpowiada HTTP 429 na szybki odczyt wielu stron. Z tego samego serwisu czytamy alerty RCB, więc masowy odczyt mógłby im zaszkodzić. Limity Cloudflare nie były przeszkodą.

## Woda w RSO

RSO, które już czytamy, ma komunikaty lepsze od list sanepidów: podają decyzję, miejscowości, liczbę osób i zalecenia. W odczycie z 22 grudnia było ich 6, ale **wszystkie z województwa warmińsko-mazurskiego**, w tym dwa o pełnym odwołaniu. Ograniczenia lub zalecenia nadal dotyczyły dwóch wodociągów: Karnity i Żytkiejmy. To za mało na stronę dla całej Polski.

Komunikat o problemie zostaje na liście także po odwołaniu (tak było z Krekolami i DPS Olsztynek), więc trzeba by łączyć wpisy po nazwie strefy.

## Kiedy można wrócić

Gdy da się powiedzieć konkretnie: „Nie pij wody z wodociągu X. Dotyczy wsi A i B. Zakaz od 2 grudnia, nieodwołany”. Do tego trzeba czytać treść, a czasem PDF, i łączyć zakaz z odwołaniem. Tego nie sprawdzono. Rozsądny próg to pewny odczyt decyzji, miejscowości i odwołania w co najmniej 90 na 100 komunikatów z różnych stacji. Błędne „zakaz odwołany” byłoby gorsze niż brak strony.

## Wniosek dla kolejnych stron

Przed budową sprawdzamy na prawdziwych danych, czy źródło pozwala dać konkretną odpowiedź, a nie tylko link.
