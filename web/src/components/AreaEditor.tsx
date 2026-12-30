import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { Map as MLMap, type GeoJSONSource } from 'maplibre-gl';
import { saveArea, type AppState, type Districts } from '../api/client';
import { firstLabel, GERMANY, loadBasemap, mapLabels } from '../lib/basemap';
import { areaName, language, t } from '../lib/i18n';
import { addDrawing, showDrawing } from '../lib/draw';
import { crossesItself, type Point } from '../lib/shape';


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
        m.addLayer({ id: 'fill', type: 'fill', source: 'districts', paint: { 'fill-color': '#27745b', 'fill-opacity': 0 } }, below);
        m.addLayer({ id: 'borders', type: 'line', source: 'districts', paint: { 'line-color': '#9aa69f', 'line-width': .8 } }, below);
        m.addLayer({ id: 'area', type: 'line', source: 'area', paint: { 'line-color': '#27745b', 'line-width': 2.5 } });
        m.on('click', e => click.current(m.queryRenderedFeatures(e.point, { layers: ['fill'] })[0]?.properties.id));
        addDrawing(m, '#c95c55', { active: () => drawing.current, get: () => points.current, set: next => { points.current = next; setLine(next); } });
        m.getCanvas().style.cursor = 'crosshair';
        setMap(m);
      });
    });
    return () => { closed = true; made?.remove(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (map) mapLabels(map); }, [map, language()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { (map?.getSource('area') as GeoJSONSource | undefined)?.setData(state.area.geometry); }, [map, state.area.geometry]);
  useEffect(() => { map?.setPaintProperty('fill', 'fill-opacity', ['case', ['in', ['get', 'id'], ['literal', ids]], .35, 0]); }, [map, ids]);
  useEffect(() => {
    if (map) showDrawing(map, line);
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
  // Districts that the area touches. Adding them closes the gaps at its border.
  const touched = districts.features.filter(f => f.properties.active && !f.properties.whole).map(f => f.properties.id);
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
    <h2 className="section-title">{t('Collection area: {area}', { area: areaName(state.area.label) })}</h2>
    <p>{t('The app collects data only inside the green line. Choose districts with a click or the search, or draw your own line. Then add it to the current area, or replace the current area.')} {t('Is a town missing? Your line can cut a district in two. With "Whole districts at the border" you add the rest.')}</p>
    <div className="row" style={{ marginBottom: 12 }}>
      <button className={`btn ${mode === 'districts' ? 'soft' : ''}`} onClick={() => { setMode('districts'); setLine([]); }}>{t('Choose districts')}</button>
      <button className={`btn ${mode === 'line' ? 'soft' : ''}`} onClick={() => { setMode('line'); setIds([]); }}>{t('Draw a line')}</button>
      <button className="btn" onClick={() => { setMode('districts'); setLine([]); setIds(districts.features.map(f => f.properties.id)); map?.fitBounds(GERMANY, { padding: 20 }); }}>{t('Whole Germany')}</button>
      {touched.length > 0 && <button className="btn" onClick={() => { setMode('districts'); setLine([]); setIds(touched); map?.fitBounds(boundsOf(districts, touched), { padding: 30 }); }}>{t('Whole districts at the border ({n})', { n: touched.length })}</button>}
      <input className="search" list="district-names" value={search} onChange={e => find(e.target.value)} placeholder={t('Search: München, Leipzig, Harburg ...')} aria-label={t('Search a district')} />
      <datalist id="district-names">{districts.features.map(f => <option key={f.properties.id} value={`${f.properties.name} · ${f.properties.state}`} />)}</datalist>
    </div>
    <div style={{ position: 'relative', height: 440, borderRadius: 12, overflow: 'hidden' }}><div ref={box} className="map-canvas" dir="ltr" /></div>
    <div className="row" style={{ marginTop: 12 }}>
      <button className="btn primary" disabled={!ready || saving} onClick={() => save(true)}>{saving ? t('Saving ...') : ready ? t('Add {label} to {current}', { label: areaName(label), current: areaName(current) }) : t('Add to the area')}</button>
      <button className="btn" disabled={!ready || saving} onClick={() => save(false)}>{ready ? t('Replace {current}', { current: areaName(current) }) : t('Replace the area')}</button>
      <button className="btn" disabled={!ids.length && !line.length} onClick={() => { setIds([]); setLine([]); }}>{t('Clear')}</button>
      {mode === 'line' && line.length > 0 && <button className="btn" onClick={() => setLine(line.slice(0, -1))}>{t('Remove last point')}</button>}
      <span className="tiny">{mode === 'line' ? `${line.length < 3 ? t('{n} points (you need 3 or more).', { n: line.length }) : t('{n} points.', { n: line.length })} ${t('Hold the mouse button and draw around the area, or click point by point. Drag a point to move it. Drag the line to add a point there. Zoom with the mouse wheel.')}` : ids.length ? t('{n} selected.', { n: ids.length }) : t('Click a district to select it.')}</span>
    </div>
    {crossed && <p className="tag warn">{t('The lines cross each other. Drag a point until they do not cross.')}</p>}
    {error && <p className="tag warn">{error}</p>}
  </div>;
}
