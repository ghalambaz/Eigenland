import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Compass, House, ListChecks, ListOrdered, MapPinPlus, Route, Star } from 'lucide-react';
import MapView from '../components/MapView';
import Advisor, { type Marker, type Tool } from '../components/Advisor';
import AreaScore from '../components/AreaScore';
import Directions, { type Ends, type Way } from '../components/Directions';
import GetThere from '../components/GetThere';
import MainTrip from '../components/MainTrip';
import Ground from '../components/Ground';
import NearBy from '../components/NearBy';
import People from '../components/People';
import MapLegend from '../components/MapLegend';
import { PriorityEditor } from '../components/Priorities';
import NearbyWindow, { type Shown } from '../components/NearbyWindow';
import SettingsPanel from '../components/SettingsPanel';
import OwnPrice from '../components/OwnPrice';
import PriceResult from '../components/PriceResult';
import Term from '../components/Term';
import Sliding from '../components/Sliding';
import { useMedia, usePanelDrag } from '../lib/motion';
import { AVERAGES, AVERAGES_SOURCE } from '../lib/averages';
import { getPlace, getPlots, type AppState, type Districts, type Place, type PlaceKind } from '../api/client';
import { calculate, MAX_SAVED, money, savedAt, type Finance, type Values, ownPrice } from '../lib/calc';
import { areaScore, scoreText, type Parts } from '../lib/score';
import type { Point } from '../lib/shape';
import { ICONS, KINDS, type Area, type Part } from '../lib/mapLayers';
import { KIND_NAMES } from '../lib/travel';
import { areaName, date, num, raw, rich, serverText, t } from '../lib/i18n';

const day = (text: string | null) => text ? date(text, { day: 'numeric', month: 'short', year: 'numeric' }) : t('unknown date');

// Land uses where homes stand next to other things.
const mixed = 'mixed area: homes, shops and small workshops together', village = 'village area: homes, farms and small workshops together';
const MIXED: Record<string, string> = { M: mixed, MI: mixed, MD: village, MDW: village };

export const SH_MAP = 'https://danord.gdi-sh.de/viewer/resources/apps/VBORIS/index.html?lang=de';

// The choices for the map are kept in this browser.
const read = <T,>(key: string, other: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return other; } };
const write = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

// Restaurants, doctors and so on are so many that they would cover the general map. They start
// hidden, also for a list that was saved before they existed: once for each group, its key marks it.
const CROWDED: [string, string[]][] = [
  ['eigenland.map.hidden.crowded', ['shopping', 'restaurant', 'fastfood', 'doctor', 'pharmacy', 'service']],
  ['eigenland.map.hidden.locker', ['locker']],
];
function startHidden() {
  const saved = read<string[]>('eigenland.map.hidden', []);
  let list = Array.isArray(saved) ? saved : [];
  for (const [marker, kinds] of CROWDED) {
    if (read<unknown>(marker, false) === true) continue;
    list = [...new Set([...list, ...kinds])];
    write('eigenland.map.hidden', list); write(marker, true);
  }
  return list;
}

const ALL_KINDS: string[] = KINDS.map(([kind]) => kind);

export default function MapPage(props: {
  state: AppState; districts: Districts | null; finance: Finance; values: Values; testing: boolean;
  onChange: (f: Finance) => void; onSave: () => void; onReset: () => void;
  view: { point: [number, number] | null; plotId?: number }; onKeep: (part: Partial<Finance>) => void; onPlot: (point: [number, number], plotId?: number) => void;
}) {
  const { state, districts, finance, values } = props;
  const [point, setPoint] = useState<[number, number] | null>(props.view.point), [place, setPlace] = useState<Place | null>(null);
  const [panel, setPanel] = useState<'area' | 'settings' | 'advisor' | 'directions'>('area'), [open, setOpen] = useState(false), [error, setError] = useState('');
  const [color, setColor] = useState<'price' | 'area'>('price');
  const [editor, setEditor] = useState<'map' | 'panel' | null>(null); // editor = where the priorities are open
  const drag = usePanelDrag(setOpen);
  const [plots, setPlots] = useState<[number, number][]>([]);
  useEffect(() => { getPlots().then(all => setPlots(all.flatMap(p => p.lng !== null && p.lat !== null ? [[p.lng, p.lat] as [number, number]] : []))).catch(e => setError((e as Error).message)); }, []);
  // The advisor stays in memory while you look at the details of a place.
  const [advisor, setAdvisor] = useState(false), [tool, setTool] = useState<Tool>('none');
  const [line, setLine] = useState<Point[]>([]), [points, setPoints] = useState<Point[]>([]);
  const [markers, setMarkers] = useState<Marker[]>([]), [picked, setPicked] = useState<{ text: string } | null>(null), [fit, setFit] = useState<Point[] | null>(null);
  const openAdvisor = () => { setAdvisor(true); setNearby(false); setPanel('advisor'); setOpen(true); setPoint(null); setPlace(null); setColor('area'); };
  const closeAdvisor = () => { setAdvisor(false); setTool('none'); setLine([]); setPoints([]); setMarkers([]); setPanel('area'); };
  // A click on the map also opens the window "nearby"; the details of an advisor place do not.
  const [nearby, setNearby] = useState(false), phone = useMedia('(max-width:720px)');
  const showPlace = (lng: number, lat: number, window = true) => { setPoint([lng, lat]); setNearby(window); setPanel('area'); setOpen(true); if (phone) setEditor(null); };
  // On a phone the open sheet would cover the card on the map.
  useEffect(() => { if (phone && open) setEditor(e => e === 'map' ? null : e); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lines, setLines] = useState(() => read<unknown>('eigenland.map.lines', false) === true);
  const [hidden, setHidden] = useState<string[]>(startHidden);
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
  // The window "within n minutes": what the map shows, the one kind chosen there and the chosen place.
  const [reported, setReported] = useState<Shown | null>(null), [only, setOnly] = useState<PlaceKind | null>(null), [focus, setFocus] = useState<[number, number] | null>(null);
  const latest = useRef(0);
  // turn changes when the answer for a new point arrives: the panel content enters again, without a remount.
  const [turn, setTurn] = useState(0), answered = useRef<[number, number] | null>(null);
  useEffect(() => {
    if (!point) return;
    const mine = ++latest.current; // ignore the answer of an older click
    getPlace(...point, 1).then(p => {
      if (mine !== latest.current) return;
      setPlace(p); setError('');
      if (answered.current !== point) { answered.current = point; setTurn(n => 1 - n); }
    })
      .catch(e => { if (mine === latest.current) { setPlace(null); setError((e as Error).message); } });
  }, [point, state.version]);
  // Open only inside the collection area. It stays while the next point loads, so the chosen kind stays too.
  const showNearby = nearby && panel === 'area' && point !== null && !!place?.inside;
  const area = useMemo((): Area | null => !showNearby || !reported || reported.point !== point ? null : {
    center: reported.point, metres: reported.around.metres,
    places: Object.entries(reported.around.places).filter(([kind]) => !only || kind === only).flatMap(([kind, list]) => list.map(p => ({ kind: kind as PlaceKind, name: p.name ?? '', lines: p.lines ?? '', walk: p.walk, at: [p.lng, p.lat] as [number, number] }))),
  }, [showNearby, reported, only, point]);
  useEffect(() => setFocus(null), [point, panel]);

  const zone = place?.zones.find(z => z.kind === 'house');
  const calc = zone && calculate(finance, values, zone.value, zone.state);
  const source = state.sources.find(s => s.key === zone?.source);
  const inArea = state.sources.filter(s => s.inArea);
  const missing = place?.district && state.missingStates.includes(place.district.state);
  const inSH = !!missing && place!.district!.state === 'Schleswig-Holstein';
  const average = place && !zone && inSH ? AVERAGES[place.district!.id] : undefined;
  const hasOwn = !!(place && !zone && point && ownPrice(finance.landPrices, ...point));
  // With an own price the result comes first, and these notes after it.
  const notes = <>
    {average && <p className="note">{t('In {district}, buyers paid {value}/m² on average for building land in 2025 ({n} sales). This is the whole district: near Hamburg it normally costs more.', { district: place!.district!.name, value: money(average[0]), n: average[1] })} <a href={AVERAGES_SOURCE} target="_blank" rel="noreferrer">{t('Source: Statistikamt Nord')}</a></p>}
    {place && !zone && !(inSH && place.inside) && <p className="note">{!place.district ? t('This place is outside Germany.') : !place.inside ? t('This place is outside the collection area. The admin can add it under Admin → Areas.')
      : missing ? t('No land value for {state} in the app.', { state: place.district.state }) : place.zones.length ? t('No land value for houses here. This place has values for other uses only:') : t('No data: the source has no land value for this place.')}</p>}
    {place && !zone && inSH && <p className="note">{rich('Schleswig-Holstein does not allow apps to copy its land values. {link} and look there.', { link: <a href={SH_MAP} target="_blank" rel="noreferrer">{t('Open the official map')}</a> })} {t('The "Area score" view colors this state without price.')}</p>}
    {place && !zone && place.zones.map(z => <p className="note" key={z.id}><bdi>{z.use ?? t(z.kind)}</bdi>: <b>{t('{value}/m²', { value: money(z.value) })}</b></p>)}
  </>;

  // The buttons on the map for the clicked point: only with its answer, and not while a click means something else.
  const spot = point && answered.current === point && place?.district && !directing && !(panel === 'advisor' && tool !== 'none') ? { point, district: place.district.name } : null;
  const star = spot && savedAt(finance.savedPoints, ...spot.point);
  const toggleStar = () => spot && props.onKeep({ savedPoints: star ? finance.savedPoints.filter(p => p !== star)
    : [...finance.savedPoints, { name: zone?.name ?? zone?.municipality ?? spot.district, lng: spot.point[0], lat: spot.point[1] }] });

  // The priorities open on the map or in the side panel. The same button closes them again.
  const edit = (where: 'map' | 'panel') => {
    if (editor === where) { setEditor(null); return; }
    setEditor(where);
    if (where === 'map') { setColor('area'); setKinds(false); if (phone) setOpen(false); }
  };
  const priorityEditor = <PriorityEditor priorities={finance.priorities} testing={props.testing} onChange={priorities => props.onChange({ ...finance, priorities })} onSave={props.onSave} onClose={() => setEditor(null)} />;
  const parts = place?.inside ? { ...place.score, price: zone?.priceScore ?? null } as Parts : null, total = parts && areaScore(parts, finance.priorities);

  const nearbyWindow = showNearby && <NearbyWindow point={point} place={answered.current === point ? place : null} state={state} saved={finance.walkMinutes}
    onSave={walkMinutes => props.onKeep({ walkMinutes })} onShown={setReported} onOnly={setOnly} onFocus={setFocus} onClose={() => setNearby(false)}
    onDetails={phone ? () => { setNearby(false); setOpen(true); } : undefined}
    onDirections={(name, p) => { setWay('transit'); openDirections([{ name: '', lng: point[0], lat: point[1] }, { name, lng: p.lng, lat: p.lat }]); }} />;

  return <div className="content full"><div className="map-layout" ref={drag}>
    <div className={`map-card ${showNearby ? 'has-nearby' : ''} ${editor === 'map' ? 'has-editor' : ''}`}>
      <MapView state={state} districts={districts} finance={finance} values={values} color={color} plots={plots} point={point} center={props.view.point} selected={zone?.id ?? null} onPick={(lng, lat) => { setKinds(false); if (directing) clickDirections(lng, lat); else if (tool !== 'points') showPlace(lng, lat); else if (panel === 'advisor' && points.length < 5) setPoints([...points, [lng, lat]]); else if (panel !== 'advisor') showPlace(lng, lat); }}
        tool={panel === 'advisor' ? tool : 'none'} line={line} onLine={setLine} markers={markers} onMarker={text => { setPicked({ text }); setPanel('advisor'); setOpen(true); }} fit={fit} lines={lines} hidden={showNearby && only ? ALL_KINDS : hidden} route={shownRoute} ends={marks} area={area} focus={area ? focus : null} />
      <div className={`map-tools ${editor === 'map' ? 'editing' : ''}`}>
        <div className="map-row"><Sliding className="map-toolbar">{(['price', 'area'] as const).map(c => <button key={c} className={color === c ? 'active' : ''} aria-pressed={color === c} onClick={() => { setColor(c); if (c === 'price') setEditor(e => e === 'map' ? null : e); }}>{c === 'price' ? t('Price score') : t('Area score')}</button>)}</Sliding>
          <div className="map-toolbar"><button className={`priority-button ${editor === 'map' ? 'active' : ''}`} aria-expanded={editor === 'map'} onClick={() => edit('map')}><ListOrdered size={15} />{t('My priorities')}</button></div></div>
        {editor === 'map' ? priorityEditor : <>
        <div className="map-toolbar"><button className={lines ? 'active' : ''} aria-pressed={lines} onClick={toggleLines}>{t('Lines')}</button>
          <button className={kinds ? 'active' : ''} aria-expanded={kinds} onClick={() => setKinds(!kinds)}>{t('Places')}</button></div>
        {kinds && <div className="map-kinds">{KINDS.map(([kind]) => <label key={kind}><input type="checkbox" checked={!hidden.includes(kind)} onChange={() => toggleKind(kind)} /><img src={ICONS[kind].toDataURL()} alt="" />{t(KIND_NAMES[kind])}</label>)}
          <p className="tiny">{t('Stations show first. Zoom in to see the other places.')}</p></div>}
        {spot && !kinds && <div className="map-spot">
          <button className="map-advisor" onClick={() => props.onPlot(spot.point, props.view.plotId)}><MapPinPlus size={17} /><span>{props.view.plotId ? t('Use this place for my plot') : t('Add a plot here')}</span></button>
          <button className="map-advisor second" aria-pressed={!!star} disabled={!star && finance.savedPoints.length >= MAX_SAVED} title={star ? t('Remove from saved places') : undefined} onClick={toggleStar}><Star size={17} fill={star ? 'currentColor' : 'none'} /><span>{star ? t('Saved') : t('Save this place')}</span></button>
          {!star && finance.savedPoints.length >= MAX_SAVED && <span className="tag warn">{t('You have {n} saved places. Remove one first.', { n: MAX_SAVED })}</span>}
        </div>}
        </>}
      </div>
      <div className="map-actions">
        {!advisor && <button className="map-advisor" onClick={openAdvisor}><Compass size={19} /><span>{t('Advisor')}</span></button>}
        {!directing && <button className="map-advisor second" onClick={() => openDirections()}><Route size={19} /><span>{t('Directions')}</span></button>}
      </div>
      <MapLegend color={color} typePrice={state.missingStates.includes('Schleswig-Holstein')} editing={editor === 'map'} onEdit={() => edit('map')} />
      {!phone && nearbyWindow && <section className="nearby" aria-label={t('What is nearby?')}>{nearbyWindow}</section>}
    </div>
    {advisor && <div className={`panel map-panel ${open ? 'open' : ''}`} style={panel === 'advisor' ? undefined : { display: 'none' }}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      <Advisor hidden={panel !== 'advisor'} state={state} finance={finance} values={values} line={line} points={points} tool={tool} onTool={next => { setTool(next); if (next !== 'none' && innerWidth <= 720) setOpen(false); }} onLine={setLine} onPoints={setPoints}
        onMarkers={setMarkers} onFit={setFit} picked={picked} onDetails={([lng, lat]) => showPlace(lng, lat, false)} onEditPriorities={() => edit('map')} onClose={closeAdvisor} /></div>}
    {directing && <div className={`panel map-panel ${open ? 'open' : ''}`}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      <Directions ends={ends} aim={aim} changing={changing} onChanging={setChanging} places={finance.places} version={state.version} way={way} onWay={setWay} onEnds={setEnds} onRoute={setRoute}
        onAim={setAim} onClickMap={field => { setAim(field); if (innerWidth <= 720) setOpen(false); }} onClose={() => { setPanel('area'); setRoute([]); }} /></div>}
    {phone && nearbyWindow && <div className={`panel map-panel nearby-sheet ${open ? 'open' : ''}`}>
      <button className="panel-pull" onClick={() => setOpen(!open)} aria-label={open ? t('Make the panel small') : t('Open the panel')} />
      {nearbyWindow}</div>}
    {panel === 'advisor' || directing || phone && showNearby ? null : panel === 'settings' ? <SettingsPanel {...props} onClose={() => setPanel('area')} /> : <div className={`panel map-panel ${open ? 'open' : ''}`} data-turn={turn}>
      <div className="panel-head" onClick={() => setOpen(!open)}><div><div className="eyebrow"><bdi>{zone ? zone.municipality && zone.name ? `${zone.municipality} · ${zone.state}` : zone.state : place?.district ? `${place.district.name} · ${place.district.state}` : areaName(state.area.label)}</bdi></div>
        <h2><bdi>{zone ? zone.name ?? zone.municipality ?? t('Selected zone') : place ? t('This place') : t('Click the map')}</bdi></h2></div></div>
      <div className="point-actions">
        {parts && <div className="point-score"><b className="score" style={{ color: total == null ? undefined : scoreText(total, 20, 80) }}>{total == null ? '–' : raw(total)}</b><span>{t('Area score')}</span></div>}
        <button className="btn soft" aria-expanded={editor === 'panel'} onClick={() => edit('panel')}><ListOrdered size={15} />{t('Change priorities')}</button>
        <button className="btn" onClick={() => { setEditor(null); setPanel('settings'); }}><House size={15} />{t('House and money')}</button>
      </div>
      {editor === 'panel' && priorityEditor}
      {props.testing && <p className="tag warn">{t('Testing - not saved')}</p>}
      {error && <p className="tag warn">{error}</p>}
      {props.view.plotId && <p className="note"><b>{t('Click the place of your plot')}</b>{t(', then click the button.')}</p>}
      <div className="row place-buttons">
        {advisor && <button className="btn soft" onClick={() => setPanel('advisor')}><ArrowLeft size={14} className="mirror" />{t('Back to the advisor')}</button>}
        {point && place?.district && <>
          <button className="btn" onClick={() => openDirections([{ name: '', lng: point[0], lat: point[1] }, ends[1]])}>{t('Directions from here')}</button>
          <button className="btn" onClick={() => openDirections([ends[0], { name: '', lng: point[0], lat: point[1] }])}>{t('Directions to here')}</button>
          {place.inside && !showNearby && <button className="btn soft" onClick={() => { setNearby(true); setOpen(true); }}><ListChecks size={14} />{t('What is nearby?')}</button>}</>}
      </div>
      {point && place?.district && <MainTrip point={point} chosen={finance.mainPlace} places={finance.places} version={state.version} onChoose={mainPlace => props.onKeep({ mainPlace })}
        onOpen={target => { setWay('transit'); openDirections([{ name: '', lng: point[0], lat: point[1] }, target]); }} />}
      {!place && !error && <><p className="note">{t('Click a colored place to see its land value and what a house there would cost you.')}</p>
        {inArea.map(s => <p key={s.key} className="note"><b>{t(s.title)}</b><br />{s.status === 'running' ? t('Collecting now ...') : s.status === 'failed' ? t('Collecting failed: {message}', { message: serverText(s.message) }) : s.zones ? t('{n} saved', { n: num(s.zones) }) : t('No data yet')}</p>)}
        {state.missingStates.length > 0 && <p className="note"><b>{t('No data source yet:')}</b> <bdi>{state.missingStates.join(', ')}</bdi></p>}</>}
      {!hasOwn && notes}
      {place?.district && !zone && point && <OwnPrice key={point.join()} point={point} state={place.district.state} finance={finance} values={values} onSave={landPrices => props.onKeep({ landPrices })} />}
      {hasOwn && notes}
      {zone && calc && <>
        <PriceResult finance={finance} values={values} calc={calc} state={zone.state} price={zone.value} priceLabel={<>{t('Official land value')} <Term id="bodenrichtwert" /></>}
          landText={finance.loanFamilies > 1 ? t('Land, {n} × {size} m² (value +{percent}%)', { n: finance.loanFamilies, size: finance.plotSize, percent: Math.round((values.landMarketFactor - 1) * 100) }) : t('Land, {size} m² (value +{percent}%)', { size: finance.plotSize, percent: Math.round((values.landMarketFactor - 1) * 100) })} />
        <p className="tiny">{zone.use && <>{t('Use: {use}', { use: zone.use })}{MIXED[zone.use] && <> ({t(MIXED[zone.use])}). {t('Houses are normally allowed here. It can be louder than a pure living area.')}</>}<br /></>}{zone.plotSize && <>{t('Value is for a typical plot of {n} m²', { n: zone.plotSize })}<br /></>}{t('Value from {date} · collected {collected}', { date: day(zone.refDate), collected: day(source?.lastOk ?? null) })}<br />{rich('Source: {source}', { source: <bdi dir="ltr">{source?.attribution}</bdi> })}</p>
      </>}
      {place?.inside && <><AreaScore parts={parts!} priorities={finance.priorities} /><NearBy place={place} state={state} /><People place={place} state={state} /></>}
      {point && place?.district && <GetThere point={point} pointName={zone?.name ?? place.district.name} places={finance.places} version={state.version} onPlaces={places => props.onKeep({ places })}
        onOpen={target => { setWay('transit'); openDirections([{ name: '', lng: point[0], lat: point[1] }, target]); }} />}
      {place && point && <Ground place={place} point={point} basement={finance.basement} />}
    </div>}
  </div></div>;
}
