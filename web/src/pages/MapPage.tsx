import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Compass, ListChecks, Route, SlidersHorizontal } from 'lucide-react';
import MapView from '../components/MapView';
import Advisor, { type Marker, type Tool } from '../components/Advisor';
import AreaScore from '../components/AreaScore';
import Directions, { type Ends, type Way } from '../components/Directions';
import GetThere from '../components/GetThere';
import Ground from '../components/Ground';
import NearBy from '../components/NearBy';
import Report, { type Shown } from '../components/Report';
import SettingsPanel from '../components/SettingsPanel';
import { houseCount } from '../components/LoanFields';
import Term from '../components/Term';
import { getPlace, getPlots, type AppState, type Districts, type Place } from '../api/client';
import { calculate, feePercent, money, type Finance, type Values } from '../lib/calc';
import { scoreText, type Parts } from '../lib/score';
import type { Point } from '../lib/shape';
import { ICONS, KINDS, type Area, type Part } from '../lib/mapLayers';
import { KIND_NAMES } from '../lib/travel';
import { areaName, date, num, raw, rich, serverText, t } from '../lib/i18n';

const day = (text: string | null) => text ? date(text, { day: 'numeric', month: 'short', year: 'numeric' }) : t('unknown date');

export const SH_MAP = 'https://danord.gdi-sh.de/viewer/resources/apps/VBORIS/index.html?lang=de';

// The choices for the map are kept in this browser.
const read = <T,>(key: string, other: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return other; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

export default function MapPage(props: {
  state: AppState; districts: Districts | null; finance: Finance; values: Values; testing: boolean;
  onChange: (f: Finance) => void; onSave: () => void; onReset: () => void;
  view: { point: [number, number] | null; plotId?: number }; onKeep: (part: Partial<Finance>) => void; onPlot: (point: [number, number], plotId?: number) => void;
}) {
  const { state, districts, finance, values } = props;
  const [point, setPoint] = useState<[number, number] | null>(props.view.point), [place, setPlace] = useState<Place | null>(null);
  const [panel, setPanel] = useState<'area' | 'settings' | 'advisor' | 'directions' | 'report'>('area'), [open, setOpen] = useState(false), [error, setError] = useState('');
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
  const [lines, setLines] = useState(() => read<unknown>('eigenland.map.lines', false) === true);
  const [hidden, setHidden] = useState<string[]>(() => { const list = read<string[]>('eigenland.map.hidden', []); return Array.isArray(list) ? list : []; });
  const [kinds, setKinds] = useState(false); // kinds = is the list "Places" open?
  const toggleLines = () => { write('eigenland.map.lines', !lines); setLines(!lines); };
  const toggleKind = (kind: string) => { const next = hidden.includes(kind) ? hidden.filter(k => k !== kind) : [...hidden, kind]; write('eigenland.map.hidden', next); setHidden(next); };
  // Directions: A and B, the field that the next map click fills, and the way on the map.
  const [ends, setEnds] = useState<Ends>([null, null]), [aim, setAim] = useState(0), [way, setWay] = useState<Way>('transit'), [route, setRoute] = useState<Part[]>([]);
  const directing = panel === 'directions', [changing, setChanging] = useState(false); // changing = the full A and B fields are open
  const marks = useMemo(() => directing ? ends.map(end => end && [end.lng, end.lat] as [number, number]) : [], [directing, ends]);
  const shownRoute = useMemo(() => directing && ends[0] && ends[1] ? route : [], [directing, ends, route]);
  const openDirections = (next: Ends = ends) => { setEnds(next); setAim(next[0] && !next[1] ? 1 : next[1] && !next[0] ? 0 : aim); setRoute([]); setPanel('directions'); setOpen(true); setKinds(false); setChanging(false); };
  const clickDirections = (lng: number, lat: number) => {
    if (ends[0] && ends[1] && !changing) return; // the fields are closed: a click must not move A or B by surprise
    const next: Ends = aim === 0 ? [{ name: '', lng, lat }, ends[1]] : [ends[0], { name: '', lng, lat }];
    setEnds(next);
    if (!next[1 - aim]) setAim(1 - aim); else { setOpen(true); setChanging(false); }
  };
  // The report "within n minutes": what the map shows, and the place chosen in its list.
  const [reported, setReported] = useState<Shown | null>(null), [focus, setFocus] = useState<[number, number] | null>(null);
  const reporting = panel === 'report' && point !== null;
  const area = useMemo((): Area | null => !reporting || !reported || reported.point !== point ? null : {
    center: reported.point, metres: reported.around.metres,
    places: Object.entries(reported.around.places).flatMap(([kind, list]) => list.map(p => ({ kind: kind as Area['places'][number]['kind'], name: p.name ?? '', lines: p.lines ?? '', at: [p.lng, p.lat] as [number, number] }))),
  }, [reporting, reported, point]);
  useEffect(() => setFocus(null), [point, panel]);
  const latest = useRef(0);
  useEffect(() => {
    if (!point) return;
    const mine = ++latest.current; // ignore the answer of an older click
    getPlace(...point, finance.nearCount).then(p => { if (mine === latest.current) { setPlace(p); setError(''); } })
      .catch(e => { if (mine === latest.current) { setPlace(null); setError((e as Error).message); } });
  }, [point, state.version, finance.nearCount]);

  const zone = place?.zones.find(z => z.kind === 'house');
  const calc = zone && calculate(finance, values, zone.value, zone.state);
  const source = state.sources.find(s => s.key === zone?.source);
  const inArea = state.sources.filter(s => s.inArea);
  const missing = place?.district && state.missingStates.includes(place.district.state);

  return <div className="content full"><div className="map-layout">
    <div className="map-card">
      <MapView state={state} districts={districts} finance={finance} values={values} color={color} plots={plots} point={point} center={props.view.point} selected={zone?.id ?? null} onPick={(lng, lat) => { setKinds(false); if (directing) clickDirections(lng, lat); else if (panel === 'report') { setPoint([lng, lat]); setOpen(true); } else if (tool !== 'points') showPlace(lng, lat); else if (panel === 'advisor' && points.length < 5) setPoints([...points, [lng, lat]]); else if (panel !== 'advisor') showPlace(lng, lat); }}
        tool={panel === 'advisor' ? tool : 'none'} line={line} onLine={setLine} markers={markers} onMarker={text => { setPicked({ text }); setPanel('advisor'); setOpen(true); }} fit={fit} lines={lines} hidden={hidden} route={shownRoute} ends={marks} area={area} focus={area ? focus : null} />
      <div className="map-tools">
        <div className="map-toolbar">{(['price', 'area'] as const).map(c => <button key={c} className={color === c ? 'active' : ''} aria-pressed={color === c} onClick={() => setColor(c)}>{c === 'price' ? t('Price score') : t('Area score')}</button>)}</div>
        <div className="map-toolbar"><button className={lines ? 'active' : ''} aria-pressed={lines} onClick={toggleLines}>{t('Lines')}</button>
          <button className={kinds ? 'active' : ''} aria-expanded={kinds} onClick={() => setKinds(!kinds)}>{t('Places')}</button></div>
        {kinds && <div className="map-kinds">{KINDS.map(([kind]) => <label key={kind}><input type="checkbox" checked={!hidden.includes(kind)} onChange={() => toggleKind(kind)} /><img src={ICONS[kind].toDataURL()} alt="" />{t(KIND_NAMES[kind])}</label>)}
          <p className="tiny">{t('Stations show first. Zoom in to see the other places.')}</p></div>}
      </div>
      <div className="map-actions">
        {!advisor && <button className="map-advisor" onClick={openAdvisor}><Compass size={19} /><span>{t('Advisor')}</span></button>}
        {!directing && <button className="map-advisor second" onClick={() => openDirections()}><Route size={19} /><span>{t('Directions')}</span></button>}
      </div>
      <div className="map-legend"><b>{color === 'price' ? t('Price score: can you pay it?') : t('Area score: is it a good place?')}</b><div className="legend-bar" /><div className="row" style={{ justifyContent: 'space-between', width: 150 }}>{(color === 'price' ? ['≤50', '75', '100'] : ['≤20', '50', '≥80']).map(step => <span key={step}>{t(step)}</span>)}</div><div style={{ marginTop: 6 }}>{color === 'price' ? t('Gray = no land price or outside the area') : t('Gray = outside the area')}</div>
        {color === 'area' && state.missingStates.includes('Schleswig-Holstein') && <div>{t('Schleswig-Holstein: without price')}</div>}</div>
    </div>
    {advisor && <div className={`panel map-panel ${open ? 'open' : ''}`} style={panel === 'advisor' ? undefined : { display: 'none' }}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      <Advisor hidden={panel !== 'advisor'} state={state} finance={finance} values={values} testing={props.testing} line={line} points={points} tool={tool} onTool={next => { setTool(next); if (next !== 'none' && innerWidth <= 720) setOpen(false); }} onLine={setLine} onPoints={setPoints}
        onMarkers={setMarkers} onFit={setFit} picked={picked} onDetails={([lng, lat]) => showPlace(lng, lat)} onWeights={weights => props.onChange({ ...finance, weights })} onSave={props.onSave} onClose={closeAdvisor} /></div>}
    {directing && <div className={`panel map-panel ${open ? 'open' : ''}`}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      <Directions ends={ends} aim={aim} changing={changing} onChanging={setChanging} places={finance.places} version={state.version} way={way} onWay={setWay} onEnds={setEnds} onRoute={setRoute}
        onAim={setAim} onClickMap={field => { setAim(field); if (innerWidth <= 720) setOpen(false); }} onClose={() => { setPanel('area'); setRoute([]); }} /></div>}
    {reporting && <div className={`panel map-panel report ${open ? 'open' : ''}`}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      <Report point={point} saved={finance.reportMinutes} state={state} onSave={reportMinutes => props.onKeep({ reportMinutes })} onShown={setReported}
        onFocus={at => { setFocus(at); if (innerWidth <= 720) setOpen(false); }} onBack={() => setPanel('area')}
        onDirections={(name, p) => { setWay('transit'); openDirections([{ name: '', lng: point[0], lat: point[1] }, { name, lng: p.lng, lat: p.lat }]); }} /></div>}
    {panel === 'advisor' || directing || reporting ? null : panel === 'settings' ? <SettingsPanel {...props} onClose={() => setPanel('area')} /> : <div className={`panel map-panel ${open ? 'open' : ''}`}>
      <div className="panel-head" onClick={() => setOpen(!open)}><div><div className="eyebrow"><bdi>{zone ? zone.municipality && zone.name ? `${zone.municipality} · ${zone.state}` : zone.state : place?.district ? `${place.district.name} · ${place.district.state}` : areaName(state.area.label)}</bdi></div>
        <h2><bdi>{zone ? zone.name ?? zone.municipality ?? t('Selected zone') : t('Click the map')}</bdi></h2></div>
        <button className="btn" onClick={e => { e.stopPropagation(); setPanel('settings'); }}><SlidersHorizontal size={14} />{t('Settings')}</button></div>
      {props.testing && <p className="tag warn">{t('Testing - not saved')}</p>}
      {error && <p className="tag warn">{error}</p>}
      {props.view.plotId && <p className="note"><b>{t('Click the place of your plot')}</b>{t(', then click the button.')}</p>}
      <div className="row place-buttons">
        {advisor && <button className="btn soft" onClick={() => setPanel('advisor')}><ArrowLeft size={14} className="mirror" />{t('Back to the advisor')}</button>}
        {point && place?.district && <>
          <button className="btn primary" onClick={() => props.onPlot(point, props.view.plotId)}>{props.view.plotId ? t('Use this place for my plot') : t('Add a plot here')}</button>
          <button className="btn" onClick={() => openDirections([{ name: '', lng: point[0], lat: point[1] }, ends[1]])}>{t('Directions from here')}</button>
          <button className="btn" onClick={() => openDirections([ends[0], { name: '', lng: point[0], lat: point[1] }])}>{t('Directions to here')}</button>
          <button className="btn soft" onClick={() => { setPanel('report'); setOpen(true); }}><ListChecks size={14} />{t('What is within {n} min on foot?', { n: finance.reportMinutes })}</button></>}
      </div>
      {!place && !error && <><p className="note">{t('Click a colored place to see its land value and what a house there would cost you.')}</p>
        {inArea.map(s => <p key={s.key} className="note"><b>{t(s.title)}</b><br />{s.status === 'running' ? t('Collecting now ...') : s.status === 'failed' ? t('Collecting failed: {message}', { message: serverText(s.message) }) : s.zones ? t('{n} saved', { n: num(s.zones) }) : t('No data yet')}</p>)}
        {state.missingStates.length > 0 && <p className="note"><b>{t('No data source yet:')}</b> <bdi>{state.missingStates.join(', ')}</bdi></p>}</>}
      {place && !zone && <p className="note">{!place.district ? t('This place is outside Germany.') : !place.inside ? t('This place is outside the collection area. The admin can add it under Admin → Areas.')
        : missing ? t('No land value for {state} in the app.', { state: place.district.state }) : place.zones.length ? t('No land value for houses here. This place has values for other uses only:') : t('No data: the source has no land value for this place.')}</p>}
      {place && !zone && missing && place.district?.state === 'Schleswig-Holstein' && <p className="note">{rich('Schleswig-Holstein does not allow apps to copy its land values. {link} and look there.', { link: <a href={SH_MAP} target="_blank" rel="noreferrer">{t('Open the official map')}</a> })} {t('The "Area score" view colors this state without price.')}</p>}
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
      {place?.inside && <><AreaScore parts={{ ...place.score, price: zone?.priceScore ?? null } as Parts} weights={finance.weights} testing={props.testing} onWeights={weights => props.onChange({ ...finance, weights })} onSave={props.onSave} /><NearBy place={place} point={point!} state={state} count={finance.nearCount} onCount={nearCount => props.onKeep({ nearCount })} /></>}
      {point && place?.district && <GetThere point={point} pointName={zone?.name ?? place.district.name} places={finance.places} version={state.version} onPlaces={places => props.onKeep({ places })}
        onOpen={target => { setWay('transit'); openDirections([{ name: '', lng: point[0], lat: point[1] }, target]); }} />}
      {place && point && <Ground place={place} point={point} basement={finance.basement} />}
    </div>}
  </div></div>;
}
