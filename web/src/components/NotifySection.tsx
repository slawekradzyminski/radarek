import { useEffect, useState } from 'react';
import type { PushState } from '../hooks/usePush';
import { PUSH_ERRORS } from '../model/push';
import type { AreaInfo } from '../types';
import { BellIcon } from './Icons';

interface Props {
  push: PushState;
  area: AreaInfo | null;
  nameOf: (code: string) => string;
  onDone: (message: string) => void;
}

/** "Powiadamiaj mnie" under the answer for a county, and the way to turn it off from anywhere. */
export function NotifySection({ push, area, nameOf, onDone }: Props) {
  const [open, setOpen] = useState(false);
  const { support, county, busy, unsure, error } = push;
  // What it says is about one county.
  useEffect(() => {
    setOpen(false);
    push.clearError();
  }, [area?.teryt]);
  if (!area && !county) return null;

  const here = !!area && county === area.teryt;
  const label = !county ? 'Powiadamiaj mnie' : unsure ? 'Powiadomienia: brak potwierdzenia' : here ? 'Powiadomienia włączone' : `Powiadomienia: ${nameOf(county)}`;
  const turnOn = async () => {
    if (await push.turnOn(area!.teryt)) {
      setOpen(false);
      onDone(county ? `Powiadomienia zmienione na: ${area!.label}` : 'Włączono. Wysłaliśmy wiadomość próbną');
    }
  };
  const turnOff = async () => {
    if (await push.turnOff()) {
      setOpen(false);
      onDone('Powiadomienia wyłączone');
    }
  };

  return (
    <section className="notify" aria-label="Powiadomienia">
      <button className="btn" id="notify" type="button" aria-expanded={open} aria-controls="notify-panel" onClick={() => setOpen(!open)}>
        <BellIcon on={!!county} />
        {label}
      </button>
      {open && (
        <div className="notify__panel" id="notify-panel">
          {support === 'no' && <p>Ta przeglądarka nie obsługuje powiadomień. Zaktualizuj ją albo otwórz Radarka w innej.</p>}
          {support === 'ios' && (
            <>
              <p>Na iPhonie i iPadzie powiadomienia działają po dodaniu Radarka do ekranu początkowego:</p>
              <ol>
                <li>W Safari dotknij „Udostępnij”, a potem „Do ekranu początkowego”.</li>
                <li>Otwórz Radarka z nowej ikony i wybierz powiat.</li>
                <li>Dotknij „Powiadamiaj mnie”.</li>
              </ol>
            </>
          )}
          {support === 'yes' && (
            <>
              {county && unsure && (
                <p className="notify__error" role="alert">
                  Radarek nie potwierdził zapisu, więc powiadomienia mogą nie przychodzić. Spróbujemy ponownie, gdy wrócisz na tę stronę. Możesz też je wyłączyć i włączyć jeszcze raz.
                </p>
              )}
              {!county && (
                <p>
                  Damy znać na tym urządzeniu, gdy pojawi się nowe ostrzeżenie: <strong>{area!.label}</strong>.
                </p>
              )}
              {here && <p>Powiadomienia przychodzą na to urządzenie dla: {area.label}.</p>}
              {county && !here && area && <p>Powiadomienia są włączone dla: {nameOf(county)}. Na jednym urządzeniu działa jeden powiat.</p>}
              <ul>
                <li>Alerty RCB i odwołania zagrożeń z powietrza.</li>
                <li>Ostrzeżenia IMGW 2. i 3. stopnia, bez suszy.</li>
              </ul>
              <p>
                <strong>Nie zastępują SMS-ów od RCB.</strong> Przychodzą zwykle kilka minut po publikacji, czasem później albo wcale. Nie wysyłamy informacji „Atak powietrzny na Ukrainę” ani alertów, w których nie rozpoznaliśmy powiatu.
              </p>
              {error && (
                <p className="notify__error" role="alert">
                  {PUSH_ERRORS[error]}
                </p>
              )}
              <div className="notify__actions">
                {area && !here && (
                  <button className="btn btn--main" id="notify-on" type="button" disabled={busy} onClick={turnOn}>
                    {county ? `Zmień na: ${area.label}` : 'Włącz powiadomienia'}
                  </button>
                )}
                {county && (
                  <button className="btn" id="notify-off" type="button" disabled={busy} onClick={turnOff}>
                    Wyłącz powiadomienia
                  </button>
                )}
              </div>
              <p className="notify__small">
                Zapisujemy adres nadany przez przeglądarkę i powiat, bez konta i numeru telefonu. <a href="/prywatnosc#powiadomienia">Więcej o danych</a>
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
