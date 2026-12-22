# Fikcyjne odpowiedzi IMGW meteo

Pliki mają kształt odpowiedzi `https://danepubliczne.imgw.pl/api/data/warningsmeteo` odczytanej 21.12.2026: tablica obiektów z polami `id`, `nazwa_zdarzenia`, `stopien`, `prawdopodobienstwo`, `obowiazuje_od`, `obowiazuje_do`, `opublikowano`, `tresc`, `komentarz`, `biuro` i `teryt`. Czasy są zapisane w czasie polskim, bez strefy. Treści, identyfikatory i biuro są fikcyjne. Nie zawierają danych IMGW.

| Plik | Przypadek |
|---|---|
| `01-dwa-ostrzezenia.json` | Mgła w trzech powiatach Małopolski i mróz z kodem `0201` (zero wiodące) |
| `02-aktualizacja.json` | Mgła w nowej wersji: wyższy stopień, nowa treść, dodany powiat krakowski (`1206`) |
| `03-bez-mgly.json` | Mgła znika z listy przed końcem terminu |
| `pusta-lista.json` | Poprawna pusta lista |
| `brak-ostrzezen.json` | Komunikat, który IMGW odsyła zamiast pustej listy (kształt z 22.12.2026) |
| `zly-teryt.json` | Kod obszaru, który nie jest kodem TERYT powiatu |
| `uszkodzony.json` | Ucięty JSON |
