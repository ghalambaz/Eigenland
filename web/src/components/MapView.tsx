import { useEffect, useRef, useState } from 'react';
import maplibregl, { Map as MLMap, type ExpressionSpecification, type GeoJSONSource, type VectorTileSource } from 'maplibre-gl';
import type { AppState, Districts } from '../api/client';
import { budgetOf, buildingCost, calculate, landFactor, PURCHASE_TAX, type Finance, type Values } from '../lib/calc';
import { firstLabel, loadBasemap, mapLabels } from '../lib/basemap';
import { areaName, language, num, raw, t } from '../lib/i18n';
import { areaColor, priceColor } from '../lib/score';
import { addDrawing, showDrawing } from '../lib/draw';
import { addTravelLayers, filterPlaces, linesOf, PLACE_LAYERS, circle, showArea, showCard, showLines, showRoute, type Area, type Part } from '../lib/mapLayers';
import { insideShape, type Point } from '../lib/shape';
import { reduced } from '../lib/motion';
import type { Marker, Tool } from './Advisor';

// The same formula as calculate(), but as a map expression: budget / total × 100.
function scoreColor(finance: Finance, values: Values): ExpressionSpecification {
  const factor = ['match', ['get', 'state'],
    ...Object.keys(PURCHASE_TAX).flatMap(state => [state, landFactor(finance, values, state)]), 0];
  const total = ['+', ['*', ['get', 'value'], factor], buildingCost(finance, values).sum];
  return ['interpolate', ['linear'], ['/', ['*', 100, budgetOf(finance, values).budget], total],
    50, '#d75a55', 75, '#e7bd54', 100, '#4c9a70'] as unknown as ExpressionSpecification;
}
const NO_DATA = '#aab2ad';

// The parts of the map that something covers: the window "nearby" at one side, on a phone the bottom sheet.
function freePart(map: MLMap) {
  const card = map.getContainer().parentElement!, window = card.querySelector<HTMLElement>('.nearby');
  const pad = { top: 40, bottom: 40, left: 40, right: 40 };
  if (innerWidth <= 720) { // the sheet stands above the bottom bar (65 px) and covers the lower part of the map
    const sheet = document.querySelector<HTMLElement>('.nearby-sheet');
    const covered = sheet ? card.getBoundingClientRect().bottom - (innerHeight - 65 - sheet.offsetHeight) : 0;
    return { top: 60, left: 30, right: 30, bottom: Math.max(40, Math.min(covered + 10, card.clientHeight - 140)) };
  }
  if (!window) return pad;
  const side = window.offsetLeft + window.offsetWidth / 2 > card.clientWidth / 2 ? 'right' : 'left';
  const width = side === 'right' ? card.clientWidth - window.offsetLeft : window.offsetLeft + window.offsetWidth;
  if (card.clientWidth - width > 180) pad[side] = width + 20; // a very narrow map has no free side
  return pad;
}

// Markers are made again after many changes. Only a marker at a new point fades in.
function fadeNew(seen: { current: string[] }, made: maplibregl.Marker[]) {
  const now = made.map(m => String(m.getLngLat().toArray()));
  made.forEach((m, i) => { if (!seen.current.includes(now[i])) m.addClassName('fresh'); });
  seen.current = now;
}

const tilesOf = (version: string) => [`${location.origin}/api/tiles/{z}/{x}/{y}?v=${encodeURIComponent(version)}`];

export default function MapView({ state, districts, finance, values, color, plots, point, center, selected, onPick, tool, line, onLine, markers, onMarker, fit, lines, hidden, route, ends, area, focus }: {
  area: Area | null; focus: [number, number] | null; // the window "nearby": circle, places and the chosen place
  lines: boolean; hidden: string[]; route: Part[]; ends: ([number, number] | null)[]; // ends = A and B of the directions
  tool: Tool; line: Point[]; onLine: (line: Point[]) => void; markers: Marker[]; onMarker: (text: string) => void; fit: Point[] | null; // for the advisor
  color: 'price' | 'area'; plots: [number, number][]; point: [number, number] | null; center: [number, number] | null; // center = show this place at the start
  state: AppState; districts: Districts | null; finance: Finance; values: Values; selected: string | null; onPick: (lng: number, lat: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null), pick = useRef(onPick);
  pick.current = onPick;
  // The map events always see the newest values through these.
  const draw = useRef({ tool, line, onLine });
  draw.current = { tool, line, onLine };
  const [map, setMap] = useState<MLMap | null>(null);
  const start = useRef(state);

  useEffect(() => {
    let made: MLMap | undefined, closed = false;
    loadBasemap().then(style => {
      if (closed || !box.current) return;
      const m = made = new maplibregl.Map({ container: box.current, style, ...(center ? { center, zoom: 14 } : { bounds: start.current.area.bounds, fitBoundsOptions: { padding: 25 } }), maxBounds: [-25, 38, 45, 64], attributionControl: false });
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      m.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: ['Borders © EuroGeographics', ...start.current.sources.filter(s => s.inArea).map(s => s.attribution)] }));
      // There are many sources: start with the box closed. The (i) button opens it.
      const closeSources = () => { const sources = m.getContainer().querySelector('.maplibregl-ctrl-attrib'); sources?.classList.remove('maplibregl-compact-show'); sources?.removeAttribute('open'); };
      closeSources();
      m.once('idle', closeSources);
      // Do not wait for "load": it comes only after all streets are drawn.
      m.once('style.load', () => {
        closeSources();
        const below = firstLabel(m);
        const none = { type: 'FeatureCollection' as const, features: [] };
        m.addSource('districts', { type: 'geojson', data: none });
        m.addSource('area', { type: 'geojson', data: none });
        m.addSource('zones', { type: 'vector', tiles: tilesOf(start.current.version), minzoom: 8, maxzoom: 14 });
        // Far away: one color per district. Close: one color per zone.
        m.addLayer({ id: 'outside', type: 'fill', source: 'districts', filter: ['!', ['get', 'active']], paint: { 'fill-color': '#7d8781', 'fill-opacity': .22 } }, below);
        m.addLayer({ id: 'district-fill', type: 'fill', source: 'districts', maxzoom: 8, filter: ['get', 'active'], paint: { 'fill-opacity': .55 } }, below);
        // Squares without price, for places with no house zone. They lie below the zones.
        m.addLayer({ id: 'cell-fill', type: 'fill', source: 'zones', 'source-layer': 'cells', minzoom: 8, layout: { visibility: 'none' }, paint: { 'fill-opacity': .55, 'fill-antialias': false } }, below);
        m.addLayer({ id: 'zone-fill', type: 'fill', source: 'zones', 'source-layer': 'zones', minzoom: 8, paint: { 'fill-opacity': .55 } }, below);
        m.addLayer({ id: 'zone-line', type: 'line', source: 'zones', 'source-layer': 'zones', minzoom: 11, paint: { 'line-color': '#fff', 'line-width': 1 } }, below);
        m.addLayer({ id: 'district-line', type: 'line', source: 'districts', paint: { 'line-color': '#fff', 'line-width': .8 } }, below);
        m.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#27745b', 'line-width': 2.5 } }, below);
        m.addLayer({ id: 'zone-selected', type: 'line', source: 'zones', 'source-layer': 'zones', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#24302c', 'line-width': 3 } });
        addTravelLayers(m, start.current.version, below);
        m.addSource('dots', { type: 'geojson', data: none });
        m.addLayer({ id: 'dots', type: 'circle', source: 'dots', paint: { 'circle-radius': ['case', ['get', 'plot'], 7, 5], 'circle-color': ['case', ['get', 'plot'], '#24302c', '#fff'], 'circle-stroke-color': ['case', ['get', 'plot'], '#fff', '#24302c'], 'circle-stroke-width': 2.5 } });
        addDrawing(m, '#24302c', { active: () => draw.current.tool === 'line', get: () => draw.current.line, set: next => { draw.current.line = next; draw.current.onLine(next); } });
        m.on('click', e => {
          if (draw.current.tool === 'line') return;
          const own = m.queryRenderedFeatures(e.point, { layers: ['report-places'] })[0];
          if (own) { showCard(m, own); return; }
          // A click on a place takes exactly the point of this place.
          const place = m.queryRenderedFeatures(e.point, { layers: PLACE_LAYERS })[0]?.geometry;
          const [lng, lat] = place?.type === 'Point' ? place.coordinates : [e.lngLat.lng, e.lngLat.lat];
          pick.current(lng, lat);
        });
        m.getCanvas().style.cursor = 'pointer';
        setMap(m);
      });
    });
    return () => { closed = true; made?.remove(); setMap(null); };
  }, []);

  useEffect(() => { (map?.getSource('districts') as GeoJSONSource | undefined)?.setData(districts ?? { type: 'FeatureCollection', features: [] }); }, [map, districts]);
  useEffect(() => { (map?.getSource('area') as GeoJSONSource | undefined)?.setData(state.area.geometry); }, [map, state.area.geometry]);
  // New data on the server: change the address, so the map loads the tiles again.
  const shown = useRef(state.version);
  useEffect(() => {
    if (!map || shown.current === state.version) return;
    shown.current = state.version;
    (map.getSource('zones') as VectorTileSource).setTiles(tilesOf(state.version));
    (map.getSource('lines') as VectorTileSource).setTiles(linesOf(state.version));
  }, [map, state.version]);
  useEffect(() => {
    if (!map) return;
    const priceColor = scoreColor(finance, values);
    map.setPaintProperty('zone-fill', 'fill-color', color === 'price' ? priceColor : areaColor(finance.priorities, NO_DATA));
    map.setLayoutProperty('cell-fill', 'visibility', color === 'area' ? 'visible' : 'none');
    map.setPaintProperty('cell-fill', 'fill-color', areaColor(finance.priorities, NO_DATA));
    map.setPaintProperty('district-fill', 'fill-color', ['case', ['==', ['get', 'value'], null], NO_DATA, color === 'price' ? priceColor : NO_DATA]);
  }, [map, finance, values, color]);
  // Black dots = plots of the users, white dot = the place you clicked.
  useEffect(() => {
    const dot = (coordinates: [number, number], plot: boolean) => ({ type: 'Feature' as const, properties: { plot }, geometry: { type: 'Point' as const, coordinates } });
    (map?.getSource('dots') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [...plots.map(p => dot(p, true)), ...(point ? [dot(point, false)] : [])] });
  }, [map, plots, point]);
  useEffect(() => { if (map) showDrawing(map, line); }, [map, line]);
  useEffect(() => { if (map) map.getCanvas().style.cursor = tool === 'none' ? 'pointer' : 'crosshair'; }, [map, tool]);
  const mark = useRef(onMarker);
  mark.current = onMarker;
  const seenNumbers = useRef<string[]>([]), seenOwn = useRef<string[]>([]), seenEnds = useRef<string[]>([]);
  useEffect(() => {
    if (!map) return;
    const made = markers.map(({ lng, lat, text, plain, active }) => {
      const element = document.createElement('button');
      element.className = `map-number ${plain ? 'plain' : ''} ${active ? 'active' : ''}`; element.textContent = raw(text); element.ariaLabel = t('Place {name}', { name: raw(text) });
      element.onclick = e => { e.stopPropagation(); mark.current(text); };
      return new maplibregl.Marker({ element }).setLngLat([lng, lat]).addTo(map);
    });
    fadeNew(seenNumbers, made);
    return () => made.forEach(m => m.remove());
  }, [map, markers, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  // The saved places of the user: stars, always on the map.
  const seenStars = useRef<string[]>([]);
  useEffect(() => {
    if (!map) return;
    const made = finance.savedPoints.map(({ name, lng, lat }) => {
      const element = document.createElement('button');
      element.className = 'map-star'; element.textContent = '★'; element.title = name; element.ariaLabel = t('Saved place: {name}', { name });
      element.onclick = e => { e.stopPropagation(); pick.current(lng, lat); };
      return new maplibregl.Marker({ element }).setLngLat([lng, lat]).addTo(map);
    });
    fadeNew(seenStars, made);
    return () => made.forEach(m => m.remove());
  }, [map, finance.savedPoints, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  // The user's own prices as small labels above their points, in the view "Price score".
  useEffect(() => {
    if (!map || color !== 'price') { seenOwn.current = []; return; }
    const made = finance.landPrices.map(({ lng, lat, value }) => {
      const element = document.createElement('button');
      const state = districts?.features.find(f => insideShape([lng, lat], f.geometry.coordinates))?.properties.state;
      element.className = 'own-label'; element.dir = 'ltr';
      element.textContent = `${num(value, { maximumFractionDigits: 0 })} €`; element.ariaLabel = `${t('Your price')}: ${element.textContent}`;
      element.style.background = state ? priceColor(calculate(finance, { ...values, landMarketFactor: 1 }, value, state).priceScore) : NO_DATA;
      element.onclick = e => { e.stopPropagation(); pick.current(lng, lat); };
      return new maplibregl.Marker({ element, anchor: 'bottom', offset: [0, -9] }).setLngLat([lng, lat]).addTo(map);
    });
    fadeNew(seenOwn, made);
    const zoomed = () => made.forEach(m => { m.getElement().style.display = map.getZoom() >= 9 ? '' : 'none'; });
    zoomed(); map.on('zoom', zoomed);
    return () => { map.off('zoom', zoomed); made.forEach(m => m.remove()); };
  }, [map, finance, values, color, districts, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (map) mapLabels(map); }, [map, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!map || !fit?.length) return;
    // On a phone, the open panel covers the lower part of the map.
    const covered = innerWidth <= 720 ? map.getContainer().clientHeight * .6 : 0;
    // One place: fly there. MapLibre jumps when the user wants no motion.
    if (fit.length === 1) map.flyTo({ center: fit[0], zoom: Math.max(map.getZoom(), 13), offset: [0, -covered / 2], duration: 1100 });
    else map.fitBounds(fit.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds()), { padding: { top: 70, left: 45, right: 60, bottom: covered || 70 }, maxZoom: 14 }); // b = bounds
  }, [map, fit]);
  useEffect(() => { if (map) filterPlaces(map, hidden); }, [map, hidden]);
  useEffect(() => { if (map) showLines(map, lines); }, [map, lines]);
  useEffect(() => { if (map) showRoute(map, route); }, [map, route]);
  // A and B of the directions.
  useEffect(() => {
    if (!map) return;
    const made = ends.flatMap((at, i) => {
      if (!at) return [];
      const element = document.createElement('div');
      element.className = 'map-number end'; element.textContent = 'AB'[i];
      return [new maplibregl.Marker({ element }).setLngLat(at).addTo(map)];
    });
    fadeNew(seenEnds, made);
    return () => made.forEach(m => m.remove());
  }, [map, ends]);
  // Show the whole way. With only A or only B: move there if it is not on the screen.
  useEffect(() => {
    if (!map) return;
    const points = [...ends.flatMap(at => at ? [at] : []), ...route.flatMap(part => part.path)];
    const covered = innerWidth <= 720 ? map.getContainer().clientHeight * .6 : 0;
    if (ends[0] && ends[1]) map.fitBounds(points.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds()), { padding: covered ? { top: 150, left: 35, right: 55, bottom: covered } : { top: 120, left: 190, right: 190, bottom: 150 }, maxZoom: 14 }); // b = bounds. Room for buttons and legend.
    else if (points.length && !map.getBounds().contains(points[0])) map.easeTo({ center: points[0], offset: [0, -covered / 2] });
  }, [map, ends, route]);
  useEffect(() => { if (map) showArea(map, area, focus); }, [map, area, focus]);
  // The window "nearby" opens or changes: show the whole circle in the free part of the map.
  const around = area ? `${area.center} ${area.metres}` : '';
  useEffect(() => {
    if (!map || !area) return;
    map.fitBounds(circle(area).reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds()), { padding: freePart(map), maxZoom: 16, ...(reduced() ? { duration: 0 } : {}) }); // b = bounds
  }, [map, around]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!map || !focus) return;
    const { top, bottom, left, right } = freePart(map);
    map.easeTo({ center: focus, offset: [(left - right) / 2, (top - bottom) / 2] });
  }, [map, focus]);
  useEffect(() => { map?.setFilter('zone-selected', ['==', ['get', 'id'], selected ?? '']); }, [map, selected]);

  return <div ref={box} className="map-canvas" dir="ltr" aria-label={t('Map of {area}', { area: areaName(state.area.label) })} />;
}
