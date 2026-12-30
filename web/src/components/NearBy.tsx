import type { AppState, Place, PlaceKind } from '../api/client';

const ROWS: [PlaceKind, string, 'transport' | 'places'][] = [
  ['station', 'Train, S-Bahn, U-Bahn', 'transport'], ['bus', 'Bus, ferry', 'transport'], ['supermarket', 'Supermarket', 'places'],
  ['kindergarten', 'Kindergarten', 'places'], ['school', 'School', 'places'], ['culture', 'Culture', 'places'],
];
export const FLOOD = {
  legal: 'Official flood area (Überschwemmungsgebiet). Building here is normally forbidden.',
  planned: 'Planned flood area (vorläufig gesichert). The same rules can already count.',
  risk: 'Flood risk area (Risikogebiet). Water can come here in a strong or very rare flood.',
};
export const far = (metres: number) => metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`;
export const noiseText = (level: number) => level >= 75 ? '75 dB(A) or more, extremely loud' : `${level}-${level + 4} dB(A), ${level >= 70 ? 'very loud' : level >= 65 ? 'loud' : level >= 60 ? 'clearly to hear' : 'a little to hear'}`;
const short = (lines: string) => { const all = lines.split(', '); return all.length > 5 ? `${all.slice(0, 5).join(', ')} +${all.length - 5}` : lines; };

// What is near the clicked place? "No data" and "nothing near" are different answers.
export default function NearBy({ place, state }: { place: Place; state: AppState }) {
  const home = place.district?.state, flood = place.flood.map(f => f.kind);
  const ready = (kind: string) => state.sources.some(s => s.kind === kind && s.lastOk);
  const floodReady = state.sources.some(s => s.kind === 'flood' && s.state === home && s.lastOk);
  const quietKnown = state.sources.filter(s => s.kind === 'noise').every(s => s.lastOk);
  const worst = (['legal', 'planned', 'risk'] as const).find(kind => flood.includes(kind));
  return <div className="demo-box"><b>Flood risk</b>
    {worst ? <p className="tag warn" style={{ display: 'block', lineHeight: 1.5 }}>{FLOOD[worst]}{place.flood.find(f => f.kind === worst)?.name && ` · ${place.flood.find(f => f.kind === worst)!.name}`}</p>
      : <p className="note">{floodReady ? 'This point is in no official flood shape. This is not a promise: heavy rain can flood other places too. Ask the city before you buy.' : `No flood data${home ? ` for ${home}` : ''} yet.`}</p>}
    <b>Noise</b> <span className="tiny">average of day, evening and night</span>
    {place.noise.length > 0 ? place.noise.map(n => <p key={n.kind} className={`tag ${n.level >= 60 ? 'warn' : ''}`} style={{ display: 'block', lineHeight: 1.5 }}>{n.kind === 'road' ? 'Main road' : 'Railway'}: {noiseText(n.level)}</p>)
      : <p className="note">{quietKnown ? 'Less than 55 dB(A) from main roads and main railways. Small streets, buses, planes and neighbours are not in the map.' : 'No noise data yet.'}</p>}
    <b>Near this place</b> <span className="tiny">straight line, up to 5 km</span>
    <table className="breakdown near"><tbody>{ROWS.map(([kind, label, source]) => <tr key={kind}><td>{label}</td><td>
      {place.near[kind]?.slice(0, 2).map((n, i) => <div key={i}>{n.name ?? 'without name'} · {far(n.distance)}
        {n.lines && <small>{short(n.lines)}{n.perHour !== null && ` · ${n.perHour < 1 ? 'less than 1' : Math.round(n.perHour)} departures per hour`}</small>}</div>)
        ?? (ready(source) ? 'none' : 'No data')}</td></tr>)}</tbody></table>
    <p className="tiny">Departures: all lines and directions together, on a working day from 6:00 to 20:00. Only hvv.<br />
      {state.sources.filter(s => s.lastOk && (s.kind === 'transport' || s.kind === 'places' || s.kind === 'noise' || s.kind === 'flood' && s.state === home)).map(s => <span key={s.key}>{s.attribution}, collected {new Date(s.lastOk!).toLocaleDateString('en-GB')}<br /></span>)}</p>
  </div>;
}
