// The transport lines, the places and the chosen way on the main map.
import maplibregl, { type ExpressionSpecification, type GeoJSONSource, type Map as MLMap, type MapGeoJSONFeature } from 'maplibre-gl';
import type { PlaceKind } from '../api/client';
import { t } from './i18n';
import { GOOGLE_MAPS, googleMaps, walkClass } from './maps';
import { KIND_NAMES, minutes } from './travel';

export const KINDS: [PlaceKind, string][] = [
  ['station', '#1d4e89'], ['bus', '#4a82b8'], ['supermarket', '#b5540f'], ['shopping', '#00796b'], ['restaurant', '#b3261e'],
  ['fastfood', '#c77700'], ['doctor', '#d6336c'], ['pharmacy', '#2e7d32'], ['service', '#0e7490'], ['locker', '#7b1f45'], ['fuel', '#444b52'],
  ['kindergarten', '#b0368a'], ['school', '#6b4fbb'], ['culture', '#7a6a3a'],
];
// For a line without an official color.
export const MODE_COLOR: Record<string, string> = { 'U-Bahn': '#0b5fa5', 'S-Bahn': '#1f8a4c', Train: '#8a1f2d', Tram: '#c2410c', Ferry: '#0e7490', Bus: '#7c3aed' };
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
  else if (kind === 'shopping') { c.beginPath(); c.arc(18, 14, 4.5, Math.PI, 0); c.stroke(); shape([11, 14, 25, 14, 27, 28, 9, 28]); c.fill(); }
  else if (kind === 'restaurant') { for (const x of [10, 13.5, 17]) box('#fff', x, 8, 2, 7); box('#fff', 10, 14, 9, 3); box('#fff', 13, 16, 3, 12); c.beginPath(); c.ellipse(24, 14, 3, 7, 0, 0, 7); c.fill(); box('#fff', 22.5, 18, 3, 10); }
  else if (kind === 'fastfood') { c.beginPath(); c.arc(18, 16, 10, Math.PI, 0); c.fill(); box('#fff', 8, 19, 20, 3); c.beginPath(); c.roundRect(8, 24, 20, 4, 2); c.fill(); }
  else if (kind === 'doctor') { box('#fff', 14.5, 8, 7, 20); box('#fff', 8, 14.5, 20, 7); }
  else if (kind === 'pharmacy') { c.translate(18, 18); c.rotate(-Math.PI / 4); c.beginPath(); c.roundRect(-11, -5.5, 22, 11, 5.5); c.fill(); box(color, -1, -5.5, 2, 11); }
  else if (kind === 'service') { c.font = 'bold 22px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('€', 18, 19); }
  else if (kind === 'locker') { box('#fff', 9, 11, 18, 16); box(color, 16.5, 11, 3, 16); box(color, 9, 16, 18, 2); }
  else if (kind === 'kindergarten') { dot(18, 11.5, 4.5); shape([18, 16, 26, 28, 10, 28]); c.fill(); }
  else if (kind === 'school') { shape([6, 15, 18, 9, 30, 15, 18, 21]); c.fill(); box('#fff', 12, 20, 12, 6); box('#fff', 27, 15, 2, 9); }
  else if (kind === 'culture') { shape([8, 15, 18, 8, 28, 15]); c.fill(); for (const x of [11, 16.5, 22]) box('#fff', x, 17, 3, 8); box('#fff', 8, 26, 20, 3); }
  else { box('#fff', 10, 9, 12, 19); box(color, 12.5, 12, 7, 5); shape([22, 13, 27, 17, 27, 24, 24, 24]); c.stroke(); }
  return canvas;
}
export const ICONS = Object.fromEntries(KINDS.map(([kind, color]) => [kind, drawIcon(kind, color)])) as Record<PlaceKind, HTMLCanvasElement>;

export const linesOf = (version: string) => [`${location.origin}/api/lines/{z}/{x}/{y}?v=${encodeURIComponent(version)}`];
export const PLACE_LAYERS = ['places-station', 'places-other', 'report-places'];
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

  // The circle of the report.
  m.addSource('report', { type: 'geojson', data: NONE });
  m.addLayer({ id: 'report-circle', type: 'fill', source: 'report', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#27745b', 'fill-opacity': .14 } }, below);
  m.addLayer({ id: 'report-edge', type: 'line', source: 'report', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'line-color': '#27745b', 'line-width': 2, 'line-dasharray': [2, 2] } }, below);

  m.addSource('route', { type: 'geojson', data: NONE });
  const round = { 'line-cap': 'round' as const, 'line-join': 'round' as const };
  // The other ways: thin and pale, behind the chosen one.
  m.addLayer({ id: 'route-other', type: 'line', source: 'route', filter: ['get', 'pale'], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': .35 } });
  m.addLayer({ id: 'route-back', type: 'line', source: 'route', filter: ['!', ['get', 'pale']], layout: round, paint: { 'line-color': '#fff', 'line-width': 9 } });
  m.addLayer({ id: 'route', type: 'line', source: 'route', filter: ['all', ['!', ['get', 'walk']], ['!', ['get', 'pale']]], layout: round, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } });
  m.addLayer({ id: 'route-walk', type: 'line', source: 'route', filter: ['all', ['get', 'walk'], ['!', ['get', 'pale']]], paint: { 'line-color': '#24302c', 'line-width': 4, 'line-dasharray': [1.2, 1.2] } });

  for (const [kind] of KINDS) m.addImage(`place-${kind}`, ICONS[kind].getContext('2d')!.getImageData(0, 0, 36, 36), { pixelRatio: 2 });
  const places = { type: 'symbol' as const, source: 'lines', 'source-layer': 'places' };
  const icon = { 'icon-image': ['concat', 'place-', ['get', 'kind']] as ExpressionSpecification, 'icon-allow-overlap': true, 'icon-ignore-placement': true };
  m.addLayer({ ...places, id: 'places-other', minzoom: 13, filter: ['!=', ['get', 'kind'], 'station'], layout: { ...icon, 'icon-size': ['match', ['get', 'kind'], 'bus', .8, 1] } });
  m.addLayer({ ...places, id: 'places-station', minzoom: 10, filter: ['==', ['get', 'kind'], 'station'], layout: { ...icon, 'icon-size': ['interpolate', ['linear'], ['zoom'], 10, .75, 14, 1.2] } });
  if (text) m.addLayer({ ...places, id: 'places-names', minzoom: 15, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 1], 'text-optional': true }, paint: { 'text-color': '#24302c', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });

  // The places of the report show at every zoom. A ring marks the one chosen in the list.
  m.addLayer({ id: 'report-places', type: 'symbol', source: 'report', filter: ['has', 'kind'], layout: icon });
  m.addLayer({ id: 'report-focus', type: 'circle', source: 'report', filter: ['has', 'focus'], paint: { 'circle-radius': 16, 'circle-color': 'transparent', 'circle-stroke-color': '#24302c', 'circle-stroke-width': 3 } });

  // Mouse over a place: show its name, and the lines of a stop. Touch screens have no hover.
  if (!matchMedia('(hover: hover)').matches) return;
  const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: 'place-tip' });
  for (const layer of PLACE_LAYERS) {
    m.on('mousemove', layer, e => {
      const place = e.features?.[0];
      if (!place || place.geometry.type !== 'Point' || m.getContainer().querySelector('.place-card')) return;
      const body = document.createElement('div');
      body.dir = 'auto';
      const name = document.createElement('b');
      name.textContent = place.properties.name || t('without name');
      body.append(name);
      if (place.properties.lines) { const lines = document.createElement('div'); lines.dir = 'ltr'; lines.textContent = place.properties.lines; body.append(lines); }
      tip.setLngLat(place.geometry.coordinates as [number, number]).setDOMContent(body).addTo(m);
    });
    m.on('mouseleave', layer, () => { tip.remove(); });
    m.on('click', layer, () => { tip.remove(); });
  }
}

export function filterPlaces(m: MLMap, hidden: string[]) {
  const shown: ExpressionSpecification = ['!', ['in', ['get', 'kind'], ['literal', hidden]]];
  m.setFilter('places-station', ['all', ['==', ['get', 'kind'], 'station'], shown]);
  m.setFilter('places-other', ['all', ['!=', ['get', 'kind'], 'station'], shown]);
  if (m.getLayer('places-names')) m.setFilter('places-names', shown);
}

// line '' with mode '' = walking; mode 'road' = by car, bicycle or on foot. pale = another way.
export interface Part { path: [number, number][]; line: string; mode: string; color?: string; pale?: boolean }

export function showLines(m: MLMap, on: boolean) {
  for (const id of ['ways-bus', 'ways-rail', 'ways-names']) if (m.getLayer(id)) m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

export function showRoute(m: MLMap, route: Part[]) {
  (m.getSource('route') as GeoJSONSource).setData({ type: 'FeatureCollection', features: route.map(part => ({
    type: 'Feature', geometry: { type: 'LineString', coordinates: part.path },
    properties: { walk: !part.line && part.mode !== 'road', pale: !!part.pale, color: part.mode === 'road' ? ROAD_COLOR : part.color || MODE_COLOR[part.mode] || '#64748b' },
  })) });
}

// A click on a place of the window: a small card. The chosen point does not move.
const cards = new WeakMap<MLMap, maplibregl.Popup>();
export function showCard(m: MLMap, { geometry, properties }: MapGeoJSONFeature) {
  if (geometry.type !== 'Point') return;
  const [lng, lat] = geometry.coordinates, body = document.createElement('div'), name: string = properties.name;
  body.dir = 'auto';
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = '') => {
    const element = document.createElement(tag); // textContent: a name from the data is never read as HTML
    element.textContent = text; element.className = className; body.append(element); return element;
  };
  add('b', name || t('without name'));
  add('div', t(KIND_NAMES[properties.kind as PlaceKind]));
  if (properties.lines) add('div', properties.lines).dir = 'ltr';
  add('span', minutes(properties.walk), walkClass(properties.walk));
  const link = add('a', t(GOOGLE_MAPS), 'card-link');
  link.href = googleMaps(name || null, lng, lat); link.target = '_blank'; link.rel = 'noreferrer';
  cards.get(m)?.remove();
  cards.set(m, new maplibregl.Popup({ offset: 14, className: 'place-tip place-card', focusAfterOpen: false }).setLngLat([lng, lat]).setDOMContent(body).addTo(m));
  m.getContainer().querySelector('.place-card .maplibregl-popup-close-button')?.setAttribute('aria-label', t('Close'));
}

// What the window "nearby" shows: the circle around the point, its places and the chosen one.
export interface Area { center: [number, number]; metres: number; places: { kind: PlaceKind; name: string; lines: string; walk: number; at: [number, number] }[] }
export function circle({ center: [lng, lat], metres }: Area): [number, number][] {
  return Array.from({ length: 65 }, (_, i) => [lng + Math.cos(i / 32 * Math.PI) * metres / (111_320 * Math.cos(lat * Math.PI / 180)), lat + Math.sin(i / 32 * Math.PI) * metres / 111_320]);
}
export function showArea(m: MLMap, area: Area | null, focus: [number, number] | null) {
  cards.get(m)?.remove();
  const point = (coordinates: [number, number], properties: object) => ({ type: 'Feature' as const, properties, geometry: { type: 'Point' as const, coordinates } });
  (m.getSource('report') as GeoJSONSource).setData({ type: 'FeatureCollection', features: area ? [
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(area)] } },
    ...area.places.map(p => point(p.at, { kind: p.kind, name: p.name, lines: p.lines, walk: p.walk })),
    ...(focus ? [point(focus, { focus: true })] : []),
  ] : [] });
}
