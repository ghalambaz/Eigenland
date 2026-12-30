import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import { distanceToLine, importantPoints, type Point } from './shape';

// A line that the user draws on a map. The Admin page and the advisor use it.
export interface DrawTool { active: () => boolean; get: () => Point[]; set: (points: Point[]) => void }

export function addDrawing(m: MLMap, color: string, tool: DrawTool) {
  m.addSource('line', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addLayer({ id: 'line-shape', type: 'fill', source: 'line', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': color, 'fill-opacity': .15 } });
  m.addLayer({ id: 'line', type: 'line', source: 'line', paint: { 'line-color': color, 'line-width': 3 } });
  m.addLayer({ id: 'line-dots', type: 'circle', source: 'line', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': color, 'circle-stroke-width': 3 } });
  // Draw mode. Press on a point: move it. Press on the line: pull a new point
  // out of it. Press anywhere else: add a point, or draw free-hand.
  const pixels = () => tool.get().map((p): Point => { const at = m.project(p); return [at.x, at.y]; });
  const update = (next: Point[]) => { tool.set(next); };
  const pointAt = (x: number, y: number) => pixels().findIndex(p => Math.hypot(p[0] - x, p[1] - y) < 10);
  let moving = -1; // index of the point that follows the mouse; -1 = none
  let stroke = -1; // index of the first point of the free-hand line; -1 = none
  let last: maplibregl.Point | null = null; // last free-hand point in pixels
  const finish = () => {
    if (stroke >= 0) { // keep only the important points, so they are easy to move
      const px = pixels(), part = px.slice(stroke), start = stroke; // px = pixels
      let keep = importantPoints(part, 5).map(i => i + start);
      const end = keep[keep.length - 1];
      if (keep.length > 3 && Math.hypot(px[end][0] - px[0][0], px[end][1] - px[0][1]) < 15) keep = keep.slice(0, -1); // back at the start
      update([...tool.get().slice(0, start), ...keep.map(i => tool.get()[i])]);
    }
    moving = stroke = -1; last = null;
  };
  m.on('mousedown', e => {
    if (!tool.active() || e.originalEvent.button !== 0) return;
    e.preventDefault(); // do not move the map
    const here: Point = [e.lngLat.lng, e.lngLat.lat], { x, y } = e.point, px = pixels();
    moving = pointAt(x, y);
    if (moving >= 0) return;
    const edge = px.length < 3 ? -1 : px.findIndex((p, i) => distanceToLine([x, y], p, px[(i + 1) % px.length]) < 7);
    if (edge >= 0) {
      moving = edge + 1;
      update([...tool.get().slice(0, moving), here, ...tool.get().slice(moving)]);
    } else {
      stroke = px.length; last = e.point;
      update([...tool.get(), here]);
    }
  });
  m.on('mousemove', e => {
    if ((moving >= 0 || stroke >= 0) && !(e.originalEvent.buttons & 1)) finish(); // button was released outside the map
    const here: Point = [e.lngLat.lng, e.lngLat.lat];
    if (moving >= 0) update(tool.get().map((p, i) => i === moving ? here : p));
    else if (last && e.point.dist(last) > 6) { last = e.point; update([...tool.get(), here]); }
    else if (!last && tool.active()) m.getCanvas().style.cursor = pointAt(e.point.x, e.point.y) >= 0 ? 'move' : 'crosshair';
  });
  m.on('mouseup', finish);
}

export function showDrawing(m: MLMap, line: Point[]) {
  (m.getSource('line') as GeoJSONSource).setData({ type: 'FeatureCollection', features: [
    ...(line.length > 2 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[...line, line[0]]] } }]
      : line.length === 2 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } }] : []),
    ...line.map(p => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: p } })),
  ] });
}
