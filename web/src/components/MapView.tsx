import { useEffect, useRef, useState } from 'react';
import maplibregl, { Map as MLMap, type ExpressionSpecification, type GeoJSONSource, type VectorTileSource } from 'maplibre-gl';
import type { AppState, Districts } from '../api/client';
import { budgetOf, buildingCost, landFactor, PURCHASE_TAX, type Finance, type Values } from '../lib/calc';
import { firstLabel, loadBasemap, mapLabels } from '../lib/basemap';
import { areaName, language, raw, t } from '../lib/i18n';
import { areaColor } from '../lib/score';
import { addDrawing, showDrawing } from '../lib/draw';
import type { Point } from '../lib/shape';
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

const tilesOf = (version: string) => [`${location.origin}/api/tiles/{z}/{x}/{y}?v=${encodeURIComponent(version)}`];

export default function MapView({ state, districts, finance, values, color, plots, point, center, selected, onPick, tool, line, onLine, markers, onMarker, fit }: {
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
      // Do not wait for "load": it comes only after all streets are drawn.
      m.once('style.load', () => {
        const below = firstLabel(m);
        const none = { type: 'FeatureCollection' as const, features: [] };
        m.addSource('districts', { type: 'geojson', data: none });
        m.addSource('area', { type: 'geojson', data: none });
        m.addSource('zones', { type: 'vector', tiles: tilesOf(start.current.version), minzoom: 8, maxzoom: 14 });
        // Far away: one color per district. Close: one color per zone.
        m.addLayer({ id: 'outside', type: 'fill', source: 'districts', filter: ['!', ['get', 'active']], paint: { 'fill-color': '#7d8781', 'fill-opacity': .22 } }, below);
        m.addLayer({ id: 'district-fill', type: 'fill', source: 'districts', maxzoom: 8, filter: ['get', 'active'], paint: { 'fill-opacity': .55 } }, below);
        m.addLayer({ id: 'zone-fill', type: 'fill', source: 'zones', 'source-layer': 'zones', minzoom: 8, paint: { 'fill-opacity': .55 } }, below);
        m.addLayer({ id: 'zone-line', type: 'line', source: 'zones', 'source-layer': 'zones', minzoom: 11, paint: { 'line-color': '#fff', 'line-width': 1 } }, below);
        m.addLayer({ id: 'district-line', type: 'line', source: 'districts', paint: { 'line-color': '#fff', 'line-width': .8 } }, below);
        m.addLayer({ id: 'area-line', type: 'line', source: 'area', paint: { 'line-color': '#27745b', 'line-width': 2.5 } }, below);
        m.addLayer({ id: 'zone-selected', type: 'line', source: 'zones', 'source-layer': 'zones', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': '#24302c', 'line-width': 3 } });
        m.addSource('dots', { type: 'geojson', data: none });
        m.addLayer({ id: 'dots', type: 'circle', source: 'dots', paint: { 'circle-radius': ['case', ['get', 'plot'], 7, 5], 'circle-color': ['case', ['get', 'plot'], '#24302c', '#fff'], 'circle-stroke-color': ['case', ['get', 'plot'], '#fff', '#24302c'], 'circle-stroke-width': 2.5 } });
        addDrawing(m, '#24302c', { active: () => draw.current.tool === 'line', get: () => draw.current.line, set: next => { draw.current.line = next; draw.current.onLine(next); } });
        m.on('click', e => { if (draw.current.tool !== 'line') pick.current(e.lngLat.lng, e.lngLat.lat); });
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
  }, [map, state.version]);
  useEffect(() => {
    if (!map) return;
    const priceColor = scoreColor(finance, values);
    map.setPaintProperty('zone-fill', 'fill-color', color === 'price' ? priceColor : areaColor(finance.weights, NO_DATA));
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
  useEffect(() => {
    if (!map) return;
    const made = markers.map(({ lng, lat, text, plain, active }) => {
      const element = document.createElement('button');
      element.className = `map-number ${plain ? 'plain' : ''} ${active ? 'active' : ''}`; element.textContent = raw(text); element.ariaLabel = t('Place {name}', { name: raw(text) });
      element.onclick = e => { e.stopPropagation(); mark.current(text); };
      return new maplibregl.Marker({ element }).setLngLat([lng, lat]).addTo(map);
    });
    return () => made.forEach(m => m.remove());
  }, [map, markers, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (map) mapLabels(map); }, [map, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!map || !fit?.length) return;
    // On a phone, the open panel covers the lower part of the map.
    const covered = innerWidth <= 720 ? map.getContainer().clientHeight * .6 : 0;
    if (fit.length === 1) map.easeTo({ center: fit[0], zoom: Math.max(map.getZoom(), 13), offset: [0, -covered / 2] });
    else map.fitBounds(fit.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds()), { padding: { top: 70, left: 45, right: 60, bottom: covered || 70 }, maxZoom: 14 }); // b = bounds
  }, [map, fit]);
  useEffect(() => { map?.setFilter('zone-selected', ['==', ['get', 'id'], selected ?? '']); }, [map, selected]);

  return <div ref={box} className="map-canvas" dir="ltr" aria-label={t('Map of {area}', { area: areaName(state.area.label) })} />;
}
