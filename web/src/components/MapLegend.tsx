import { useEffect, useRef } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { PrioritiesForm } from './Priorities';
import type { Criterion } from '../lib/score';
import { t } from '../lib/i18n';

// The colors of the map. For the area score the user can change here what counts.
export default function MapLegend({ color, typePrice, editing, onEditing, priorities, testing, onPriorities, onSave }: {
  color: 'price' | 'area'; typePrice: boolean; editing: boolean; onEditing: (open: boolean) => void; // typePrice = a state without land values is collected
  priorities: Criterion[]; testing: boolean; onPriorities: (p: Criterion[]) => void; onSave: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { onEditing(false); button.current?.focus(); };
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!editing) return;
    // Capture: this runs before the window "nearby", which leaves a used Escape alone.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); latest.current(); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [editing]);
  return <div className={`map-legend ${editing ? 'editing' : ''}`}>
    <div className="legend-head"><b>{color === 'price' ? t('Price score: can you pay it?') : t('Area score: is it a good place?')}</b>
      {color === 'area' && <button ref={button} type="button" className="btn small" aria-expanded={editing} onClick={() => onEditing(!editing)}><SlidersHorizontal size={13} />{t('Change')}</button>}</div>
    <div className="legend-bar" /><div className="row" style={{ justifyContent: 'space-between', width: 150 }}>{(color === 'price' ? ['≤50', '75', '100'] : ['≤20', '50', '≥80']).map(step => <span key={step}>{t(step)}</span>)}</div>
    <div style={{ marginTop: 6 }}>{color === 'price' ? t('Gray = no land price or outside the area') : t('Gray = no data or outside the area')}</div>
    {color === 'area' ? <div>{t('Squares: no land price, scored without it')}</div> : typePrice && <div>{t('Schleswig-Holstein: click a place and type your price')}</div>}
    {editing && <div className="legend-weights"><b>{t('What is important to you?')}</b>
      <PrioritiesForm priorities={priorities} testing={testing} onChange={onPriorities} onSave={onSave}><button type="button" className="btn" onClick={close}>{t('Close')}</button></PrioritiesForm></div>}
  </div>;
}
