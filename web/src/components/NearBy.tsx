import type { AppState, Place } from '../api/client';
import { date, raw, rich, t } from '../lib/i18n';

export const FLOOD = {
  legal: 'Official flood area (Überschwemmungsgebiet). Building here is normally forbidden.',
  planned: 'Planned flood area (vorläufig gesichert). The same rules can already count.',
  risk: 'Flood risk area (Risikogebiet). Water can come here in a strong or very rare flood.',
};
export const far = (metres: number) => metres < 1000 ? t('{n} m', { n: raw(Math.round(metres / 10) * 10) }) : t('{n} km', { n: raw((metres / 1000).toFixed(1)) });
export const noiseText = (level: number) => {
  const range = { from: level, to: level + 4 };
  return level >= 75 ? t('75 dB(A) or more, extremely loud') : level >= 70 ? t('{from}-{to} dB(A), very loud', range) : level >= 65 ? t('{from}-{to} dB(A), loud', range)
    : level >= 60 ? t('{from}-{to} dB(A), clearly to hear', range) : t('{from}-{to} dB(A), a little to hear', range);
};
// "U-Bahn, Bus": only the words Bus and Ferry have a translation.
export const modeText = (modes: string) => modes.split(', ').map(mode => t(mode)).join(t(', '));

// Flood and noise at the clicked place. The places near it are in NearbyWindow.tsx.
export default function NearBy({ place, state }: { place: Place; state: AppState }) {
  const home = place.district?.state, flood = place.flood.map(f => f.kind);
  const floodReady = state.sources.some(s => s.kind === 'flood' && s.state === home && s.lastOk);
  const quietKnown = state.sources.filter(s => s.kind === 'noise').every(s => s.lastOk);
  const worst = (['legal', 'planned', 'risk'] as const).find(kind => flood.includes(kind));
  return <div className="demo-box"><b>{t('Flood risk')}</b>
    {worst ? <p className="tag warn" style={{ display: 'block', lineHeight: 1.5 }}>{t(FLOOD[worst])}{place.flood.find(f => f.kind === worst)?.name && <> · <bdi>{t(place.flood.find(f => f.kind === worst)!.name!)}</bdi></>}</p>
      : <p className="note">{floodReady ? t('This point is in no official flood shape. This is not a promise: heavy rain can flood other places too. Ask the city before you buy.') : home ? t('No flood data for {state} yet.', { state: home }) : t('No flood data yet.')}</p>}
    <b>{t('Noise')}</b> <span className="tiny">{t('average of day, evening and night')}</span>
    {place.noise.length > 0 ? place.noise.map(n => <p key={n.kind} className={`tag ${n.level >= 60 ? 'warn' : ''}`} style={{ display: 'block', lineHeight: 1.5 }}>{n.kind === 'road' ? t('Main road') : t('Railway')}: {noiseText(n.level)}</p>)
      : <p className="note">{quietKnown ? t('Less than 55 dB(A) from main roads and main railways. Small streets, buses, planes and neighbours are not in the map.') : t('No noise data yet.')}</p>}
    <p className="tiny">{state.sources.filter(s => s.lastOk && (s.kind === 'noise' || s.kind === 'flood' && s.state === home)).map(s => <span key={s.key}>{rich('{source}, collected {date}', { source: <bdi dir="ltr">{s.attribution}</bdi>, date: date(s.lastOk!) })}<br /></span>)}</p>
  </div>;
}
