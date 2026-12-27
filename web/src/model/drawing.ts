// Shapes of a GeoJSON file as SVG paths, for the small maps of the pages.

type Rings = number[][][];
type Shape = { type: 'Polygon'; coordinates: Rings } | { type: 'MultiPolygon'; coordinates: Rings[] } | { type: 'MultiLineString'; coordinates: Rings };
export type Point = (at: number[]) => [number, number];
export interface Drawn<P> {
  props: P;
  d: string;
  /** x0, y0, x1, y1 on the drawing. */
  box: [number, number, number, number];
}

/** The file without its points, which mark places for names. */
export function shapesOnly(file: unknown): unknown {
  return { features: (file as { features: { geometry: { type: string } }[] }).features.filter((f) => f.geometry.type !== 'Point') };
}

/** 100 units to a degree of latitude, from the top left corner; a degree of longitude is shorter, as at `middle`. */
export function projection(lon0: number, lat0: number, middle: number): Point {
  const x = 100 * Math.cos((middle * Math.PI) / 180);
  return ([lon, lat]) => [(lon - lon0) * x, (lat0 - lat) * 100];
}

export function drawn<P>(file: unknown, point: Point): Drawn<P>[] {
  return (file as { features: { properties: P; geometry: Shape }[] }).features.map((f) => {
    const box: Drawn<P>['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    const polygons = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
    const end = f.geometry.type === 'MultiLineString' ? '' : 'Z';
    const d = polygons
      .flat()
      .map((ring) => {
        const at = ring.map((c) => {
          const [x, y] = point(c);
          box[0] = Math.min(box[0], x);
          box[1] = Math.min(box[1], y);
          box[2] = Math.max(box[2], x);
          box[3] = Math.max(box[3], y);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        return `M${at.join('L')}${end}`;
      })
      .join('');
    return { props: f.properties, d, box };
  });
}
