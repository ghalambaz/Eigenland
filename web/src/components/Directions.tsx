import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, X } from 'lucide-react';
import { getRoad, getTravel, type Road, type RoadMode, type Trip } from '../api/client';
import type { SavedPlace } from '../lib/calc';
import type { Part } from '../lib/mapLayers';
import { raw, t } from '../lib/i18n';
import { changes, clock, minutes, perHour, placeName, useAsk } from '../lib/travel';
import { far } from './NearBy';
import { Failed, RoadNote, TimetableNote } from './RoadNotes';
import SearchBox from './SearchBox';

export type Ends = [SavedPlace | null, SavedPlace | null]; // from, to
export type Way = 'transit' | RoadMode;
const WAYS: [Way, string][] = [['transit', 'Public transport'], ['car', 'Car'], ['bike', 'Bicycle'], ['foot', 'Walking']];

export default function Directions({ ends, aim, places, version, way, onWay, onEnds, onAim, onClickMap, onRoute, onClose }: {
  ends: Ends; aim: number; places: SavedPlace[]; version: string; way: Way; // aim = the field that a map click fills (0 or 1)
  onWay: (way: Way) => void; onEnds: (ends: Ends) => void; onAim: (aim: number) => void; onClickMap: (field: number) => void; onRoute: (route: Part[]) => void; onClose: () => void;
}) {
  const [from, to] = ends;
  const question = from && to ? JSON.stringify([from.lng, from.lat, to.lng, to.lat]) : null;
  const travel = useAsk(question && `travel ${version} one ${question}`, signal => getTravel(from!, [to!], signal), () => true, 200);
  // Wait a moment before we ask the outside service, so fast clicks do not send many requests.
  const good = (roads: Road[]) => roads[0]?.status !== 'failed';
  const car = useAsk(question && `car one ${question}`, signal => getRoad('car', from!, [to!], signal), good, 600);
  const bike = useAsk(question && `bike one ${question}`, signal => getRoad('bike', from!, [to!], signal), good, 600);
  const foot = useAsk(question && `foot one ${question}`, signal => getRoad('foot', from!, [to!], signal), good, 600);
  const roads = { car, bike, foot }, answer = travel.value?.answers[0];
  const trip = answer?.trip, road = way === 'transit' ? undefined : roads[way].value?.[0];

  const route = useMemo((): Part[] => way === 'transit'
    ? trip?.legs.filter(leg => leg.minutes > 0 && leg.path?.length > 1).map(({ path, line, mode }) => ({ path, line, mode })) ?? []
    : road?.status === 'ok' && road.path.length > 1 ? [{ path: road.path, line: '', mode: 'road' }] : [], [way, trip, road]);
  useEffect(() => onRoute(route), [route]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i: number, place: SavedPlace | null) => {
    const next: Ends = i === 0 ? [place, ends[1]] : [ends[0], place];
    onEnds(next);
    if (place && !next[1 - i]) onAim(1 - i);
  };
  const field = (i: number) => {
    const end = ends[i], label = i === 0 ? t('From (A)') : t('To (B)');
    return <fieldset className="family">
      <legend>{label}</legend>
      {end ? <p className="chosen"><bdi>{placeName(end)}</bdi>{!end.name && <small dir="ltr">{raw(end.lat.toFixed(4))}, {raw(end.lng.toFixed(4))}</small>}</p> : <p className="tiny" style={{ margin: '4px 0' }}>{t('Not chosen yet.')}</p>}
      <SearchBox label={label} onChoose={r => set(i, { name: r.name, lng: r.lng, lat: r.lat })} />
      <div className="row" style={{ marginTop: 6 }}>
        <button className={`btn small ${aim === i ? 'soft' : ''}`} aria-pressed={aim === i} onClick={() => onClickMap(i)}>{t('Click the map')}</button>
        {places.length > 0 && <select className="btn small" aria-label={t('My places')} value="" onChange={e => set(i, places[+e.target.value])}>
          <option value="" disabled>{t('My places')}</option>{places.map((p, n) => <option key={n} value={n}>{placeName(p)}</option>)}</select>}
        {end && <button className="btn small" onClick={() => { onEnds(i === 0 ? [null, ends[1]] : [ends[0], null]); onAim(i); }}>{t('Clear')}</button>}
      </div></fieldset>;
  };

  // The time on a card of one way.
  const short = (w: Way) => {
    if (!question) return <span>–</span>;
    if (w === 'transit') return travel.busy ? <span>{t('Asking ...')}</span> : trip ? <><b>{minutes(trip.minutes)}</b><small>{t('{distance} in a straight line', { distance: far(answer!.metres) })}</small></>
      : <span>{answer && travel.value?.day ? t('No way found') : t('No data')}</span>;
    const { value, busy } = roads[w], found = value?.[0];
    return busy ? <span>{t('Asking ...')}</span> : found?.status === 'ok' ? <><b>{minutes(found.minutes)}</b><small>{far(found.metres)}</small></>
      : <span>{found?.status === 'none' ? t('No way found') : t('No data')}</span>;
  };

  const steps = (trip: Trip) => <>
    <p className="way-sum"><b>{minutes(trip.minutes)}</b>{t(', ')}{changes(trip.changes)}{t(', ')}{perHour(trip.choices)}<br />
      {t('Start {depart}, arrive {arrive}. Walking: ≈ {n} min.', { depart: clock(trip.depart), arrive: clock(trip.arrive), n: trip.legs.reduce((sum, leg) => sum + (leg.line ? 0 : leg.minutes), 0) })}</p>
    <ol className="steps">{trip.legs.filter(leg => leg.minutes > 0).map((leg, i) => <li key={i}>
      {leg.line ? <div dir="ltr">{clock(leg.depart)} <span className="line-name">{leg.line}</span> {leg.from} → {leg.to} {clock(leg.arrive)}</div>
        : <div>{leg.to ? t('Walk ≈ {n} min to {to}', { n: leg.minutes, to: leg.to }) : t('Walk ≈ {n} min to the target (B)', { n: leg.minutes })}</div>}
    </li>)}</ol>
    <p className="tiny">{t('On the map the line goes straight from stop to stop.')}</p></>;

  const chosen = way === 'transit' ? travel : roads[way];
  return <>
    <div className="panel-head"><div><div className="eyebrow">{t('Directions')}</div><h2>{t('From A to B')}</h2></div><button className="btn" onClick={onClose} aria-label={t('Close the directions')}><X size={14} /></button></div>
    {field(0)}
    <button className="btn small" onClick={() => onEnds([to, from])} disabled={!from && !to}><ArrowUpDown size={14} />{t('Swap A and B')}</button>
    {field(1)}
    <div className="way-cards" role="group" aria-label={t('How do you want to go?')}>{WAYS.map(([w, name]) => <button key={w} className={`way-card ${way === w ? 'active' : ''}`} aria-pressed={way === w} onClick={() => onWay(w)}><span>{t(name)}</span>{short(w)}</button>)}</div>
    {!question && <p className="note">{t('Choose A and B to see the ways.')}</p>}
    <div aria-live="polite">
      {question && chosen.busy && <p className="note">{t('Asking ...')}</p>}
      {chosen.error && <Failed message={chosen.error} onRetry={chosen.retry} />}
      {way === 'transit' ? answer && (!travel.value!.day ? null : trip ? steps(trip) : <p className="note">{t('No public transport way found, or walking is faster (≈ {n} min).', { n: answer.walk })}</p>)
        : road?.status === 'failed' ? <Failed message={t('The route service does not answer now')} onRetry={roads[way].retry} />
          : road?.status === 'none' && <p className="note">{t('No way found between A and B.')}</p>}
    </div>
    {way === 'transit' ? travel.value && <TimetableNote day={travel.value.day} /> : null}
    <RoadNote />
  </>;
}
