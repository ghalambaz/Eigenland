import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { getRoad, getTravel, type Road, type RoadMode } from '../api/client';
import type { SavedPlace } from '../lib/calc';
import { t } from '../lib/i18n';
import { changes, longWalk, minutes, noWay, perHour, placeName, useAsk } from '../lib/travel';
import { Chain } from './LineBadge';
import { far } from './NearBy';
import { Failed, RoadNote, TimetableNote } from './RoadNotes';
import SearchBox from './SearchBox';

const answered = (roads: Road[]) => roads.every(r => r.status !== 'failed');

// "How do I get there?": from the clicked point to the own places of the user.
export default function GetThere({ point, pointName, places, version, onPlaces, onOpen }: {
  point: [number, number]; pointName: string; places: SavedPlace[]; version: string;
  onPlaces: (places: SavedPlace[]) => void; onOpen: (place: SavedPlace) => void;
}) {
  const from = { lng: point[0], lat: point[1] };
  const question = JSON.stringify([point, places.map(p => [p.lng, p.lat])]);
  const [editing, setEditing] = useState(false), [asked, setAsked] = useState('');
  const travel = useAsk(places.length ? `travel ${version} ${question}` : null, signal => getTravel(from, places, signal), () => true, 200);
  // Car and bicycle come from an outside service: only when the user wants them.
  const wanted = places.length > 0 && asked === question;
  const car = useAsk(wanted ? `car ${question}` : null, signal => getRoad('car', from, places, signal), answered, 0);
  const bike = useAsk(wanted ? `bike ${question}` : null, signal => getRoad('bike', from, places, signal), answered, 0);
  const failed = [car, bike].some(a => a.error || a.value && !answered(a.value));

  const byRoad = (mode: RoadMode, i: number) => {
    const ask = mode === 'car' ? car : bike, road = ask.value?.[i];
    const text = ask.busy ? t('Asking ...') : !road || road.status === 'failed' ? t('No data') : road.status === 'none' ? t('No way found') : <>{minutes(road.minutes)} · {far(road.metres)}</>;
    return <div><span>{mode === 'car' ? t('Car') : t('Bicycle')}</span> {text}</div>;
  };
  const byTransport = (i: number) => {
    const answer = travel.value?.answers[i], trip = answer?.trip;
    if (travel.busy) return <div><span>{t('Public transport')}</span> {t('Asking ...')}</div>;
    if (!answer || !travel.value?.day) return <div><span>{t('Public transport')}</span> {t('No data')}</div>;
    if (!trip) return <div><span>{t('Public transport')}</span> {noWay(answer.walk, 'No way found, or walking is faster (≈ {n} min).')}</div>;
    return <div><span>{t('Public transport')}</span> <b>{minutes(trip.minutes)}</b>{longWalk(trip.legs) && <small>{longWalk(trip.legs)}</small>}<Chain legs={trip.legs} /><small>{changes(trip.changes)}{t(', ')}{perHour(trip.choices)}</small></div>;
  };
  const rename = (i: number, name: string) => {
    if (name && name !== placeName(places[i])) onPlaces(places.map((p, n) => n === i ? { ...p, name } : p));
  };
  const add = (name: string, lng: number, lat: number) => onPlaces([...places, { name: name.slice(0, 60), lng, lat }]);

  return <div className="demo-box get-there">
    <div className="row" style={{ justifyContent: 'space-between' }}><b>{t('How do I get there?')}</b>
      <button className="btn small" aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? t('Done') : t('Edit list')}</button></div>
    {places.length === 0 && <p className="note">{t('Your list is empty. Add a place with "Edit list".')}</p>}
    {!editing ? places.map((p, i) => <button key={`${i} ${p.lng} ${p.lat}`} className="way-row" onClick={() => onOpen(p)}>
      <strong><bdi>{placeName(p)}</bdi></strong>{travel.value && <small>{t('{distance} in a straight line', { distance: far(travel.value.answers[i]?.metres ?? 0) })}</small>}
      {byTransport(i)}{wanted && <>{byRoad('car', i)}{byRoad('bike', i)}</>}</button>)
      : <>
        {places.map((p, i) => <div key={`${i} ${p.name} ${p.lng} ${p.lat}`} className="row edit-row">
          <input dir="auto" aria-label={t('Name')} defaultValue={placeName(p)} maxLength={60} onBlur={e => rename(i, e.target.value.trim())} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <button className="btn small" aria-label={t('Remove')} title={t('Remove')} onClick={() => onPlaces(places.filter((_, n) => n !== i))}><Trash2 size={14} /></button></div>)}
        {places.length < 10 ? <><p className="tiny">{t('Add a place (at most 10):')}</p>
          <SearchBox label={t('Add a place (at most 10):')} onChoose={r => add(r.name, r.lng, r.lat)} />
          <button className="btn small" style={{ marginTop: 8 }} onClick={() => add(pointName, ...point)}>{t('Use the clicked point')}</button></>
          : <p className="tiny">{t('The list is full: 10 places.')}</p>}
      </>}
    {travel.error && <Failed message={travel.error} onRetry={travel.retry} />}
    {!editing && places.length > 0 && <>
      {!wanted && <button className="btn soft" style={{ marginTop: 10 }} onClick={() => setAsked(question)}>{t('Car and bicycle')}</button>}
      {failed && <Failed message={car.error ?? bike.error ?? t('The route service does not answer now')} onRetry={() => { car.retry(); bike.retry(); }} />}
      {travel.value && <TimetableNote day={travel.value.day} />}
      <RoadNote /></>}
  </div>;
}
