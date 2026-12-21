import { useState } from 'react';

const KEY = 'radarek/powiat';

/** Storage may be off (private mode, blocked site data): the page works without it. */
export function readHome(hasArea: (code: string) => boolean): string | null {
  try {
    const code = localStorage.getItem(KEY);
    return code && hasArea(code) ? code : null;
  } catch {
    return null;
  }
}

/** The county this browser opens with. It stays on the device and is never sent. */
export function useHomeCounty(hasArea: (code: string) => boolean) {
  const [home, setHome] = useState(() => readHome(hasArea));
  /** False when the browser refused to keep it. */
  const save = (code: string | null): boolean => {
    try {
      if (code) localStorage.setItem(KEY, code);
      else localStorage.removeItem(KEY);
    } catch {
      return false;
    }
    setHome(code);
    return true;
  };
  return [home, save] as const;
}
