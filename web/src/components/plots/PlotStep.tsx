import { useEffect, useState } from 'react';
import type { Plot, PlotStatus, PlotStep as Step } from '../../api/client';
import { today } from '../../lib/calc';
import { date, t } from '../../lib/i18n';
import { STEPS } from './shared';

// The text and the date of the next step. Saved with the button.
function Next({ plot, busy, onSave }: { plot: Plot; busy: boolean; onSave: (step: Step) => void }) {
  const [text, setText] = useState(plot.nextStep), [day, setDay] = useState(plot.nextDate ?? '');
  // Somebody saved other values: show them.
  useEffect(() => { setText(plot.nextStep); setDay(plot.nextDate ?? ''); }, [plot.nextStep, plot.nextDate]);
  const same = text.trim() === plot.nextStep && day === (plot.nextDate ?? '');
  return <form className="next-step" onSubmit={e => { e.preventDefault(); onSave({ status: plot.status, nextStep: text.trim(), nextDate: day || null }); }}>
    <label className="grow">{t('Next step')}<input dir="auto" maxLength={200} value={text} onChange={e => setText(e.target.value)} /></label>
    <label>{t('Date')}<input type="date" value={day} onChange={e => setDay(e.target.value)} /></label>
    <button className="btn small" disabled={busy || same}>{t('Save next step')}</button></form>;
}

// How far we are with this plot. Every user can change it.
export default function PlotStep({ plot, busy, onSave }: { plot: Plot; busy: boolean; onSave: (step: Step) => void }) {
  const at = STEPS.findIndex(([status]) => status === plot.status); // -1 = rejected
  const set = (status: PlotStatus) => { if (status !== plot.status) onSave({ status, nextStep: plot.nextStep, nextDate: plot.nextDate }); };
  const overdue = plot.status !== 'rejected' && plot.nextDate !== null && plot.nextDate < today();
  return <div className={`plot-step ${overdue ? 'overdue' : ''}`}>
    <div className="steps" role="group" aria-label={t('Status')}>
      <span className="steps-line" aria-hidden><span style={{ width: `${Math.max(0, at) / (STEPS.length - 1) * 100}%` }} /></span>
      {STEPS.map(([status, name], i) => <button key={status} type="button" className={i <= at ? 'done' : ''} aria-pressed={plot.status === status} disabled={busy} onClick={() => set(status)}><i aria-hidden /><span>{t(name)}</span></button>)}
    </div>
    <button type="button" className="btn small reject" aria-pressed={plot.status === 'rejected'} disabled={busy} onClick={() => set('rejected')}>{t('Rejected')}</button>
    {overdue && <p className="tag warn">{t('Overdue since {date}', { date: date(plot.nextDate!, { timeZone: 'UTC' }) })}</p>}
    <Next plot={plot} busy={busy} onSave={onSave} /></div>;
}
