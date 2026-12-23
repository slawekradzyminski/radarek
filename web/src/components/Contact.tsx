import { CONTACT } from '../app/config';

/** Where to write about the page itself; never a place to report a danger. And who counts the visits. */
export const Contact = () => (
  <>
    <p className="contact">
      Kontakt w sprawie Radarka: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. W nagłym wypadku dzwoń pod 112.
    </p>
    <p className="contact" id="statystyki">
      Odwiedziny liczy Cloudflare Web Analytics, bez plików cookie. Dostaje adres otwartej strony, a w nim może być nazwa wybranego miejsca.
    </p>
  </>
);
