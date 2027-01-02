import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, MapPinned, Route, X } from 'lucide-react';
import { getAround, type Around, type AroundPlace, type AppState, type Place, type PlaceKind } from '../api/client';
import { date, raw, rich, t } from '../lib/i18n';
import { ICONS, KINDS } from '../lib/mapLayers';
import { GOOGLE_MAPS, googleMaps, walkClass } from '../lib/maps';
import { departures, KIND_NAMES, minutes, useAsk } from '../lib/travel';
import LineBadge, { StopLines, type Known } from './LineBadge';
import { far } from './NearBy';
import { Failed } from './RoadNotes';

const GROUPS: [string, PlaceKind[]][] = [
  ['Public transport', ['station', 'bus']], ['Shopping and food', ['supermarket', 'shopping', 'restaurant', 'fastfood']],
  ['Health', ['doctor', 'pharmacy']], ['Services', ['service', 'locker', 'fuel']], ['Children and culture', ['kindergarten', 'school', 'culture']],
];
// The short name of a tile, and the text if there is none within the minutes.
const TEXTS: Record<PlaceKind, [string, string]> = {
  station: ['Train', 'No train/S-Bahn/U-Bahn station within {n} min'], bus: ['Bus, ferry', 'No bus or ferry stop within {n} min'],
  supermarket: ['Supermarket', 'No supermarket within {n} min'], shopping: ['Shopping', 'No shopping center or market within {n} min'],
  restaurant: ['Restaurant', 'No restaurant within {n} min'], fastfood: ['Fast food', 'No fast food within {n} min'],
  doctor: ['Doctor', 'No doctor or hospital within {n} min'], pharmacy: ['Pharmacy', 'No pharmacy within {n} min'],
  service: ['Bank, post', 'No bank or post office within {n} min'], locker: ['Parcel locker', 'No parcel locker within {n} min'],
  fuel: ['Gas station', 'No gas station within {n} min'], kindergarten: ['Kindergarten', 'No kindergarten within {n} min'],
  school: ['School', 'No school within {n} min'], culture: ['Culture', 'No culture place within {n} min'],
};
const SIGNS = Object.fromEntries(KINDS.map(([kind]) => [kind, ICONS[kind].toDataURL()])) as Record<PlaceKind, string>;
const OSM_GAPS = 'Volunteers collect the OpenStreetMap data, so a parcel locker can be missing.';

// Which collector must be ready, so that "none" is a true answer for this kind.
const placesReady = (state: AppState, kind: PlaceKind) => {
  const source = kind === 'station' || kind === 'bus' ? 'transport' : kind === 'locker' ? 'lockers' : 'places';
  return state.sources.some(s => s.kind === source && s.lastOk);
};

export interface Shown { point: [number, number]; around: Around }

// "What is within n minutes on foot?": a window on the map (phone: the bottom sheet) for the clicked point.
export default function NearbyWindow({ point, place, state, saved, onSave, onShown, onOnly, onFocus, onDirections, onClose, onDetails }: {
  point: [number, number]; place: Place | null; state: AppState; saved: number; onSave: (minutes: number) => void; // place = null while it loads
  onShown: (shown: Shown | null) => void; onOnly: (kind: PlaceKind | null) => void; onFocus: (place: [number, number] | null) => void;
  onDirections: (name: string, place: AroundPlace) => void; onClose: () => void; onDetails?: () => void; // only on a phone
}) {
  const [count, setCount] = useState(saved), [kind, setKind] = useState<PlaceKind | null>(null), [hover, setHover] = useState<PlaceKind | null>(null);
  const [all, setAll] = useState(false), last = useRef<PlaceKind | null>(null); // last = the tile that gets the keyboard focus again
  useEffect(() => setCount(saved), [saved]);
  const asked = useAsk(`around ${state.version} ${point} ${count}`, signal => getAround(point[0], point[1], count, signal), () => true, 300);
  // While new minutes are asked, the old answer of this point stays on the screen.
  const old = useRef<Shown | null>(null);
  if (asked.value) old.current = { point, around: asked.value };
  const around = old.current?.point === point ? old.current.around : undefined;
  useEffect(() => { if (asked.value) onShown({ point, around: asked.value }); }, [asked.value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onOnly(hover ?? kind), [hover, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { onShown(null); onOnly(null); onFocus(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) close.current(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const keep = () => { if (count !== saved) onSave(count); }; // only when the slider is let go
  const open = (next: PlaceKind | null) => { if (next) last.current = next; setKind(next); setHover(null); setAll(false); onFocus(null); };
  const known: Known = new Map(around?.lines.map(l => [l.line, l]));
  const found = (k: PlaceKind) => around?.places[k] ?? []; // k = kind
  // Nothing within the minutes: the nearest one farther away. "none" only if the data was collected.
  const farther = (k: PlaceKind) => { const near = place?.near[k]?.[0]; return near ? t('nearest: {distance}', { distance: far(near.distance) }) : !placesReady(state, k) ? t('No data') : place ? t('none') : '…'; };

  const tile = (k: PlaceKind) => {
    const first = found(k)[0];
    return <button key={k} type="button" className={`near-tile ${first ? '' : 'empty-kind'}`} autoFocus={last.current === k} onClick={() => open(k)}
      onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(k); }} onPointerLeave={() => setHover(null)}>
      <span className="near-head"><img src={SIGNS[k]} alt="" /><span>{t(TEXTS[k][0])}</span><b>{first ? raw(found(k).length) : placesReady(state, k) ? raw(0) : '–'}</b></span>
      <span className="near-preview">{first ? <><bdi title={first.name ?? undefined}>{first.name ?? t('without name')}</bdi><span className={walkClass(first.walk)}>{minutes(first.walk)}</span></> : <span>{farther(k)}</span>}</span>
    </button>;
  };

  const detail = (k: PlaceKind) => {
    const places = found(k), near = place?.near[k]?.[0];
    return <>
      <div className="near-chips" role="group" aria-label={t('Places')}>{GROUPS.flatMap(([, kinds]) => kinds).map(other => <button key={other} type="button" aria-pressed={other === k} aria-label={t(KIND_NAMES[other])} title={t(KIND_NAMES[other])}
        className={found(other).length ? '' : 'empty-kind'} onClick={() => open(other)}><img src={SIGNS[other]} alt="" /></button>)}</div>
      <h3 className="near-title">{t(KIND_NAMES[k])}{places.length > 0 && <> <bdi>({raw(places.length)})</bdi></>}</h3>
      {places.length ? <ul className="around">{places.slice(0, all ? places.length : 8).map((p, i) => <li key={i}>
        <button type="button" className="around-place" onClick={() => onFocus([p.lng, p.lat])}><b title={p.name ?? undefined}><bdi>{p.name ?? t('without name')}</bdi></b>
          <small><span className={walkClass(p.walk)}>{minutes(p.walk)}</span> {far(p.distance)}{p.perHour !== null && <> · {departures(p.perHour)}</>}</small>
          {p.lines && <StopLines lines={p.lines} modes={p.modes} known={known} />}</button>
        {k !== 'station' && k !== 'bus' && <a className="btn small" href={googleMaps(p.name, p.lng, p.lat)} target="_blank" rel="noreferrer" aria-label={t(GOOGLE_MAPS)} title={t(GOOGLE_MAPS)}><MapPinned size={14} /></a>}
        <button type="button" className="btn small" aria-label={t('Directions')} title={t('Directions')} onClick={() => onDirections(p.name ?? t(KIND_NAMES[k]), p)}><Route size={14} /></button></li>)}
        {places.length > 8 && !all && <li><button type="button" className="btn small" onClick={() => setAll(true)}>{t('Show all ({n})', { n: places.length })}</button></li>}</ul>
        : <><p className="note">{placesReady(state, k) ? t(TEXTS[k][1], { n: count }) : `${t(KIND_NAMES[k])}: ${t('No data')}`}</p>
          {near && <p className="note"><b><bdi>{near.name ?? t('without name')}</bdi></b><br /><span className={walkClass(near.walk)}>{minutes(near.walk)}</span> {far(near.distance)}</p>}</>}
      {k === 'locker' && <p className="tiny">{t(OSM_GAPS)}</p>}
      {(k === 'station' || k === 'bus') && around!.lines.length > 0 && <details className="guide"><summary><ChevronDown size={15} />{t('All lines near here ({n})', { n: around!.lines.length })}</summary>
        <ul className="around lines">{around!.lines.map(l => <li key={l.line}><LineBadge line={l.line} mode={l.mode} color={l.color} /><small><bdi>{l.stop}</bdi> · {t('≈ {n} min', { n: l.walk })}</small></li>)}</ul></details>}
    </>;
  };

  return <>
    <div className="panel-head near-top">
      {kind && <button type="button" className="btn small" autoFocus aria-label={t('Back')} title={t('Back')} onClick={() => open(null)}><ArrowLeft size={14} className="mirror" /></button>}
      <h2>{t('Within {n} min on foot', { n: count })}</h2>
      <button type="button" className="btn small" aria-label={t('Close')} title={t('Close')} onClick={onClose}><X size={14} /></button></div>
    <label className="minutes"><input type="range" min="1" max="30" value={count} aria-label={t('Minutes on foot')} onChange={e => setCount(+e.target.value)} onPointerUp={keep} onKeyUp={keep} onBlur={keep} /><b>{minutes(count)}</b></label>
    {onDetails && <button type="button" className="btn primary near-details" onClick={onDetails}>{t('Price and details')}</button>}
    {asked.busy && !around && <p className="note" role="status">{t('Asking ...')}</p>}
    {asked.error && <Failed message={asked.error} onRetry={asked.retry} />}
    {around?.inside && <>
      {kind ? detail(kind) : GROUPS.map(([group, kinds]) => <section key={group} className="near-group" aria-label={t(group)}><h3>{t(group)}</h3>
        <div className="near-tiles">{kinds.map(tile)}</div>
        {group === 'Public transport' && around.lines.length > 0 && <span className="chain">{around.lines.slice(0, 8).map(l => <LineBadge key={l.line} line={l.line} mode={l.mode} color={l.color} />)}{around.lines.length > 8 && <bdi dir="ltr">+{around.lines.length - 8}</bdi>}</span>}</section>)}
      <details className="guide near-about"><summary><ChevronDown size={15} />{t('About this data')}</summary>
        <div className="tiny"><p>{t('≈ walking time, an estimate: straight line + 30%, 4.8 km/h.')}</p><p>{t('If there is none within the minutes, the nearest one is shown, up to 5 km in a straight line.')}</p>
          <p>{t('Departures: all lines and directions together, on a working day from 6:00 to 20:00. Only hvv.')}</p><p>{t(OSM_GAPS)}</p><p>{t('Ratings and photos open on Google Maps. Google sees the place only when you click.')}</p>
          {state.sources.filter(s => s.lastOk && (s.kind === 'transport' || s.kind === 'places' || s.kind === 'lockers')).map(s => <p key={s.key}>{rich('{source}, collected {date}', { source: <bdi dir="ltr">{s.attribution}</bdi>, date: date(s.lastOk!) })}</p>)}</div></details>
    </>}
  </>;
}
