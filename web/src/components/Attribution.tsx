import { PROCESSING_DOC } from '../app/config';
import type { Source } from '../types';

/** Source attribution, scope and how the data is processed (live mode). */
export function Attribution({ sources }: { sources: Source[] }) {
  const hydro = sources.some((s) => s.category === 'hydro');
  const air = sources.some((s) => s.category === 'air');
  const ext = { target: '_blank', rel: 'noopener' };
  return (
    <section className="attribution" id="attribution" aria-label="Źródło danych">
      <p className="coverage" id="coverage">
        <strong>Zakres:</strong> ostrzeżenia meteorologiczne IMGW-PIB dla powiatów i miast na prawach powiatu
        {hydro
          ? ' oraz ostrzeżenia hydrologiczne IMGW-PIB dla województw i zlewni rzek (na mapie zaznaczone całe województwo, bez wskazania powiatów). Komunikaty Alert RCB nie są jeszcze podłączone.'
          : '. Ostrzeżenia hydrologiczne i komunikaty Alert RCB nie są jeszcze podłączone.'}
        {air && ' Do tego powiadomienia GIOŚ o przekroczeniu poziomu informowania lub alarmowego na stacjach pomiarowych. Pożary lasów i zagrożenia z powietrza nie są podłączone.'}
      </p>
      <p>Źródłem pochodzenia danych jest Instytut Meteorologii i Gospodarki Wodnej – Państwowy Instytut Badawczy.</p>
      <p>Dane Instytutu Meteorologii i Gospodarki Wodnej – Państwowego Instytutu Badawczego zostały przetworzone.</p>
      {air && (
        <p id="attribution-gios">
          Źródło danych: GIOŚ - EKOINFONET (
          <a href="https://creativecommons.org/licenses/by/4.0/deed.pl" {...ext}>
            CC BY 4.0
          </a>
          ). Pokazujemy wybrane pola najnowszych powiadomień, a dane przetworzyliśmy. Czas pomiaru i publikacji jest na każdej karcie.
        </p>
      )}
      <details className="processing">
        <summary>Jak przetwarzamy dane</summary>
        <ul>
          <li>
            Co 10 minut pobieramy listy ostrzeżeń meteorologicznych{hydro ? ' i hydrologicznych' : ''} z{' '}
            <a href="https://danepubliczne.imgw.pl/" {...ext}>
              danepubliczne.imgw.pl
            </a>
            . Każde źródło ma własny status: błąd jednego nie zmienia danych drugiego.
          </li>
          <li>Nazwę zjawiska, stopień, prawdopodobieństwo, treść, biuro, komentarz i opis zlewni pokazujemy bez zmian. Pomijamy tylko komentarz „Brak.”.</li>
          <li>Kody TERYT z ostrzeżeń meteorologicznych łączymy z uproszczonymi granicami powiatów z PRG (GUGiK). Kodu, którego nie ma w PRG, nie zgadujemy.</li>
          {hydro && (
            <li>
              Ostrzeżenia hydrologiczne IMGW podaje dla województw i zlewni rzek. Nazwę województwa łączymy z jednym z 16 województw PRG, a inną nazwę
              zostawiamy bez przypisania. Na mapie zaznaczamy całe województwo z liczbą ostrzeżeń. Nie przypisujemy ich do powiatów. Termin „9999-12-31” pokazujemy jako „Do
              odwołania”.
            </li>
          )}
          {air && (
            <li>
              Listę powiadomień GIOŚ pobieramy dwa razy na godzinę z{' '}
              <a href="https://powietrze.gios.gov.pl/pjp/content/api" {...ext}>
                API GIOŚ
              </a>
              . Stację łączymy z powiatem według spisu stacji GIOŚ i zaznaczamy ją na mapie, bez kolorowania powiatu. GIOŚ nie podaje końca
              powiadomienia, więc stosujemy własną zasadę: pokazujemy je jako najnowsze do następnego powiadomienia tej stacji o tym samym zanieczyszczeniu, najwyżej 27 godzin od publikacji i 48 godzin po pomiarze.
            </li>
          )}
          <li>IMGW nie numeruje wersji. Nową wersję zapisujemy, gdy zmieni się treść, stopień, termin lub obszar. Historia zmian to nasze porównanie kolejnych odczytów, a „Pokaż zmiany w treści” zaznacza słowa dodane i usunięte, bez interpretacji.</li>
          <li>Ostrzeżenie, które zniknie z listy przed końcem terminu, oznaczamy jako „zniknęło z listy wydawcy”. Nie jest to odwołanie.</li>
          <li>Nieudany lub niepoprawny odczyt nie zmienia danych. Po 90 minutach bez poprawnego odczytu oznaczamy je jako nieaktualne.</li>
          <li>Czas pokazujemy w czasie polskim. Odczyty przechowujemy przez 48 godzin.</li>
          <li>Błędną wersję danych możemy wycofać do wersji z ostatnich 48 godzin. Do czasu wznowienia odczytów dane się nie zmieniają i po 90 minutach są oznaczone jako nieaktualne.</li>
        </ul>
      </details>
      <p>
        <a href={PROCESSING_DOC} {...ext}>
          Pełny opis i kod na GitHubie
        </a>
      </p>
    </section>
  );
}
