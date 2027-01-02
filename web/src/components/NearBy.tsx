import type { AppState, Place, PlaceKind } from '../api/client';
import { date, raw, rich, t } from '../lib/i18n';
import { departures } from '../lib/travel';
import { StopLines } from './LineBadge';
import { knownLines, useAround } from './Report';

// The rows in small groups: 13 kinds are easier to read like this, also on a phone.
const GROUPS: [string, 'transport' | 'places', [PlaceKind, string][]][] = [
  ['Public transport', 'transport', [['station', 'Train, S-Bahn, U-Bahn'], ['bus', 'Bus, ferry']]],
  ['Shopping and food', 'places', [['supermarket', 'Supermarket'], ['shopping', 'Shopping center, market'], ['restaurant', 'Restaurant'], ['fastfood', 'Fast food']]],
  ['Health', 'places', [['doctor', 'Doctor, hospital'], ['pharmacy', 'Pharmacy']]],
  ['Services', 'places', [['service', 'Bank, post office'], ['fuel', 'Gas station']]],
  ['Children and culture', 'places', [['kindergarten', 'Kindergarten'], ['school', 'School'], ['culture', 'Culture']]],
];
export const FLOOD = {
  legal: 'Official flood area (Überschwemmungsgebiet). Building here is normally forbidden.',
  planned: 'Planned flood area (vorläufig gesichert). The same rules can already count.',
  risk: 'Flood risk area (Risikogebiet). Water can come here in a strong or very rare flood.',
};
export const far = (metres: number) => metres < 1000 ? `${raw(Math.round(metres / 10) * 10)} m` : `${raw((metres / 1000).toFixed(1))} km`;
export const noiseText = (level: number) => {
  const range = { from: level, to: level + 4 };
  return level >= 75 ? t('75 dB(A) or more, extremely loud') : level >= 70 ? t('{from}-{to} dB(A), very loud', range) : level >= 65 ? t('{from}-{to} dB(A), loud', range)
    : level >= 60 ? t('{from}-{to} dB(A), clearly to hear', range) : t('{from}-{to} dB(A), a little to hear', range);
};
// "U-Bahn, Bus": only the words Bus and Ferry have a translation.
export const modeText = (modes: string) => modes.split(', ').map(mode => t(mode)).join(t(', '));

// What is near the clicked place? "No data" and "nothing near" are different answers.
export default function NearBy({ place, point, state, count, onCount }: { place: Place; point: [number, number]; state: AppState; count: number; onCount: (count: number) => void }) {
  // Kind and official color of the lines near here (up to 30 minutes on foot).
  const known = knownLines(useAround(point, 30, state.version).value);
  const home = place.district?.state, flood = place.flood.map(f => f.kind);
  const ready = (kind: string) => state.sources.some(s => s.kind === kind && s.lastOk);
  const floodReady = state.sources.some(s => s.kind === 'flood' && s.state === home && s.lastOk);
  const quietKnown = state.sources.filter(s => s.kind === 'noise').every(s => s.lastOk);
  const worst = (['legal', 'planned', 'risk'] as const).find(kind => flood.includes(kind));
  return <div className="demo-box"><b>{t('Flood risk')}</b>
    {worst ? <p className="tag warn" style={{ display: 'block', lineHeight: 1.5 }}>{t(FLOOD[worst])}{place.flood.find(f => f.kind === worst)?.name && <> · <bdi>{t(place.flood.find(f => f.kind === worst)!.name!)}</bdi></>}</p>
      : <p className="note">{floodReady ? t('This point is in no official flood shape. This is not a promise: heavy rain can flood other places too. Ask the city before you buy.') : home ? t('No flood data for {state} yet.', { state: home }) : t('No flood data yet.')}</p>}
    <b>{t('Noise')}</b> <span className="tiny">{t('average of day, evening and night')}</span>
    {place.noise.length > 0 ? place.noise.map(n => <p key={n.kind} className={`tag ${n.level >= 60 ? 'warn' : ''}`} style={{ display: 'block', lineHeight: 1.5 }}>{n.kind === 'road' ? t('Main road') : t('Railway')}: {noiseText(n.level)}</p>)
      : <p className="note">{quietKnown ? t('Less than 55 dB(A) from main roads and main railways. Small streets, buses, planes and neighbours are not in the map.') : t('No noise data yet.')}</p>}
    <b>{t('Near this place')}</b> <span className="tiny">{t('straight line, up to 5 km')}</span>
    <label className="near-count">{t('Show per kind:')}<select value={count} onChange={e => onCount(+e.target.value)}>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{raw(i + 1)}</option>)}</select></label>
    <table className="breakdown near">{GROUPS.map(([group, source, rows]) => <tbody key={group}><tr><th colSpan={2}>{t(group)}</th></tr>{rows.map(([kind, label]) => <tr key={kind}><td>{t(label)}</td><td>
      {place.near[kind]?.slice(0, count).map((n, i) => <div key={i}><bdi>{n.name ?? t('without name')}</bdi> · {far(n.distance)} · <span className="walk">{t('≈ {n} min', { n: n.walk })}</span>
        {n.lines && <><StopLines lines={n.lines} modes={n.modes} known={known} />{n.perHour !== null && <small>{departures(n.perHour)}</small>}</>}</div>)
        ?? (ready(source) ? t('none') : t('No data'))}</td></tr>)}</tbody>)}</table>
    <p className="tiny">{t('≈ walking time, an estimate: straight line + 30%, 4.8 km/h.')}<br />{t('Departures: all lines and directions together, on a working day from 6:00 to 20:00. Only hvv.')}<br />
      {state.sources.filter(s => s.lastOk && (s.kind === 'transport' || s.kind === 'places' || s.kind === 'noise' || s.kind === 'flood' && s.state === home)).map(s => <span key={s.key}>{rich('{source}, collected {date}', { source: <bdi dir="ltr">{s.attribution}</bdi>, date: date(s.lastOk!) })}<br /></span>)}</p>
  </div>;
}
