import { CONTACT } from '../app/config';

/** Where to write about the page itself; never a place to report a danger. */
export const Contact = () => (
  <>
    <p className="contact">
      Kontakt w sprawie Radarka: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. W nagłym wypadku dzwoń pod 112.
    </p>
    <p className="contact">
      <a href="/prywatnosc">Polityka prywatności</a>
    </p>
  </>
);
