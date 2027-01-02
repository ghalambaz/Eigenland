import { useState } from 'react';
import { MapPin, Pencil, Trash2 } from 'lucide-react';
import { deletePlot, saveStep, votePlot, type Plot, type Vote } from '../../api/client';
import { FLOOD } from '../NearBy';
import { budgetOf, money, type Finance, type Values } from '../../lib/calc';
import { scoreText } from '../../lib/score';
import { date, num, raw, rich, t } from '../../lib/i18n';
import PlotStep from './PlotStep';
import { differenceText, plotFacts } from './shared';

const VOTES: [Vote, string][] = [['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']];

export default function PlotCard({ plot: p, user, finance, values, onChanged, onEdit, onShow }: {
  plot: Plot; user: string; finance: Finance; values: Values; onChanged: () => Promise<unknown>; onEdit: () => void; onShow: (point: [number, number] | null, id?: number) => void;
}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const run = (job: Promise<unknown>) => { setBusy(true); setError(''); job.then(onChanged).catch(e => setError((e as Error).message)).finally(() => setBusy(false)); };
  const { perMetre, difference, total, score, flood, point } = plotFacts(p, finance, values);
  const budget = budgetOf(finance, values).budget;

  return <div className={`tile plot-card ${p.status === 'rejected' ? 'rejected' : ''}`} data-key={p.id}><h3 dir="auto">{p.address}</h3>
    {flood && <p className="tag warn" style={{ display: 'block', color: '#b74e45', lineHeight: 1.5 }}>{t(FLOOD[flood])}</p>}
    <div className="stat-grid"><div className="stat"><small>{t('Asking price')}</small><strong>{money(p.price)}</strong></div><div className="stat"><small>{t('Size')}</small><strong>{t('{n} m²', { n: num(p.size) })}</strong></div>
      <div className="stat"><small>{t('Price per m²')}</small><strong>{money(perMetre)}</strong></div><div className="stat"><small>{t('Area score')}</small><strong className={score === null ? 'muted' : ''} style={score === null ? undefined : { color: scoreText(score, 20, 80) }}>{score === null ? t('No data') : raw(score)}</strong></div></div>
    <p>{difference === null ? point ? t('No official land value for this place.') : t('Choose the place on the map to see the official land value.')
      : rich('Official land value: {value}/m². The asking price is {difference}.', { value: money(p.landValue!), difference: <b>{differenceText(difference)}</b> })}</p>
    {total !== null && <p><b>{t('Your total: {amount}', { amount: money(total) })}</b><br />{t('{n} of {houses} houses on this plot, with fees and building.', { n: finance.loanFamilies, houses: finance.houses })} {total <= budget ? t('Fits your budget.') : t('{amount} missing.', { amount: money(total - budget) })}</p>}
    {p.note && <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{p.note}</p>}{p.link && <p><a href={p.link} target="_blank" rel="noreferrer">{t('Open the offer')}</a></p>}
    <PlotStep plot={p} busy={busy} onSave={step => run(saveStep(p.id, step))} />
    <div className="row">{VOTES.map(([vote, label]) => <button key={vote} className={`btn ${p.votes[user] === vote ? 'soft' : ''}`} aria-pressed={p.votes[user] === vote} disabled={busy} onClick={() => run(votePlot(p.id, vote))}>{t(label)}</button>)}</div>
    {Object.keys(p.votes).length > 0 && <p className="tiny" style={{ marginTop: 9 }}>{Object.entries(p.votes).map(([name, vote]) => t('{name}: {vote}', { name, vote: t(vote) })).join(' · ')}</p>}
    {error && <p className="tag warn" role="alert">{error}</p>}
    <p className="tiny">{t('Added by {name} · {date}', { name: p.by ?? t('unknown'), date: date(p.createdAt) })}</p>
    <div className="row">{point && <button className="btn" onClick={() => onShow(point)}><MapPin size={14} />{t('Map')}</button>}
      {p.mine && <><button className="btn" onClick={() => onShow(null, p.id)}><MapPin size={14} />{t('Set place')}</button><button className="btn" onClick={onEdit}><Pencil size={14} />{t('Change')}</button>
        <button className="btn" disabled={busy} onClick={() => confirm(t('Delete {name}?', { name: p.address })) && run(deletePlot(p.id))}><Trash2 size={14} />{t('Delete')}</button></>}</div></div>;
}
