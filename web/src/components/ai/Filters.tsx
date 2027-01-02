import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { NearKind, Region, Wish } from '../../api/client';
import { raw, t } from '../../lib/i18n';
import { useMoveList } from '../../lib/motion';
import { KIND_NAMES, placeName } from '../../lib/travel';

// The five things that a description can weigh, in the order of Wish.importance.
const TOPICS = ['Land price', 'Transport', 'Supermarkets', 'Culture', 'Quiet'];
const IMPORTANCE = ['not said', 'a little', 'wanted', 'very important'];
const REGIONS: Record<Region['kind'], string> = { district: 'District', town: 'Town', part: 'Part of town', around: '3 km around a stop' };
const kindName = (kind: NearKind) => t(KIND_NAMES[kind]);
const regionName = (r: Region) => `${r.name}${r.town ? `, ${r.town}` : ''} (${t(REGIONS[r.kind])})`;

// The limits of a wish in words: what to relax when nothing is found.
export function limits(wish: Wish) {
  const list: string[] = [];
  if (wish.maxValue !== null) list.push(t('a higher highest land value'));
  if (wish.minValue !== null) list.push(t('a lower lowest land value'));
  wish.near.forEach(n => list.push(t('more minutes on foot to: {kind}', { kind: kindName(n.kind) })));
  if (wish.travel) list.push(t('more travel minutes to {destination} (without timetable data, no place can be checked)', { destination: placeName(wish.travel) }));
  if (wish.region) list.push(t('a bigger region, or no region'));
  if (wish.avoidFlood) list.push(t('allow places in flood areas'));
  return list;
}

// A number field. Only a possible number goes to the search.
function Num({ value, min, max, label, onValue }: { value: number; min: number; max: number; label: string; onValue: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const ok = (v: string) => v.trim() !== '' && +v >= min && +v <= max && (min === 0 || Number.isInteger(+v));
  useEffect(() => { setText(old => +old === value ? old : String(value)); }, [value]);
  return <input type="number" dir="ltr" min={min} max={max} step={min === 0 ? 'any' : 1} aria-label={label} aria-invalid={!ok(text)} value={text}
    onChange={e => { setText(e.target.value); if (ok(e.target.value)) onValue(+e.target.value); }} onBlur={() => setText(String(value))} />;
}

const Check = () => <span className="tag warn">{t('please check')}</span>;
const Remove = ({ name, onClick }: { name: string; onClick: () => void }) =>
  <button type="button" className="btn small ai-remove" aria-label={t('Remove: {name}', { name })} title={t('Remove')} onClick={onClick}><X size={13} /></button>;

// What the AI understood, as filters that the user can change. checked = the entry that the user has now seen.
export default function Filters({ wish, regions, unsure, left, onChange }: {
  wish: Wish; regions: Region[]; unsure: string[]; left: string[]; onChange: (wish: Wish, checked: string) => void;
}) {
  const list = useMoveList<HTMLDivElement>();
  const mark = (name: string) => unsure.includes(name) && <Check />;
  const set = (part: Partial<Wish>, checked = '') => onChange({ ...wish, ...part }, checked);
  const value = (key: 'maxValue' | 'minValue', label: string) => wish[key] !== null && <div className="ai-filter" data-key={key} key={key}>
    <span className="ai-name">{label}{mark(key)}</span><span className="ai-end"><Num value={wish[key]} min={0} max={100000} label={label} onValue={n => set({ [key]: n }, key)} />
      <Remove name={label} onClick={() => set({ [key]: null }, key)} /></span></div>;
  const chosen = regions.findIndex(r => JSON.stringify(r) === JSON.stringify(wish.region));

  return <section className="ai-understood" aria-label={t('This is what the AI understood')}>
    <h3 className="advice-title">{t('This is what the AI understood')}</h3>
    <p className="tiny">{t('Change or remove what is wrong. The search runs again by itself, without AI.')}</p>
    <div className="move-list ai-filters" ref={list}>
      {value('maxValue', t('Highest land value (€ per m²)'))}
      {value('minValue', t('Lowest land value (€ per m²)'))}
      {wish.region && <div className="ai-filter" data-key="region" key="region"><span className="ai-name">{t('Region')}{mark('region')}</span>
        <span className="ai-end">{regions.length > 1 ? <select aria-label={t('Region')} value={chosen} onChange={e => set({ region: regions[+e.target.value] }, 'region')}>{regions.map((r, i) => <option key={i} value={i}>{regionName(r)}</option>)}</select>
          : <b><bdi>{regionName(wish.region)}</bdi></b>}
        <Remove name={t('Region')} onClick={() => set({ region: null }, 'region')} /></span></div>}
      {wish.near.map(near => { const name = t('Near: {kind}', { kind: kindName(near.kind) }); return <div className="ai-filter" data-key={near.kind} key={near.kind}>
        <span className="ai-name">{name}{mark(near.kind)}</span>
        <span className="ai-end"><Num value={near.minutes} min={1} max={60} label={t('{name}, minutes on foot', { name })} onValue={minutes => set({ near: wish.near.map(n => n.kind === near.kind ? { ...n, minutes } : n) }, near.kind)} />
        <small>{t('min on foot')}</small>
        <Remove name={name} onClick={() => set({ near: wish.near.filter(n => n.kind !== near.kind) }, near.kind)} /></span></div>; })}
      {wish.travel && (() => { const travel = wish.travel, name = t('To {destination}', { destination: placeName(travel) }); return <div className="ai-filter" data-key="travel" key="travel">
        <span className="ai-name">{name}{mark('travel')}</span>
        <span className="ai-end"><Num value={travel.minutes} min={1} max={180} label={t('{name}, minutes by public transport', { name })} onValue={minutes => set({ travel: { ...travel, minutes } }, 'travel')} />
        <small>{t('min by public transport')}</small>
        <Remove name={name} onClick={() => set({ travel: null }, 'travel')} /></span></div>; })()}
      <div className="ai-filter" data-key="flood" key="flood"><label className="advice-check"><input type="checkbox" checked={wish.avoidFlood} onChange={e => set({ avoidFlood: e.target.checked })} />{t('No places in official flood areas')}</label></div>
      {wish.importance.some(n => n > 0) ? <details className="ai-filter ai-priorities" data-key="importance" key="importance"><summary>{t('Priorities of this search')}</summary><div>
        {TOPICS.map((part, i) => <label key={part}><span>{t(part)}</span><select value={wish.importance[i]} onChange={e => set({ importance: wish.importance.map((n, j) => j === i ? +e.target.value : n) })}>
          {IMPORTANCE.map((word, n) => <option key={n} value={n}>{raw(n)} · {t(word)}</option>)}</select></label>)}
        <button type="button" className="chapter-link" onClick={() => set({ importance: [0, 0, 0, 0, 0] })}>{t('Use my own priorities')}</button></div></details>
        : <p className="tiny" data-key="own" key="own">{t('No priority was said: your own priorities are used.')}</p>}
    </div>
    {left.length > 0 && <div className="note"><b>{t('The app cannot check this')}</b><ul className="ai-list">{left.map((line, i) => <li key={i} dir="auto">{line}</li>)}</ul></div>}
  </section>;
}
