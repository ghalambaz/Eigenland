import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Bike, Car, Footprints, TrainFront, X } from 'lucide-react';
import { getRoad, getTravel, type Road, type RoadMode } from '../api/client';
import type { SavedPlace } from '../lib/calc';
import type { Part } from '../lib/mapLayers';
import { raw, t } from '../lib/i18n';
import { minutes, placeName, useAsk, noWay } from '../lib/travel';
import { far } from './NearBy';
import { Failed, RoadNote, TimetableNote } from './RoadNotes';
import SearchBox from './SearchBox';
import Ways from './Ways';

export type Ends = [SavedPlace | null, SavedPlace | null]; // from, to
export type Way = 'transit' | RoadMode;
const MODES = [['transit', 'Public transport', TrainFront], ['car', 'Car', Car], ['bike', 'Bicycle', Bike], ['foot', 'Walking', Footprints]] as const;

export default function Directions({ ends, aim, changing, onChanging, places, version, way, onWay, onEnds, onAim, onClickMap, onRoute, onClose }: {
  ends: Ends; aim: number; places: SavedPlace[]; version: string; way: Way; // aim = the field that a map click fills (0 or 1)
  changing: boolean; onChanging: (changing: boolean) => void; // are the full fields open although A and B are chosen?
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
  const road = way === 'transit' ? undefined : roads[way].value?.[0];
  // All ways by public transport, the fastest first.
  const ways = useMemo(() => travel.value?.ways?.length ? travel.value.ways : answer?.trip ? [answer.trip] : [], [travel.value, answer]);
  const [picked, setPicked] = useState({ question: '', i: 0, open: false }); // open = are the steps of this way shown?
  const selected = picked.question === question && picked.i < ways.length ? picked.i : 0;

  const route = useMemo((): Part[] => way === 'transit'
    ? ways.flatMap((w, n) => w.legs.filter(leg => (leg.line || n === selected && leg.minutes > 0) && leg.path?.length > 1)
      .map(({ path, line, mode, color }) => ({ path, line, mode, color, pale: n !== selected })))
    : road?.status === 'ok' && road.path.length > 1 ? [{ path: road.path, line: '', mode: 'road' }] : [], [way, ways, selected, road]);
  useEffect(() => onRoute(route), [route]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i: number, place: SavedPlace | null) => {
    const next: Ends = i === 0 ? [place, ends[1]] : [ends[0], place];
    onEnds(next);
    if (place && !next[1 - i]) onAim(1 - i);
    if (place && next[1 - i]) onChanging(false);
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
    if (w === 'transit') return travel.busy ? <span>{t('Asking ...')}</span> : ways.length ? <><b>{minutes(ways[0].minutes)}</b><small>{ways.length === 1 ? t('1 way') : t('{n} ways', { n: ways.length })}</small></>
      : <span>{answer && travel.value?.day ? t('No way found') : t('No data')}</span>;
    const { value, busy } = roads[w], found = value?.[0];
    return busy ? <span>{t('Asking ...')}</span> : found?.status === 'ok' ? <><b>{minutes(found.minutes)}</b><small>{far(found.metres)}</small></>
      : <span>{found?.status === 'none' ? t('No way found') : t('No data')}</span>;
  };

  const chosen = way === 'transit' ? travel : roads[way];
  const swap = () => onEnds([to, from]);
  // Both chosen: two short lines, so the ways are visible without scrolling.
  const compact = from && to && !changing;
  const line = (letter: string, end: SavedPlace) => <p><b>{raw(letter)}</b><span><bdi>{placeName(end)}</bdi>{!end.name && <small dir="ltr"> {raw(end.lat.toFixed(4))}, {raw(end.lng.toFixed(4))}</small>}</span></p>;
  return <>
    <div className="panel-head"><div><div className="eyebrow">{t('Directions')}</div><h2>{t('From A to B')}</h2></div><button className="btn" onClick={onClose} aria-label={t('Close the directions')}><X size={14} /></button></div>
    {compact ? <div className="ends">
      <div>{line('A', from)}{line('B', to)}</div>
      <button className="btn small" onClick={swap} aria-label={t('Swap A and B')} title={t('Swap A and B')}><ArrowUpDown size={14} /></button>
      <button className="btn small" onClick={() => onChanging(true)}>{t('Change')}</button>
    </div> : <>
      {field(0)}
      <div className="row"><button className="btn small" onClick={swap} disabled={!from && !to}><ArrowUpDown size={14} />{t('Swap A and B')}</button>
        {from && to && <button className="btn small soft" onClick={() => onChanging(false)}>{t('Done')}</button>}</div>
      {field(1)}</>}
    <div className="way-cards" role="group" aria-label={t('How do you want to go?')}>{MODES.map(([w, name, Icon]) => <button key={w} className={`way-card ${way === w ? 'active' : ''}`} aria-pressed={way === w} title={t(name)} onClick={() => onWay(w)}><span><Icon size={16} aria-hidden /><i>{t(name)}</i></span>{short(w)}</button>)}</div>
    {!question && <p className="note">{t('Choose A and B to see the ways.')}</p>}
    <div aria-live="polite">
      {question && chosen.busy && <p className="note">{t('Asking ...')}</p>}
      {chosen.error && <Failed message={chosen.error} onRetry={chosen.retry} />}
      {way === 'transit' ? answer && (!travel.value!.day ? null : ways.length ? <><Ways ways={ways} selected={selected} open={picked.question === question && picked.open}
          onSelect={i => setPicked({ question: question!, i, open: !(picked.question === question && picked.open && selected === i) })} />
          <p className="tiny">{t('{distance} in a straight line', { distance: far(answer.metres) })} · {t('On the map the line goes straight from stop to stop.')}</p></> : <p className="note">{noWay(answer.walk, 'No public transport way found, or walking is faster (≈ {n} min).')}</p>)
        : road?.status === 'failed' ? <Failed message={t('The route service does not answer now')} onRetry={roads[way].retry} />
          : road?.status === 'none' && <p className="note">{t('No way found between A and B.')}</p>}
    </div>
    {way === 'transit' ? travel.value && <TimetableNote day={travel.value.day} /> : null}
    <RoadNote />
  </>;
}
