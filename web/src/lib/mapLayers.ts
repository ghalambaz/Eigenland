// The transport lines, the places and the chosen way on the main map.
import maplibregl, { type ExpressionSpecification, type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import type { PlaceKind } from '../api/client';
import { t } from './i18n';

export const KINDS: [PlaceKind, string][] = [
  ['station', '#1d4e89'], ['bus', '#4a82b8'], ['supermarket', '#b5540f'], ['kindergarten', '#b0368a'],
  ['school', '#6b4fbb'], ['culture', '#7a6a3a'], ['fuel', '#444b52'],
];
// For a line without an official color, and for a way if the line is not loaded.
const MODE_COLOR: Record<string, string> = { 'U-Bahn': '#0b5fa5', 'S-Bahn': '#1f8a4c', Train: '#8a1f2d', Tram: '#c2410c', Ferry: '#0e7490', Bus: '#7c3aed' };
const ROAD_COLOR = '#1d4ed8';

// A small round sign for each kind, drawn here: the map style from the internet can fail.
function drawIcon(kind: PlaceKind, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 36;
  const c = canvas.getContext('2d')!; // c = drawing context
  const box = (fill: string, x: number, y: number, w: number, h: number) => { c.fillStyle = fill; c.fillRect(x, y, w, h); };
  const shape = (points: number[]) => { c.beginPath(); c.moveTo(points[0], points[1]); for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]); };
  const dot = (x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
  c.fillStyle = color; c.strokeStyle = '#fff'; c.lineWidth = 3;
  c.beginPath(); c.arc(18, 18, 16, 0, 7); c.fill(); c.stroke();
  c.fillStyle = '#fff'; c.lineWidth = 2.5; c.lineJoin = 'round';
  if (kind === 'station') { c.beginPath(); c.roundRect(11, 8, 14, 17, 4); c.fill(); box(color, 13, 11, 10, 6); c.fillStyle = color; dot(14.5, 21, 1.5); dot(21.5, 21, 1.5); shape([13, 25, 11, 29]); c.stroke(); shape([23, 25, 25, 29]); c.stroke(); }
  else if (kind === 'bus') { c.font = 'bold 20px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('H', 18, 19); }
  else if (kind === 'supermarket') { shape([8, 10, 12, 10, 15, 22, 25, 22]); c.stroke(); shape([13, 13, 28, 13, 25, 19, 15, 19]); c.fill(); dot(16, 26, 2); dot(24, 26, 2); }
  else if (kind === 'kindergarten') { dot(18, 11.5, 4.5); shape([18, 16, 26, 28, 10, 28]); c.fill(); }
  else if (kind === 'school') { shape([6, 15, 18, 9, 30, 15, 18, 21]); c.fill(); box('#fff', 12, 20, 12, 6); box('#fff', 27, 15, 2, 9); }
  else if (kind === 'culture') { shape([8, 15, 18, 8, 28, 15]); c.fill(); for (const x of [11, 16.5, 22]) box('#fff', x, 17, 3, 8); box('#fff', 8, 26, 20, 3); }
  else { box('#fff', 10, 9, 12, 19); box(color, 12.5, 12, 7, 5); shape([22, 13, 27, 17, 27, 24, 24, 24]); c.stroke(); }
  return canvas;
}
export const ICONS = Object.fromEntries(KINDS.map(([kind, color]) => [kind, drawIcon(kind, color)])) as Record<PlaceKind, HTMLCanvasElement>;

export const linesOf = (version: string) => [`${location.origin}/api/lines/{z}/{x}/{y}?v=${encodeURIComponent(version)}`];
export const PLACE_LAYERS = ['places-station', 'places-other'];
const NONE = { type: 'FeatureCollection' as const, features: [] };

// Call this before the layers of the clicked place and the plots, so they stay on top.
export function addTravelLayers(m: MLMap, version: string, below: string | undefined) {
  const text = !!m.getStyle().glyphs; // without the style from the internet there are no letters
  const color = ['case', ['has', 'color'], ['get', 'color'], ['match', ['get', 'mode'], ...Object.entries(MODE_COLOR).flat(), '#64748b']] as unknown as ExpressionSpecification;
  m.addSource('lines', { type: 'vector', tiles: linesOf(version), minzoom: 7, maxzoom: 14 });
  const way = { type: 'line' as const, source: 'lines', 'source-layer': 'ways', layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const, visibility: 'none' as const } };
  m.addLayer({ ...way, id: 'ways-bus', minzoom: 11, filter: ['==', ['get', 'mode'], 'Bus'], paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, .6, 15, 2] } }, below);
  m.addLayer({ ...way, id: 'ways-rail', filter: ['!=', ['get', 'mode'], 'Bus'], paint: { 'line-color': color, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.5, 14, 4.5] } }, below);
  if (text) m.addLayer({ id: 'ways-names', type: 'symbol', source: 'lines', 'source-layer': 'ways', minzoom: 11, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, visibility: 'none' }, paint: { 'text-color': color, 'text-halo-color': '#fff', 'text-halo-width': 2 } });

  m.addSource('route', { type: 'geojson', data: NONE });
  const round = { 'line-cap': 'round' as const, 'line-join': 'round' as const };
  m.addLayer({ id: 'route-back', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#fff', 'line-width': 9 } });
  m.addLayer({ id: 'route', type: 'line', source: 'route', filter: ['!', ['get', 'walk']], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
  m.addLayer({ id: 'route-walk', type: 'line', source: 'route', filter: ['get', 'walk'], paint: { 'line-color': '#24302c', 'line-width': 4, 'line-dasharray': [1.2, 1.2] } });

  for (const [kind] of KINDS) m.addImage(`place-${kind}`, ICONS[kind].getContext('2d')!.getImageData(0, 0, 36, 36), { pixelRatio: 2 });
  const places = { type: 'symbol' as const, source: 'lines', 'source-layer': 'places' };
  const icon = { 'icon-image': ['concat', 'place-', ['get', 'kind']] as ExpressionSpecification, 'icon-allow-overlap': true, 'icon-ignore-placement': true };
  m.addLayer({ ...places, id: 'places-other', minzoom: 13, filter: ['!=', ['get', 'kind'], 'station'], layout: { ...icon, 'icon-size': ['match', ['get', 'kind'], 'bus', .8, 1] } });
  m.addLayer({ ...places, id: 'places-station', minzoom: 10, filter: ['==', ['get', 'kind'], 'station'], layout: { ...icon, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, .75, 14, 1.2] } });
  if (text) m.addLayer({ ...places, id: 'places-names', minzoom: 15, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 1], 'text-optional': true }, paint: { 'text-color': '#24302c', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });

  // Mouse over a place: show its name, and the lines of a stop. Touch screens have no hover.
  if (!matchMedia('(hover: hover)').matches) return;
  const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'place-tip' });
  for (const layer of PLACE_LAYERS) {
    m.on('mousemove', layer, e => {
      const place = e.features?.[0];
      if (!place || place.geometry.type !== 'Point') return;
      const body = document.createElement('div');
      body.dir = 'auto';
      const name = document.createElement('b');
      name.textContent = place.properties.name || t('without name');
      body.append(name);
      if (place.properties.lines) { const lines = document.createElement('div'); lines.dir = 'ltr'; lines.textContent = place.properties.lines; body.append(lines); }
      tip.setLngLat(place.geometry.coordinates as [number, number]).setDOMContent(body).addTo(m);
    });
    m.on('mouseleave', layer, () => { tip.remove(); });
  }
}

export function filterPlaces(m: MLMap, hidden: string[]) {
  const shown: ExpressionSpecification = ['!', ['in', ['get', 'kind'], ['literal', hidden]]];
  m.setFilter('places-station', ['all', ['==', ['get', 'kind'], 'station'], shown]);
  m.setFilter('places-other', ['all', ['!=', ['get', 'kind'], 'station'], shown]);
  if (m.getLayer('places-names')) m.setFilter('places-names', shown);
}

// line '' with mode '' = walking; mode 'road' = by car, bicycle or on foot.
export interface Part { path: [number, number][]; line: string; mode: string }

export function showLines(m: MLMap, on: boolean, route: Part[]) {
  // A way by public transport needs the lines for their colors, also when they are switched off.
  const loaded = on || route.some(part => part.line);
  for (const id of ['ways-bus', 'ways-rail']) {
    m.setLayoutProperty(id, 'visibility', loaded ? 'visible' : 'none');
    m.setPaintProperty(id, 'line-opacity', on ? 1 : 0);
  }
  if (m.getLayer('ways-names')) m.setLayoutProperty('ways-names', 'visibility', on ? 'visible' : 'none');
}

export function showRoute(m: MLMap, route: Part[]) {
  const official = (line: string) => m.querySourceFeatures('lines', { sourceLayer: 'ways', filter: ['==', ['get', 'name'], line] }).find(f => f.properties.color)?.properties.color as string | undefined;
  (m.getSource('route') as GeoJSONSource).setData({ type: 'FeatureCollection', features: route.map(part => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: part.path },
    properties: { walk: !part.line && part.mode !== 'road', color: part.mode === 'road' ? ROAD_COLOR : official(part.line) ?? MODE_COLOR[part.mode] ?? '#64748b' },
  })) });
}
