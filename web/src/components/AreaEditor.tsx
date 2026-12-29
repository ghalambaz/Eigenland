import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { Map as MLMap, type GeoJSONSource } from 'maplibre-gl';
import { saveArea, type AppState, type Districts } from '../api/client';
import { firstLabel, GERMANY, loadBasemap } from '../lib/basemap';

type Point = [number, number];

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
  const click = useRef<(point: Point, id?: string) => void>(() => {});
  click.current = (point, id) => {
    if (mode === 'line') setLine([...line, point]);
    else if (id) setIds(ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id]);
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
        m.addLayer({ id: 'line', type: 'line', source: 'line', paint: { 'line-color': '#c95c55', 'line-width': 3 } });
        m.addLayer({ id: 'dots', type: 'circle', source: 'line', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#c95c55', 'circle-stroke-width': 3 } });
        m.on('click', e => click.current([e.lngLat.lng, e.lngLat.lat], m.queryRenderedFeatures(e.point, { layers: ['fill'] })[0]?.properties.id));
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
      ...(line.length > 1 ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line.length > 2 ? [...line, line[0]] : line } }] : []),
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
  const label = mode === 'line' ? 'Drawn area' : ids.length === districts.features.length ? 'Germany'
    : ids.length > 3 ? `${ids.length} districts` : ids.map(id => byId.get(id)!.name.replace(', Kreisfreie Stadt', '')).join(' + ');
  const ready = mode === 'line' ? line.length >= 3 : ids.length > 0;
  const save = async () => {
    setSaving(true); setError('');
    try {
      const next = await saveArea(mode === 'line' ? { label, line } : { label, districts: ids });
      setIds([]); setLine([]); onSaved(next);
      map?.fitBounds(next.area.bounds, { padding: 60 });
    } catch (e) { setError((e as Error).message); } finally { setSaving(false); }
  };

  return <div className="tile">
    <h2 className="section-title">Collection area: {state.area.label}</h2>
    <p>The app collects data only inside the green line. Choose districts with a click or the search, or draw your own line.</p>
    <div className="row" style={{ marginBottom: 12 }}>
      <button className={`btn ${mode === 'districts' ? 'soft' : ''}`} onClick={() => { setMode('districts'); setLine([]); }}>Choose districts</button>
      <button className={`btn ${mode === 'line' ? 'soft' : ''}`} onClick={() => { setMode('line'); setIds([]); }}>Draw a line</button>
      <button className="btn" onClick={() => { setMode('districts'); setLine([]); setIds(districts.features.map(f => f.properties.id)); map?.fitBounds(GERMANY, { padding: 20 }); }}>Whole Germany</button>
      <input className="search" list="district-names" value={search} onChange={e => find(e.target.value)} placeholder="Search: München, Leipzig, Harburg ..." aria-label="Search a district" />
      <datalist id="district-names">{districts.features.map(f => <option key={f.properties.id} value={`${f.properties.name} · ${f.properties.state}`} />)}</datalist>
    </div>
    <div style={{ position: 'relative', height: 440, borderRadius: 12, overflow: 'hidden' }}><div ref={box} className="map-canvas" /></div>
    <div className="row" style={{ marginTop: 12 }}>
      <button className="btn primary" disabled={!ready || saving} onClick={save}>{saving ? 'Saving ...' : ready ? `Save: ${label}` : 'Save'}</button>
      <button className="btn" disabled={!ids.length && !line.length} onClick={() => { setIds([]); setLine([]); }}>Clear</button>
      {mode === 'line' && line.length > 0 && <button className="btn" onClick={() => setLine(line.slice(0, -1))}>Remove last point</button>}
      <span className="tiny">{mode === 'line' ? `${line.length} points. Click the map to add a point.` : ids.length ? `${ids.length} selected. This replaces the current area.` : 'Click a district to select it.'}</span>
    </div>
    {error && <p className="tag warn">{error}</p>}
  </div>;
}
