import { useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowDown, ArrowUp, Euro, GripVertical, Plus, VolumeX, X } from 'lucide-react';
import { ICONS } from '../lib/mapLayers';
import { useMoveList } from '../lib/motion';
import { CRITERIA, NAMES, type Criterion } from '../lib/score';
import { raw, t } from '../lib/i18n';

const SIGNS = Object.fromEntries(CRITERIA.flatMap(key => key === 'price' || key === 'noise' ? [] : [[key, ICONS[key].toDataURL()]]));
const Sign = ({ id }: { id: Criterion }) => id === 'price' ? <Euro size={16} /> : id === 'noise' ? <VolumeX size={16} /> : <img src={SIGNS[id]} alt="" />;

const RULES: [string, string][] = [
  [NAMES.price, 'The cheapest 5% of the land values = 100, the most expensive 5% = 0.'],
  [NAMES.station, '400 m or less = 100, 3 km = 0.'],
  [NAMES.bus, '200 m or less with 12 departures per hour = 100, 1 km = 0.'],
  [NAMES.culture, '10 points for each place within 2 km.'],
  [NAMES.noise, 'Main roads and main railways, the louder one counts: less than 55 dB(A) = 100, 55 = 60, 60 = 35, 65 = 15, 70 or more = 0. Small streets, buses, planes and neighbours are not in the map.'],
  ['All other places', '400 m or less = 100, 2.5 km = 0.'],
];

type Props = { priorities: Criterion[]; onChange: (priorities: Criterion[]) => void };

// What counts for the area score, the most important first. Drag a row by its handle, or use the arrows.
export default function Priorities({ priorities, onChange }: Props) {
  const list = useMoveList<HTMLOListElement>(), latest = useRef(priorities), stop = useRef(() => {});
  latest.current = priorities;
  useEffect(() => () => stop.current(), []);
  const move = (key: Criterion, to: number) => {
    const next = latest.current.filter(k => k !== key);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, key);
    if (next.join() === latest.current.join()) return;
    latest.current = next; onChange(next);
  };
  // A row that moves loses the keyboard focus: give it back.
  const focus = useRef<{ key: Criterion; name: string } | null>(null);
  useLayoutEffect(() => {
    const wanted = focus.current, row = wanted && list.current?.querySelector(`:scope > [data-key="${wanted.key}"]`);
    if (!wanted || !row) return;
    const button = row.querySelector<HTMLButtonElement>(`[data-name="${wanted.name}"]`);
    (button?.disabled ? row.querySelector<HTMLButtonElement>('[data-name="handle"]') : button)?.focus({ preventScroll: true });
    focus.current = null;
  });
  const step = (key: Criterion, by: number, name: string) => { focus.current = { key, name }; move(key, latest.current.indexOf(key) + by); };

  // Pointer events work for mouse and finger. The listeners are on the window: the row moves in the page.
  const grab = (key: Criterion, e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stop.current();
    const drag = (event: PointerEvent) => {
      const box = list.current;
      if (!box || event.pointerId !== e.pointerId) return;
      // The list can be higher than its card: scroll near the edges.
      let card = box.parentElement;
      while (card && !(card.scrollHeight > card.clientHeight && /auto|scroll/.test(getComputedStyle(card).overflowY))) card = card.parentElement;
      if (card) { const edge = card.getBoundingClientRect(); card.scrollTop += event.clientY < edge.top + 40 ? -12 : event.clientY > edge.bottom - 40 ? 12 : 0; }
      // offsetTop is the place without the motion that still runs.
      const top = box.getBoundingClientRect().top;
      move(key, Array.from(box.querySelectorAll<HTMLElement>(':scope > [data-key]')).filter(row => row.dataset.key !== key && top + row.offsetTop + row.offsetHeight / 2 < event.clientY).length);
    };
    const row = e.currentTarget.parentElement!;
    const end = () => {
      removeEventListener('pointermove', drag); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
      row.classList.remove('dragged');
    };
    row.classList.add('dragged');
    stop.current = end;
    addEventListener('pointermove', drag); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  const others = CRITERIA.filter(key => !priorities.includes(key));

  return <div className="priorities">
    <b>{t('Important to me')}</b><div className="tiny">{t('The first one counts most.')}</div>
    <ol className="move-list priority-list" ref={list}>{priorities.map((key, i) => { const name = t(NAMES[key]); return <li key={key} data-key={key}>
      <button type="button" className="priority-handle" data-name="handle" aria-label={t('Move {name}: drag, or press arrow up or down', { name })} onPointerDown={e => grab(key, e)}
        onKeyDown={e => { const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (by) { e.preventDefault(); step(key, by, 'handle'); } }}><GripVertical size={15} /></button>
      <span className="priority-number">{raw(i + 1)}</span><Sign id={key} /><span className="priority-name" title={name}>{name}</span>
      <button type="button" data-name="up" disabled={i === 0} aria-label={t('Move up: {name}', { name })} title={t('Move up')} onClick={() => step(key, -1, 'up')}><ArrowUp size={14} /></button>
      <button type="button" data-name="down" disabled={i === priorities.length - 1} aria-label={t('Move down: {name}', { name })} title={t('Move down')} onClick={() => step(key, 1, 'down')}><ArrowDown size={14} /></button>
      <button type="button" disabled={priorities.length < 2} aria-label={t('Remove: {name}', { name })} title={t('Remove')} onClick={() => onChange(priorities.filter(k => k !== key))}><X size={14} /></button></li>; })}</ol>
    {others.length > 0 && <><b>{t('Not counted')}</b><div className="priority-chips">{others.map(key => <button key={key} type="button" aria-label={t('Add: {name}', { name: t(NAMES[key]) })} onClick={() => onChange([...priorities, key])}><Sign id={key} />{t(NAMES[key])}<Plus size={13} /></button>)}</div></>}
    <details className="guide"><summary>{t('How are the points calculated?')}</summary>
      <dl>{RULES.map(([name, rule]) => <div key={name}><dt>{t(name)}</dt><dd>{t(rule)}</dd></div>)}</dl></details>
  </div>;
}

// The card with the list: at the top of the map or of the side panel. Only one is open at a time.
export function PriorityEditor({ testing, onSave, onClose, ...list }: Props & { testing: boolean; onSave: () => void; onClose: () => void }) {
  const card = useRef<HTMLElement>(null), opener = useRef(document.activeElement as HTMLElement | null); // opener = gets the focus again
  const close = () => { onClose(); const back = opener.current; setTimeout(() => back?.focus()); }; // after the render: the button can be hidden now
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    card.current?.focus({ preventScroll: true });
    // Capture: this runs before the window "nearby", which leaves a used Escape alone.
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); latest.current(); } };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, []);
  return <section className="priority-card" ref={card} tabIndex={-1} aria-label={t('What is important to you?')}>
    <b>{t('What is important to you?')}</b>
    {testing && <div><span className="tag warn">{t('Testing - not saved')}</span></div>}
    <Priorities {...list} />
    <div className="row priority-end"><button type="button" className="btn primary" disabled={!testing} onClick={onSave}>{t('Save as my default')}</button><button type="button" className="btn" onClick={close}>{t('Close')}</button></div>
  </section>;
}
