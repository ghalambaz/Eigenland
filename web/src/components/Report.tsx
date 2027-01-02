import { useEffect, useState } from 'react';
import { ArrowLeft, Route } from 'lucide-react';
import { getAround, type Around, type AroundPlace, type AppState, type PlaceKind } from '../api/client';
import { raw, t } from '../lib/i18n';
import { departures, KIND_NAMES, minutes, useAsk } from '../lib/travel';
import LineBadge, { StopLines, type Known } from './LineBadge';
import { far } from './NearBy';
import { Failed } from './RoadNotes';

// kind: [summary for 1, summary for more, text if there is none]
const SUMMARY: Record<PlaceKind, [string, string, string]> = {
  station: ['1 train/S-Bahn/U-Bahn station', '{n} train/S-Bahn/U-Bahn stations', 'No train/S-Bahn/U-Bahn station within {n} min'],
  bus: ['1 bus or ferry stop', '{n} bus or ferry stops', 'No bus or ferry stop within {n} min'],
  supermarket: ['1 supermarket', '{n} supermarkets', 'No supermarket within {n} min'],
  shopping: ['1 shopping center or market', '{n} shopping centers and markets', 'No shopping center or market within {n} min'],
  restaurant: ['1 restaurant', '{n} restaurants', 'No restaurant within {n} min'],
  fastfood: ['1 fast food place', '{n} fast food places', 'No fast food within {n} min'],
  doctor: ['1 doctor or hospital', '{n} doctors and hospitals', 'No doctor or hospital within {n} min'],
  pharmacy: ['1 pharmacy', '{n} pharmacies', 'No pharmacy within {n} min'],
  service: ['1 bank or post office', '{n} banks and post offices', 'No bank or post office within {n} min'],
  locker: ['1 parcel locker', '{n} parcel lockers', 'No parcel locker within {n} min'],
  fuel: ['1 gas station', '{n} gas stations', 'No gas station within {n} min'],
  kindergarten: ['1 kindergarten', '{n} kindergartens', 'No kindergarten within {n} min'],
  school: ['1 school', '{n} schools', 'No school within {n} min'],
  culture: ['1 culture place', '{n} culture places', 'No culture place within {n} min'],
};
const SECTIONS: PlaceKind[] = ['supermarket', 'shopping', 'restaurant', 'fastfood', 'doctor', 'pharmacy', 'service', 'locker', 'fuel', 'kindergarten', 'school', 'culture'];
export const OSM_GAPS = 'Volunteers collect the OpenStreetMap data, so a parcel locker can be missing.';
// Which collector must be ready, so that "none" is a true answer for this kind.
export const placesReady = (state: AppState, kind: PlaceKind) => {
  const source = kind === 'station' || kind === 'bus' ? 'transport' : kind === 'locker' ? 'lockers' : 'places';
  return state.sources.some(s => s.kind === source && s.lastOk);
};
export const knownLines = (around: Around | undefined): Known => new Map(around?.lines.map(l => [l.line, l]));
// The around answer of one point, kept like all other answers.
export const useAround = (point: [number, number], count: number, version: string) =>
  useAsk(`around ${version} ${point} ${count}`, signal => getAround(point[0], point[1], count, signal), () => true, 300);

export interface Shown { point: [number, number]; around: Around }

// "What is within n minutes on foot?" for the clicked point.
export default function Report({ point, saved, state, onSave, onShown, onFocus, onDirections, onBack }: {
  point: [number, number]; saved: number; state: AppState; onSave: (minutes: number) => void;
  onShown: (shown: Shown | null) => void; onFocus: (place: [number, number]) => void; onDirections: (name: string, place: AroundPlace) => void; onBack: () => void;
}) {
  const [count, setCount] = useState(saved), [all, setAll] = useState<string[]>([]);
  useEffect(() => setCount(saved), [saved]);
  const asked = useAround(point, count, state.version);
  const around = asked.value;
  useEffect(() => { onShown(around ? { point, around } : null); }, [around]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => { if (count !== saved) onSave(count); }; // only when the slider is let go
  const ready = (kind: PlaceKind) => placesReady(state, kind);
  const known = knownLines(around), found = (kind: PlaceKind) => around?.places[kind] ?? [];
  const summary = (Object.keys(SUMMARY) as PlaceKind[]).flatMap(kind => {
    const n = found(kind).length;
    return n === 0 ? [] : [n === 1 ? t(SUMMARY[kind][0]) : t(SUMMARY[kind][1], { n })];
  });
  const none = (kind: PlaceKind) => <p className="note">{ready(kind) ? t(SUMMARY[kind][2], { n: count }) : `${t(KIND_NAMES[kind])}: ${t('No data')}`}</p>;

  const list = (kind: PlaceKind) => {
    const places = found(kind), open = all.includes(kind);
    return <ul className="around">{places.slice(0, open ? places.length : 8).map((p, i) => <li key={i}>
      <button className="around-place" onClick={() => onFocus([p.lng, p.lat])}><b><bdi>{p.name ?? t('without name')}</bdi></b>
        <small>{t('≈ {n} min', { n: p.walk })} · {far(p.distance)}{p.perHour !== null && <> · {departures(p.perHour)}</>}</small>
        {p.lines && <StopLines lines={p.lines} modes={p.modes} known={known} />}</button>
      <button className="btn small" aria-label={t('Directions')} title={t('Directions')} onClick={() => onDirections(p.name ?? t(KIND_NAMES[kind]), p)}><Route size={14} /></button></li>)}
      {places.length > 8 && !open && <li><button className="btn small" onClick={() => setAll([...all, kind])}>{t('Show all ({n})', { n: places.length })}</button></li>}</ul>;
  };

  return <>
    <button className="btn small" onClick={onBack}><ArrowLeft size={14} className="mirror" />{t('Back')}</button>
    <h2 style={{ marginTop: 10 }}>{t('What is within {n} min on foot?', { n: count })}</h2>
    <label className="minutes"><input type="range" min="1" max="30" value={count} aria-label={t('Minutes on foot')} onChange={e => setCount(+e.target.value)} onPointerUp={keep} onKeyUp={keep} onBlur={keep} /><b>{minutes(count)}</b></label>
    <p className="tiny">{t('≈ estimate: straight line + 30%, 4.8 km/h')}</p>
    {asked.busy && <p className="note">{t('Asking ...')}</p>}
    {asked.error && <Failed message={asked.error} onRetry={asked.retry} />}
    {around && !around.inside && <p className="tag warn">{t('There is no data here: this point is outside the collection area.')}</p>}
    {around?.inside && <div aria-live="polite">
      <p className="advice-why">{summary.length ? summary.join(t(', ')) : t('Nothing found within {n} min on foot.', { n: count })}</p>
      <h3 className="advice-title">{t('Public transport')}</h3>
      {around.lines.length > 0 ? <ul className="around lines">{around.lines.map(l => <li key={l.line}><LineBadge line={l.line} mode={l.mode} color={l.color} />
        <small><bdi>{l.stop}</bdi> · {t('≈ {n} min', { n: l.walk })}</small></li>)}</ul>
        : <p className="note">{ready('station') ? t('No public transport within {n} min', { n: count }) : `${t('Public transport')}: ${t('No data')}`}</p>}
      {(['station', 'bus'] as const).map(kind => found(kind).length > 0 && <div key={kind}><b className="around-kind">{t(KIND_NAMES[kind])} <bdi>({raw(found(kind).length)})</bdi></b>{list(kind)}</div>)}
      {SECTIONS.map(kind => <div key={kind}><h3 className="advice-title">{t(KIND_NAMES[kind])}{found(kind).length > 0 && <> <bdi>({raw(found(kind).length)})</bdi></>}</h3>{found(kind).length ? list(kind) : none(kind)}{kind === 'locker' && <p className="tiny">{t(OSM_GAPS)}</p>}</div>)}
    </div>}
  </>;
}
