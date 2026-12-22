import { useEffect, useRef } from 'react';
import { LIVE, PROCESSING_DOC } from '../app/config';

const A = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener">
    {children}
  </a>
);

/** Whose data the map shows, behind a small button in its corner. */
export function MapSources() {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const el = details.current!;
      if (!el.open || (e instanceof KeyboardEvent ? e.key !== 'Escape' : el.contains(e.target as Node))) return;
      const inside = el.contains(document.activeElement);
      el.open = false;
      if (inside) el.querySelector('summary')!.focus();
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details className="map-sources" ref={details}>
      <summary>Źródła danych</summary>
      <ul>
        {LIVE && (
          <>
            <li>
              Ostrzeżenia: <A href="https://danepubliczne.imgw.pl/">IMGW-PIB</A> (<A href={PROCESSING_DOC}>dane przetworzone</A>)
            </li>
            <li>
              Obszary i stany rzek: <A href="https://hydro.imgw.pl/">IMGW-PIB</A> (<A href={PROCESSING_DOC}>dane przetworzone</A>)
            </li>
            <li>
              Alerty: <A href="https://www.gov.pl/web/rcb/komunikaty">RCB</A>
            </li>
            <li>
              Powietrze: <A href="https://powietrze.gios.gov.pl/">GIOŚ - EKOINFONET</A>
            </li>
          </>
        )}
        <li>
          Granice: <A href="https://www.geoportal.gov.pl/pl/dane/panstwowy-rejestr-granic-prg/">PRG, GUGiK</A> (uproszczone)
        </li>
        <li>
          Rzeki: <A href="https://www.geoportal.gov.pl/pl/dane/baza-danych-obiektow-ogolnogeograficznych-bdoo/">BDOO, GUGiK</A> (uproszczone)
        </li>
        <li>
          Sąsiedzi: <A href="https://www.naturalearthdata.com/">Natural Earth</A> (uproszczone)
        </li>
      </ul>
    </details>
  );
}
