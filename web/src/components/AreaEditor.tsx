import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { Map as MLMap, type GeoJSONSource } from 'maplibre-gl';
import { saveArea, type AppState, type Districts } from '../api/client';
import { firstLabel, GERMANY, loadBasemap } from '../lib/basemap';
import { crossesItself, distanceToLine, importantPoints, type Point } from '../lib/shape';


function boundsOf(districts: Districts, ids: string[]) {
  const bounds = new maplibregl.LngLatBounds();
  const walk = (c: unknown): void => { Array.isArray(c) && (typeof c[0] === 'number' ? bounds.extend(c as Point) : c.forEach(walk)); };
  districts.features.filter(f => ids.includes(f.properties.id)).forEach(f => walk(f.geometry.coordinates));
  return bounds;
}

export default function AreaEditor({ state, districts, onSaved }: { state: AppState; districts: Districts; onSaved: (s: AppState) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [mode, setMode] = useState<'districts' | 'line'>('districts');
  const [ids, setIds] = useState<string[]>([]), [line, setLine] = useState<Point[]>([]);
  const [search, setSearch] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const click = useRef<(id?: string) => void>(() => {});
  const drawing = useRef(false);
  drawing.current = mode === 'line';
  const points = useRef<Point[]>([]); // the same as "line", but the map events always see the newest value
  points.current = line;
  click.current = id => {
    if (mode === 'districts' && id) setIds(ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id]);
  };
  const byId = useMemo(() => new Map(districts.features.map(f => [f.properties.id, f.properties])), [districts]);

  useEffect(() => {
    let made: MLMap | undefined, closed = false;
    loadBasemap().then(style => {
      if (closed || !box.current) return;
      const m = made = new maplibregl.Map({ container: box.current, style, bounds: state.area.bounds, fitBoundsOptions: { padding: 60 }, maxBounds: [-25, 38, 45, 64], doubleClickZoom: false });
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      m.on('load', () => {
        const below = firstLabel(m), none = { type: 'FeatureCollection' as const, features: [] };
        m.addSource('districts', { type: 'geojson', data: districts });
        m.addSource('area', { type: 'geojson', data: none });
        m.addSource('line', { type: 'geojson', data: none });
        m.addLayer({ id: 'fill', type: 'fill', source: 'districts', paint: { 'fill-color': '#27745b', 'fill-opacity': 0 } }, below);
        m.addLayer({ id: 'borders', type: 'line', source: 'districts', paint: { 'line-color': '#9aa69f', 'line-width': .8 } }, below);
        m.addLayer({ id: 'area', type: 'line', source: 'area', paint: { 'line-color': '#27745b', 'line-width': 2.5 } });
        m.addLayer({ id: 'shape', type: 'fill', source: 'line', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#c95c55', 'fill-opacity': .15 } });
        m.addLayer({ id: 'line', type: 'line', source: 'line', paint: { 'line-color': '#c95c55', 'line-width': 3 } });
        m.addLayer({ id: 'dots', type: 'circle', source: 'line', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#c95c55', 'circle-stroke-width': 3 } });
        m.on('click', e => click.current(m.queryRenderedFeatures(e.point, { layers: ['fill'] })[0]?.properties.id));
        // Draw mode. Press on a point: move it. Press on the line: pull a new point
        // out of it. Press anywhere else: add a point, or draw free-hand.
        const pixels = () => points.current.map((p): Point => { const at = m.project(p); return [at.x, at.y]; });
        const update = (next: Point[]) => { points.current = next; setLine(next); };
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
            update([...points.current.slice(0, start), ...keep.map(i => points.current[i])]);
          }
          moving = stroke = -1; last = null;
        };
        m.on('mousedown', e => {
          if (!drawing.current || e.originalEvent.button !== 0) return;
          e.preventDefault(); // do not move the map
          const here: Point = [e.lngLat.lng, e.lngLat.lat], { x, y } = e.point, px = pixels();
          moving = pointAt(x, y);
          if (moving >= 0) return;
          const edge = px.length < 3 ? -1 : px.findIndex((p, i) => distanceToLine([x, y], p, px[(i + 1) % px.length]) < 7);
          if (edge >= 0) {
            moving = edge + 1;
            update([...points.current.slice(0, moving), here, ...points.current.slice(moving)]);
          } else {
            stroke = px.length; last = e.point;
            update([...points.current, here]);
          }
        });
        m.on('mousemove', e => {
          if ((moving >= 0 || stroke >= 0) && !(e.originalEvent.buttons & 1)) finish(); // button was released outside the map
          const here: Point = [e.lngLat.lng, e.lngLat.lat];
          if (moving >= 0) update(points.current.map((p, i) => i === moving ? here : p));
          else if (last && e.point.dist(last) > 6) { last = e.point; update([...points.current, here]); }
          else if (!last) m.getCanvas().style.cursor = drawing.current && pointAt(e.point.x, e.point.y) >= 0 ? 'move' : 'crosshair';
        });
        m.on('mouseup', finish);
        m.getCanvas().style.cursor = 'crosshair';
        setMap(m);
      });
    });
    return () => { closed = true; made?.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { (map?.getSource('area') as GeoJSONSource | undefined)?.setData(state.area.geometry); }, [map, state.area.geometry]);
  useEffect(() => { map?.setPaintProperty('fill', 'fill-opacity', ['case', ['in', ['get', 'id'], ['literal', ids]], .35, 0]); }, [map, ids]);
  useEffect(() => {
    (map?.getSource('line') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [
      ...(line.length > 2 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [[...line, line[0]]] } }]
        : line.length === 2 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } }] : []),
      ...line.map(p => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'Point' as const, coordinates: p } })),
    ] });
  }, [map, line]);

  const find = (text: string) => {
    setSearch(text);
    const hit = districts.features.find(f => `${f.properties.name} · ${f.properties.state}` === text);
    if (!hit) return;
    setMode('districts'); setLine([]); setSearch('');
    if (!ids.includes(hit.properties.id)) setIds([...ids, hit.properties.id]);
    map?.fitBounds(boundsOf(districts, [hit.properties.id]), { padding: 80 });
  };
  const label = mode === 'line' ? 'drawn area' : ids.length === districts.features.length ? 'Germany'
    : ids.length > 3 ? `${ids.length} districts` : ids.map(id => byId.get(id)!.name.replace(', Kreisfreie Stadt', '')).join(' + ');
  const crossed = mode === 'line' && crossesItself(line);
  const ready = mode === 'line' ? line.length >= 3 && !crossed : ids.length > 0;
  const current = state.area.label;
  const joined = current.includes(label) ? current : `${current} + ${label}`;
  const save = async (add: boolean) => {
    setSaving(true); setError('');
    try {
      const next = await saveArea({
        label: !add ? label : joined.length > 90 ? 'Several areas' : joined, add,
        ...(mode === 'line' ? { line } : { districts: ids }),
      });
      setIds([]); setLine([]); onSaved(next);
      map?.fitBounds(next.area.bounds, { padding: 60 });
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };

  return <div className="tile">
    <h2 className="section-title">Collection area: {state.area.label}</h2>
    <p>The app collects data only inside the green line. Choose districts with a click or the search, or draw your own line. Then add it to the current area, or replace the current area.</p>
    <div className="row" style={{ marginBottom: 12 }}>
      <button className={`btn ${mode === 'districts' ? 'soft' : ''}`} onClick={() => { setMode('districts'); setLine([]); }}>Choose districts</button>
      <button className={`btn ${mode === 'line' ? 'soft' : ''}`} onClick={() => { setMode('line'); setIds([]); }}>Draw a line</button>
      <button className="btn" onClick={() => { setMode('districts'); setLine([]); setIds(districts.features.map(f => f.properties.id)); map?.fitBounds(GERMANY, { padding: 20 }); }}>Whole Germany</button>
      <input className="search" list="district-names" value={search} onChange={e => find(e.target.value)} placeholder="Search: München, Leipzig, Harburg ..." aria-label="Search a district" />
      <datalist id="district-names">{districts.features.map(f => <option key={f.properties.id} value={`${f.properties.name} · ${f.properties.state}`} />)}</datalist>
    </div>
    <div style={{ position: 'relative', height: 440, borderRadius: 12, overflow: 'hidden' }}><div ref={box} className="map-canvas" /></div>
    <div className="row" style={{ marginTop: 12 }}>
      <button className="btn primary" disabled={!ready || saving} onClick={() => save(true)}>{saving ? 'Saving ...' : ready ? `Add ${label} to ${current}` : 'Add to the area'}</button>
      <button className="btn" disabled={!ready || saving} onClick={() => save(false)}>{ready ? `Replace ${current}` : 'Replace the area'}</button>
      <button className="btn" disabled={!ids.length && !line.length} onClick={() => { setIds([]); setLine([]); }}>Clear</button>
      {mode === 'line' && line.length > 0 && <button className="btn" onClick={() => setLine(line.slice(0, -1))}>Remove last point</button>}
      <span className="tiny">{mode === 'line' ? `${line.length} points${line.length < 3 ? ' (you need 3 or more)' : ''}. Hold the mouse button and draw around the area, or click point by point. Drag a point to move it. Drag the line to add a point there. Zoom with the mouse wheel.` : ids.length ? `${ids.length} selected.` : 'Click a district to select it.'}</span>
    </div>
    {crossed && <p className="tag warn">The lines cross each other. Drag a point until they do not cross.</p>}
    {error && <p className="tag warn">{error}</p>}
  </div>;
}
