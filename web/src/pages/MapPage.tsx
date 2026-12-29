import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import MapView from '../components/MapView';
import AreaScore from '../components/AreaScore';
import NearBy from '../components/NearBy';
import SettingsPanel from '../components/SettingsPanel';
import { houseCount } from '../components/LoanFields';
import Term from '../components/Term';
import { getPlace, getPlots, type AppState, type Districts, type Place } from '../api/client';
import { calculate, feePercent, money, type Finance, type Values } from '../lib/calc';
import { scoreText, type Parts } from '../lib/score';

const day = (text: string | null) => text ? new Date(text).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'unknown date';

export const SH_MAP = 'https://danord.gdi-sh.de/viewer/resources/apps/VBORIS/index.html?lang=de';

export default function MapPage(props: {
  state: AppState; districts: Districts; finance: Finance; values: Values; testing: boolean;
  onChange: (f: Finance) => void; onSave: () => void; onReset: () => void;
  view: { point: [number, number] | null; plotId?: number }; onPlot: (point: [number, number], plotId?: number) => void;
}) {
  const { state, districts, finance, values } = props;
  const [point, setPoint] = useState<[number, number] | null>(props.view.point), [place, setPlace] = useState<Place | null>(null);
  const [panel, setPanel] = useState<'area' | 'settings'>('area'), [open, setOpen] = useState(false), [error, setError] = useState('');
  const [color, setColor] = useState<'price' | 'area'>('price');
  const [plots, setPlots] = useState<[number, number][]>([]);
  useEffect(() => { getPlots().then(all => setPlots(all.flatMap(p => p.lng !== null && p.lat !== null ? [[p.lng, p.lat] as [number, number]] : []))).catch(e => setError((e as Error).message)); }, []);
  const latest = useRef(0);
  const version = state.area.updatedAt + state.sources.map(s => s.lastOk).join();
  useEffect(() => {
    if (!point) return;
    const mine = ++latest.current; // ignore the answer of an older click
    getPlace(...point).then(p => { if (mine === latest.current) { setPlace(p); setError(''); } })
      .catch(e => { if (mine === latest.current) { setPlace(null); setError((e as Error).message); } });
  }, [point, version]);

  const zone = place?.zones.find(z => z.kind === 'house');
  const calc = zone && calculate(finance, values, zone.value, zone.state);
  const source = state.sources.find(s => s.key === zone?.source);
  const inArea = state.sources.filter(s => s.inArea);
  const missing = place?.district && state.missingStates.includes(place.district.state);

  return <div className="content full"><div className="map-layout">
    <div className="map-card">
      <MapView state={state} districts={districts} finance={finance} values={values} color={color} plots={plots} point={point} center={props.view.point} selected={zone?.id ?? null} onPick={(lng, lat) => { setPoint([lng, lat]); setPanel('area'); setOpen(true); }} />
      <div className="map-toolbar">{(['price', 'area'] as const).map(c => <button key={c} className={color === c ? 'active' : ''} aria-pressed={color === c} onClick={() => setColor(c)}>{c === 'price' ? 'Price score' : 'Area score'}</button>)}</div>
      <div className="map-legend"><b>{color === 'price' ? 'Price score: can you pay it?' : 'Area score: is it a good place?'}</b><div className="legend-bar" /><div className="row" style={{ justifyContent: 'space-between', width: 150 }}>{(color === 'price' ? ['≤50', '75', '100'] : ['≤20', '50', '≥80']).map(t => <span key={t}>{t}</span>)}</div><div style={{ marginTop: 6 }}>Gray = outside the area</div></div>
    </div>
    {panel === 'settings' ? <SettingsPanel {...props} onClose={() => setPanel('area')} /> : <div className={`panel map-panel ${open ? 'open' : ''}`}>
      <div className="panel-head" onClick={() => setOpen(!open)}><div><div className="eyebrow">{zone ? zone.municipality && zone.name ? `${zone.municipality} · ${zone.state}` : zone.state : place?.district ? `${place.district.name} · ${place.district.state}` : state.area.label}</div>
        <h2>{zone ? zone.name ?? zone.municipality ?? 'Selected zone' : 'Click the map'}</h2></div>
        <button className="btn" onClick={e => { e.stopPropagation(); setPanel('settings'); }}><SlidersHorizontal size={14} />Settings</button></div>
      {props.testing && <p className="tag warn">Testing - not saved</p>}
      {error && <p className="tag warn">{error}</p>}
      {props.view.plotId && <p className="note"><b>Click the place of your plot</b>, then click the button.</p>}
      {point && place?.district && <button className="btn primary" style={{ marginTop: 12 }} onClick={() => props.onPlot(point, props.view.plotId)}>{props.view.plotId ? 'Use this place for my plot' : 'Add a plot here'}</button>}
      {!place && !error && <><p className="note">Click a colored place to see its land value and what a house there would cost you.</p>
        {inArea.map(s => <p key={s.key} className="note"><b>{s.title}</b><br />{s.status === 'running' ? 'Collecting now ...' : s.status === 'failed' ? `Collecting failed: ${s.message}` : s.zones ? `${s.zones.toLocaleString('en-US')} saved` : 'No data yet'}</p>)}
        {state.missingStates.length > 0 && <p className="note"><b>No data source yet:</b> {state.missingStates.join(', ')}</p>}</>}
      {place && !zone && <p className="note">{!place.district ? 'This place is outside Germany.' : !place.inside ? 'This place is outside the collection area. The admin can add it under Admin → Areas.'
        : missing ? `No land value for ${place.district.state} in the app.` : place.zones.length ? 'No land value for houses here. This place has values for other uses only:' : 'No data: the source has no land value for this place.'}</p>}
      {place && !zone && missing && place.district?.state === 'Schleswig-Holstein' && <p className="note">Schleswig-Holstein does not allow apps to copy its land values. <a href={SH_MAP} target="_blank" rel="noreferrer">Open the official map</a> and look there.</p>}
      {place && !zone && place.zones.map(z => <p className="note" key={z.id}>{z.use ?? z.kind}: <b>{money(z.value)}/m²</b></p>)}
      {zone && calc && <>
        <div className="score-ring"><div className="score" style={{ color: scoreText(calc.priceScore, 50, 100) }}>{calc.priceScore}</div><div><b>Price score{finance.estimated && ' · estimate'}</b><div className="score-label">{finance.loanFamilies > 1 ? `Budget of ${finance.loanFamilies} families` : 'Your budget'} pays {calc.priceScore}% of the cost</div></div></div>
        <p className={`tag ${calc.missing ? 'warn' : ''}`} style={{ margin: '14px 0 0' }}>{calc.missing ? `${money(calc.missing)} missing` : 'Fits the budget'}</p>
        <div className="stat-grid">
          <div className="stat"><small>Official land value <Term id="bodenrichtwert" /></small><strong>{money(zone.value)}/m²</strong></div>
          <div className="stat"><small>Total for {houseCount(finance.loanFamilies)}</small><strong>{money(calc.total)}</strong></div>
          <div className="stat"><small>{finance.loanFamilies > 1 ? 'Budget together' : 'Your budget'} <Term id="eigenkapital" /></small><strong>{money(calc.budget)}</strong></div>
          <div className="stat"><small>Price score</small><strong>{calc.priceScore}</strong></div></div>
        <table className="breakdown"><tbody>
          <tr><td>Land, {finance.loanFamilies > 1 && `${finance.loanFamilies} × `}{finance.plotSize} m² (value +{Math.round((values.landMarketFactor - 1) * 100)}%)</td><td>{money(calc.land)}</td></tr>
          <tr><td>Buying fees {feePercent(zone.state).toFixed(2)}% <Term id="grunderwerbsteuer" /></td><td>{money(calc.fees)}</td></tr>
          <tr><td>{finance.loanFamilies > 1 ? `Houses, ${finance.loanFamilies} × ` : 'House, '}{finance.houseSize} m²</td><td>{money(calc.house)}</td></tr>
          <tr><td>Side costs {values.sideCostsPercent}% <Term id="baunebenkosten" /></td><td>{money(calc.sideCosts)}</td></tr>
          <tr><td>Outside work</td><td>{money(calc.outsideWork)}</td></tr>
          {calc.extras > 0 && <tr><td>Your extras</td><td>{money(calc.extras)}</td></tr>}
          <tr><td>{calc.hasOffer ? finance.offer.old ? 'Loan from your offer, with interest of today' : 'Loan from your bank offer' : 'Possible loan (rule)'} <Term id="tilgung" /></td><td>{money(calc.loan)}</td></tr></tbody></table>
        <p className="tiny">{zone.use && <>Use: {zone.use}<br /></>}{zone.plotSize && <>Value is for a typical plot of {zone.plotSize} m²<br /></>}Value from {day(zone.refDate)} · collected {day(source?.lastOk ?? null)}<br />Source: {source?.attribution}</p>
      </>}
      {place?.inside && <><AreaScore parts={{ ...place.score, price: zone?.priceScore ?? null } as Parts} weights={finance.weights} testing={props.testing} onWeights={weights => props.onChange({ ...finance, weights })} onSave={props.onSave} /><NearBy place={place} state={state} /></>}
    </div>}
  </div></div>;
}
