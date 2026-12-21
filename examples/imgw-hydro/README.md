# Fikcyjne odpowiedzi API IMGW hydro

Pliki mają kształt odpowiedzi https://danepubliczne.imgw.pl/api/data/warningshydro (stan z 21.12.2026), ale treść, numery, biura i kody zlewni są fikcyjne. Używają ich testy [`importer/tests/imgw_hydro.rs`](../../importer/tests/imgw_hydro.rs).

| Plik | Co sprawdza |
|---|---|
| `01-dwa-ostrzezenia.json` | Susza bez terminu końca (`9999-12-31`) w dwóch województwach i wezbranie w jednym. |
| `02-aktualizacja.json` | Te same obszary suszy w innej kolejności (bez nowej wersji). Wezbranie z nową treścią i województwem podkarpackim. |
| `03-bez-suszy.json` | Susza znika z listy. |
| `nieznane-wojewodztwo.json` | Województwo spoza PRG zostaje bez przypisania. |
| `bez-numeru.json` | Ostrzeżenie bez numeru odrzuca całą odpowiedź. |
