// What this browser can do about notifications, and what to say about it.

/** What the page can offer. `ios`: only after it is added to the home screen. */
export type PushSupport = 'yes' | 'ios' | 'no';

export interface Device {
  userAgent: string;
  touchPoints: number;
  standalone: boolean;
  /** Service workers, push and notifications are all there. */
  api: boolean;
}

/** An iPad says it is a Mac, but no Mac has a touch screen. */
export const isIos = (d: Pick<Device, 'userAgent' | 'touchPoints'>) => /iPhone|iPad|iPod/.test(d.userAgent) || (/Macintosh/.test(d.userAgent) && d.touchPoints > 1);

export function pushSupport(d: Device): PushSupport {
  if (d.api) return 'yes';
  return isIos(d) && !d.standalone ? 'ios' : 'no';
}

export type PushError = 'denied' | 'not_delivered' | 'too_many_requests' | 'blocked' | 'failed';

export const PUSH_ERRORS: Record<PushError, string> = {
  denied: 'Przeglądarka blokuje powiadomienia z Radarka. Zezwól na nie w ustawieniach tej strony i spróbuj ponownie.',
  not_delivered: 'Wiadomość próbna nie dotarła, więc powiadomienia są wyłączone. Spróbuj ponownie za chwilę.',
  too_many_requests: 'Za dużo prób. Spróbuj ponownie za minutę.',
  blocked: 'Ta przeglądarka nie pozwoliła włączyć powiadomień. W trybie prywatnym zwykle nie działają.',
  failed: 'Nie udało się połączyć z Radarkiem. Spróbuj ponownie za chwilę.',
};

/** What our server last confirmed to this browser. */
export interface Confirmed {
  endpoint: string;
  at: number;
}

const CONFIRM_MS = 24 * 3_600_000;

/** Another address at once, the same one once a day. */
export const confirmDue = (last: Confirmed | null, endpoint: string, now: number): boolean =>
  last?.endpoint !== endpoint || !(now - last.at < CONFIRM_MS && now >= last.at);
