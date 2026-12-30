import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Compass, SlidersHorizontal } from 'lucide-react';
import MapView from '../components/MapView';
import Advisor, { type Marker, type Tool } from '../components/Advisor';
import AreaScore from '../components/AreaScore';
import Ground from '../components/Ground';
import NearBy from '../components/NearBy';
import SettingsPanel from '../components/SettingsPanel';
import { houseCount } from '../components/LoanFields';
import Term from '../components/Term';
import { getPlace, getPlots, type AppState, type Districts, type Place } from '../api/client';
import { calculate, feePercent, money, type Finance, type Values } from '../lib/calc';
import { scoreText, type Parts } from '../lib/score';
import type { Point } from '../lib/shape';
import { areaName, date, num, raw, rich, serverText, t } from '../lib/i18n';

const day = (text: string | null) => text ? date(text, { day: 'numeric', month: 'short', year: 'numeric' }) : t('unknown date');

export const SH_MAP = 'https://danord.gdi-sh.de/viewer/resources/apps/VBORIS/index.html?lang=de';

export default function MapPage(props: {
  state: AppState; districts: Districts | null; finance: Finance; values: Values; testing: boolean;
  onChange: (f: Finance) => void; onSave: () => void; onReset: () => void;
  view: { point: [number, number] | null; plotId?: number }; onPlot: (point: [number, number], plotId?: number) => void;
}) {
  const { state, districts, finance, values } = props;
  const [point, setPoint] = useState<[number, number] | null>(props.view.point), [place, setPlace] = useState<Place | null>(null);
  const [panel, setPanel] = useState<'area' | 'settings' | 'advisor'>('area'), [open, setOpen] = useState(false), [error, setError] = useState('');
  const [color, setColor] = useState<'price' | 'area'>('price');
  const [plots, setPlots] = useState<[number, number][]>([]);
  useEffect(() => { getPlots().then(all => setPlots(all.flatMap(p => p.lng !== null && p.lat !== null ? [[p.lng, p.lat] as [number, number]] : []))).catch(e => setError((e as Error).message)); }, []);
  // The advisor stays in memory while you look at the details of a place.
  const [advisor, setAdvisor] = useState(false), [tool, setTool] = useState<Tool>('none');
  const [line, setLine] = useState<Point[]>([]), [points, setPoints] = useState<Point[]>([]);
  const [markers, setMarkers] = useState<Marker[]>([]), [picked, setPicked] = useState<{ text: string } | null>(null), [fit, setFit] = useState<Point[] | null>(null);
  const openAdvisor = () => { setAdvisor(true); setPanel('advisor'); setOpen(true); setPoint(null); setPlace(null); setColor('area'); };
  const closeAdvisor = () => { setAdvisor(false); setTool('none'); setLine([]); setPoints([]); setMarkers([]); setPanel('area'); };
  const showPlace = (lng: number, lat: number) => { setPoint([lng, lat]); setPanel('area'); setOpen(true); };
  const latest = useRef(0);
  useEffect(() => {
    if (!point) return;
    const mine = ++latest.current; // ignore the answer of an older click
    getPlace(...point).then(p => { if (mine === latest.current) { setPlace(p); setError(''); } })
      .catch(e => { if (mine === latest.current) { setPlace(null); setError((e as Error).message); } });
  }, [point, state.version]);

  const zone = place?.zones.find(z => z.kind === 'house');
  const calc = zone && calculate(finance, values, zone.value, zone.state);
  const source = state.sources.find(s => s.key === zone?.source);
  const inArea = state.sources.filter(s => s.inArea);
  const missing = place?.district && state.missingStates.includes(place.district.state);

  return <div className="content full"><div className="map-layout">
    <div className="map-card">
      <MapView state={state} districts={districts} finance={finance} values={values} color={color} plots={plots} point={point} center={props.view.point} selected={zone?.id ?? null} onPick={(lng, lat) => { if (tool !== 'points') showPlace(lng, lat); else if (panel === 'advisor' && points.length < 5) setPoints([...points, [lng, lat]]); else if (panel !== 'advisor') showPlace(lng, lat); }}
        tool={panel === 'advisor' ? tool : 'none'} line={line} onLine={setLine} markers={markers} onMarker={text => { setPicked({ text }); setPanel('advisor'); setOpen(true); }} fit={fit} />
      <div className="map-toolbar">{(['price', 'area'] as const).map(c => <button key={c} className={color === c ? 'active' : ''} aria-pressed={color === c} onClick={() => setColor(c)}>{c === 'price' ? t('Price score') : t('Area score')}</button>)}</div>
      {!advisor && <button className="map-advisor" onClick={openAdvisor}><Compass size={19} /><span>{t('Advisor')}</span></button>}
      <div className="map-legend"><b>{color === 'price' ? t('Price score: can you pay it?') : t('Area score: is it a good place?')}</b><div className="legend-bar" /><div className="row" style={{ justifyContent: 'space-between', width: 150 }}>{(color === 'price' ? ['≤50', '75', '100'] : ['≤20', '50', '≥80']).map(step => <span key={step}>{t(step)}</span>)}</div><div style={{ marginTop: 6 }}>{t('Gray = outside the area')}</div></div>
    </div>
    {advisor && <div className={`panel map-panel ${open ? 'open' : ''}`} style={panel === 'advisor' ? undefined : { display: 'none' }}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      <Advisor hidden={panel !== 'advisor'} state={state} finance={finance} values={values} testing={props.testing} line={line} points={points} tool={tool} onTool={next => { setTool(next); if (next !== 'none' && innerWidth <= 720) setOpen(false); }} onLine={setLine} onPoints={setPoints}
        onMarkers={setMarkers} onFit={setFit} picked={picked} onDetails={([lng, lat]) => showPlace(lng, lat)} onWeights={weights => props.onChange({ ...finance, weights })} onSave={props.onSave} onClose={closeAdvisor} /></div>}
    {panel === 'advisor' ? null : panel === 'settings' ? <SettingsPanel {...props} onClose={() => setPanel('area')} /> : <div className={`panel map-panel ${open ? 'open' : ''}`}>
      <div className="panel-head" onClick={() => setOpen(!open)}><div><div className="eyebrow"><bdi>{zone ? zone.municipality && zone.name ? `${zone.municipality} · ${zone.state}` : zone.state : place?.district ? `${place.district.name} · ${place.district.state}` : areaName(state.area.label)}</bdi></div>
        <h2><bdi>{zone ? zone.name ?? zone.municipality ?? t('Selected zone') : t('Click the map')}</bdi></h2></div>
        <button className="btn" onClick={e => { e.stopPropagation(); setPanel('settings'); }}><SlidersHorizontal size={14} />{t('Settings')}</button></div>
      {advisor && <button className="btn soft" style={{ marginTop: 12 }} onClick={() => setPanel('advisor')}><ArrowLeft size={14} className="mirror" />{t('Back to the advisor')}</button>}
      {props.testing && <p className="tag warn">{t('Testing - not saved')}</p>}
      {error && <p className="tag warn">{error}</p>}
      {props.view.plotId && <p className="note"><b>{t('Click the place of your plot')}</b>{t(', then click the button.')}</p>}
      {point && place?.district && <button className="btn primary" style={{ marginTop: 12 }} onClick={() => props.onPlot(point, props.view.plotId)}>{props.view.plotId ? t('Use this place for my plot') : t('Add a plot here')}</button>}
      {!place && !error && <><p className="note">{t('Click a colored place to see its land value and what a house there would cost you.')}</p>
        {inArea.map(s => <p key={s.key} className="note"><b>{t(s.title)}</b><br />{s.status === 'running' ? t('Collecting now ...') : s.status === 'failed' ? t('Collecting failed: {message}', { message: serverText(s.message) }) : s.zones ? t('{n} saved', { n: num(s.zones) }) : t('No data yet')}</p>)}
        {state.missingStates.length > 0 && <p className="note"><b>{t('No data source yet:')}</b> <bdi>{state.missingStates.join(', ')}</bdi></p>}</>}
      {place && !zone && <p className="note">{!place.district ? t('This place is outside Germany.') : !place.inside ? t('This place is outside the collection area. The admin can add it under Admin → Areas.')
        : missing ? t('No land value for {state} in the app.', { state: place.district.state }) : place.zones.length ? t('No land value for houses here. This place has values for other uses only:') : t('No data: the source has no land value for this place.')}</p>}
      {place && !zone && missing && place.district?.state === 'Schleswig-Holstein' && <p className="note">{rich('Schleswig-Holstein does not allow apps to copy its land values. {link} and look there.', { link: <a href={SH_MAP} target="_blank" rel="noreferrer">{t('Open the official map')}</a> })}</p>}
      {place && !zone && place.zones.map(z => <p className="note" key={z.id}><bdi>{z.use ?? t(z.kind)}</bdi>: <b>{t('{value}/m²', { value: money(z.value) })}</b></p>)}
      {zone && calc && <>
        <div className="score-ring"><div className="score" style={{ color: scoreText(calc.priceScore, 50, 100) }}>{raw(calc.priceScore)}</div><div><b>{finance.estimated ? t('Price score · estimate') : t('Price score')}</b><div className="score-label">{finance.loanFamilies > 1 ? t('Budget of {n} families pays {percent}% of the cost', { n: finance.loanFamilies, percent: calc.priceScore }) : t('Your budget pays {percent}% of the cost', { percent: calc.priceScore })}</div></div></div>
        <p className={`tag ${calc.missing ? 'warn' : ''}`} style={{ margin: '14px 0 0' }}>{calc.missing ? t('{amount} missing', { amount: money(calc.missing) }) : t('Fits the budget')}</p>
        <div className="stat-grid">
          <div className="stat"><small>{t('Official land value')} <Term id="bodenrichtwert" /></small><strong>{t('{value}/m²', { value: money(zone.value) })}</strong></div>
          <div className="stat"><small>{t('Total for {houses}', { houses: houseCount(finance.loanFamilies) })}</small><strong>{money(calc.total)}</strong></div>
          <div className="stat"><small>{finance.loanFamilies > 1 ? t('Budget together') : t('Your budget')} <Term id="eigenkapital" /></small><strong>{money(calc.budget)}</strong></div>
          <div className="stat"><small>{t('Price score')}</small><strong>{raw(calc.priceScore)}</strong></div></div>
        <table className="breakdown"><tbody>
          <tr><td>{finance.loanFamilies > 1 ? t('Land, {n} × {size} m² (value +{percent}%)', { n: finance.loanFamilies, size: finance.plotSize, percent: Math.round((values.landMarketFactor - 1) * 100) }) : t('Land, {size} m² (value +{percent}%)', { size: finance.plotSize, percent: Math.round((values.landMarketFactor - 1) * 100) })}</td><td>{money(calc.land)}</td></tr>
          <tr><td>{t('Buying fees {percent}%', { percent: raw(feePercent(zone.state).toFixed(2)) })} <Term id="grunderwerbsteuer" /></td><td>{money(calc.fees)}</td></tr>
          <tr><td>{finance.loanFamilies > 1 ? t('Houses, {n} × {size} m²', { n: finance.loanFamilies, size: finance.houseSize }) : t('House, {size} m²', { size: finance.houseSize })}</td><td>{money(calc.house)}</td></tr>
          <tr><td>{t('Side costs {percent}%', { percent: values.sideCostsPercent })} <Term id="baunebenkosten" /></td><td>{money(calc.sideCosts)}</td></tr>
          <tr><td>{t('Outside work')}</td><td>{money(calc.outsideWork)}</td></tr>
          {calc.extras > 0 && <tr><td>{t('Your extras')}</td><td>{money(calc.extras)}</td></tr>}
          <tr><td>{calc.hasOffer ? finance.offer.old ? t('Loan from your offer, with interest of today') : t('Loan from your bank offer') : t('Possible loan (rule)')} <Term id="tilgung" /></td><td>{money(calc.loan)}</td></tr></tbody></table>
        <p className="tiny">{zone.use && <>{t('Use: {use}', { use: zone.use })}<br /></>}{zone.plotSize && <>{t('Value is for a typical plot of {n} m²', { n: zone.plotSize })}<br /></>}{t('Value from {date} · collected {collected}', { date: day(zone.refDate), collected: day(source?.lastOk ?? null) })}<br />{rich('Source: {source}', { source: <bdi dir="ltr">{source?.attribution}</bdi> })}</p>
      </>}
      {place?.inside && <><AreaScore parts={{ ...place.score, price: zone?.priceScore ?? null } as Parts} weights={finance.weights} testing={props.testing} onWeights={weights => props.onChange({ ...finance, weights })} onSave={props.onSave} /><NearBy place={place} state={state} /></>}
      {place && point && <Ground place={place} point={point} basement={finance.basement} />}
    </div>}
  </div></div>;
}
