import { useCallback, useRef, useState } from 'react';
import { communesOf } from '../model/search';
import type { AreaInfo } from '../types';
import { readPatiently } from '../app/reading';

/** Counties and cities, and from the first use of the search also communes. */
export function useCommunes(areas: AreaInfo[]) {
  const [communes, setCommunes] = useState<AreaInfo[]>([]);
  const asked = useRef(false);
  const load = useCallback(() => {
    if (asked.current) return;
    asked.current = true;
    readPatiently('/geo/gminy.json')
      .then((list) => setCommunes(communesOf(list as [string, string][], areas)))
      .catch((err) => {
        // The search still knows the counties; the next use tries again.
        console.warn('communes failed', err);
        asked.current = false;
      });
  }, [areas]);
  return { places: communes.length ? [...areas, ...communes] : areas, load };
}
