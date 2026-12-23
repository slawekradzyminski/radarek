import { COLORS, UKRAINE } from '../app/config';

const COMBOS = [['meteo', 'rcb'], ['meteo', 'hydro'], ['rcb', 'hydro'], ['meteo', 'rcb', 'hydro']];

/** SVG patterns for counties covered by several kinds of alerts or by stale data. */
export function Patterns() {
  return (
    <svg id="patterns" width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <defs>
        {COMBOS.map((c) => {
          const w = 7 * c.length;
          return (
            <pattern key={c.join('-')} id={`p-${c.join('-')}`} patternUnits="userSpaceOnUse" width={w} height={w} patternTransform="rotate(45)">
              {c.map((k, i) => (
                <rect key={k} x={i * 7} width="7" height={w} fill={COLORS[k].fill} />
              ))}
            </pattern>
          );
        })}
        {Object.entries(COLORS).map(([k, c]) => (
          <pattern key={k} id={`p-stale-${k}`} patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(45)">
            <rect width="8" height="8" fill={c.fill} opacity=".45" />
            <rect width="3" height="8" fill="#64748B" opacity=".55" />
          </pattern>
        ))}
        {Object.entries(UKRAINE).map(([k, c]) => (
          <pattern key={k} id={`p-ua-${k}`} patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(-45)">
            <rect width="8" height="8" fill={c.fill} opacity=".3" />
            <rect width={k === 'red' ? 5 : 3} height="8" fill={c.fill} />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}
