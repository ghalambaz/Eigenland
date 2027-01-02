import type { MouseEvent } from 'react';
import { getRoad, getTravel } from '../api/client';
import { DEFAULT_PLACES, type SavedPlace } from '../lib/calc';
import { rich, t } from '../lib/i18n';
import { changes, longWalk, minutes, noWay, placeName, useAsk } from '../lib/travel';
import { Chain } from './LineBadge';
import { Failed, RoadNote, TimetableNote } from './RoadNotes';

const HBF = DEFAULT_PLACES[1]; // Central station (Hamburg Hbf)
const spotKey = (p: SavedPlace) => `${p.lng} ${p.lat}`;
const Wait = () => <span className="main-trip-wait" role="status"><span className="sr-only">{t('Loading ...')}</span></span>;

// The first answer about a clicked point: how long to the main destination. Everything loads by itself.
export default function MainTrip({ point, chosen, places, version, onChoose, onOpen }: {
  point: [number, number]; chosen: SavedPlace | null; places: SavedPlace[]; version: string;
  onChoose: (place: SavedPlace | null) => void; onOpen: (place: SavedPlace) => void;
}) {
  // Each spot once. A chosen place that was removed from the list stays a choice.
  const choices = [HBF, ...places, ...(chosen ? [chosen] : [])].filter((p, i, all) => all.findIndex(o => spotKey(o) === spotKey(p)) === i);
  const target = choices.find(p => chosen && spotKey(p) === spotKey(chosen)) ?? HBF;
  const from = { lng: point[0], lat: point[1] };
  const question = JSON.stringify([point, [[target.lng, target.lat]]]);
  const travel = useAsk(`travel ${version} ${question}`, signal => getTravel(from, [target], signal), () => true, 200);
  // The route service allows one request per second: wait a moment, fast clicks send nothing.
  const car = useAsk(`car ${question}`, signal => getRoad('car', from, [target], signal), roads => roads.every(r => r.status !== 'failed'), 700);

  const answer = travel.value?.answers[0], trip = travel.value?.day ? answer?.trip : null, road = car.value?.[0];
  const carFailed = !!car.error || road?.status === 'failed';
  const choose = (key: string) => {
    const next = choices.find(p => spotKey(p) === key)!;
    onChoose(spotKey(next) === spotKey(HBF) ? null : next);
  };
  // A click anywhere in the box opens the directions. The controls in it keep their own job.
  const click = (e: MouseEvent) => { if (!(e.target as Element).closest('button, a, select') && !getSelection()?.toString()) onOpen(target); };

  return <div className="main-trip" onClick={click}>
    <div className="main-trip-to">{rich('To {destination}', { destination: <select aria-label={t('Destination')} value={spotKey(target)} onChange={e => choose(e.target.value)}>
      {choices.map(p => <option key={spotKey(p)} value={spotKey(p)}>{placeName(p)}</option>)}</select> })}</div>
    <button type="button" className="main-trip-open" title={t('Directions')} onClick={() => onOpen(target)}>
      <span className="main-trip-times">
        <span className="main-trip-transit"><small>{t('Public transport')}</small>
          {travel.busy ? <Wait /> : trip ? <><b className="value">{minutes(trip.minutes)}</b>{longWalk(trip.legs) && <small>{longWalk(trip.legs)}</small>}</>
            : <span className="value">{answer && travel.value?.day ? noWay(answer.walk, 'No way found, or walking is faster (≈ {n} min).') : t('No data')}</span>}</span>
        <span className="main-trip-car"><small>{t('Car')}</small>
          {car.busy ? <Wait /> : road?.status === 'ok' ? <b className="value">{minutes(road.minutes)}</b>
            : <span className="value">{road?.status === 'none' ? t('No way found') : t('No data')}</span>}</span>
      </span>
      <span className="main-trip-way">{travel.busy ? <Wait /> : trip && <span className="value"><Chain legs={trip.legs} /><small>{changes(trip.changes)}</small></span>}</span>
    </button>
    {travel.error && <Failed message={travel.error} onRetry={travel.retry} />}
    {carFailed && <Failed message={car.error ?? t('The route service does not answer now')} onRetry={car.retry} />}
    <div className="main-trip-source">{travel.value && <TimetableNote day={travel.value.day} />}</div>
    <RoadNote />
  </div>;
}
