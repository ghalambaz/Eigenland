import { useState, type ReactNode } from 'react';
import type { Plot, Source } from '../../api/client';
import { budgetOf, money, type Finance, type Values } from '../../lib/calc';
import { PARTS } from '../../lib/score';
import { num, raw, t } from '../../lib/i18n';
import { differenceText, plotFacts, statusName } from './shared';

const MOST = 4;
const FLOODS = { legal: 'Official flood area', planned: 'Planned flood area', risk: 'Flood risk area' };

interface Line { label: string; cells: ReactNode[]; best?: boolean[] }

// Which ones are best? Only when every plot has a number and they are not all equal.
function best(numbers: (number | null)[], lower = false): boolean[] {
  const known = numbers.filter((n): n is number => n !== null);
  if (known.length < numbers.length || known.every(n => n === known[0])) return numbers.map(() => false);
  const top = lower ? Math.min(...known) : Math.max(...known);
  return numbers.map(n => n === top);
}

export default function Compare({ plots, finance, values, sources }: { plots: Plot[]; finance: Finance; values: Values; sources: Source[] }) {
  const [ids, setIds] = useState<number[]>([]);
  if (plots.length < 2) return <div className="tile empty">{t('Add at least 2 plots. Then you can compare them here.')}</div>;
  const chosen = ids.flatMap(id => plots.find(p => p.id === id) ?? []);
  const toggle = (id: number) => setIds(chosen.some(p => p.id === id) ? ids.filter(x => x !== id) : [...chosen.map(p => p.id), id]);
  const facts = chosen.map(p => plotFacts(p, finance, values)), budget = budgetOf(finance, values).budget;
  const noData = <span className="muted">{t('No data')}</span>;
  const cells = <T,>(list: (T | null)[], show: (value: T) => ReactNode) => list.map(value => value === null ? noData : show(value));
  const numbers = (label: string, list: (number | null)[], show: (value: number) => ReactNode, lower?: boolean): Line => ({ label, cells: cells(list, show), best: best(list, lower) });
  // The score counts only as "best" when no plot misses a part that the user wants.
  const complete = chosen.every(p => PARTS.every(([key], i) => finance.weights[i] < 1 || p.score[key] !== null));
  const scores = facts.map(f => f.score);

  const lines: Line[] = [
    numbers(t('Asking price'), chosen.map(p => p.price), money, true),
    { label: t('Size'), cells: chosen.map(p => t('{n} m²', { n: num(p.size) })) },
    numbers(t('Price per m²'), facts.map(f => f.perMetre), money, true),
    { label: t('Official land value'), cells: cells(chosen.map(p => p.landValue), value => t('{value}/m²', { value: money(value) })) },
    numbers(t('Asking price compared with land value'), facts.map(f => f.difference), differenceText, true),
    numbers(t('Your total'), facts.map(f => f.total), money, true),
    { label: t('Your budget'), cells: cells(facts.map(f => f.total), total => total <= budget ? t('Fits your budget.') : t('{amount} missing.', { amount: money(total - budget) })) },
    { label: t('Area score'), cells: cells(scores, raw), best: complete ? best(scores) : undefined },
    ...PARTS.map(([key, name]) => numbers(t(name), chosen.map(p => p.score[key]), raw)),
    // "No shape" is only an answer when the flood data of this state is collected.
    { label: t('Flood risk'), cells: chosen.map((p, i) => facts[i].flood ? <span className="bad">{t(FLOODS[facts[i].flood!])}</span>
      : facts[i].point && sources.some(s => s.kind === 'flood' && s.state === p.state && s.lastOk) ? t('No flood shape here') : noData) },
    { label: t('Status'), cells: chosen.map(p => statusName(p.status)) },
    { label: t('Votes'), cells: chosen.map(p => Object.keys(p.votes).length ? Object.entries(p.votes).map(([name, vote]) => <div key={name}>{t('{name}: {vote}', { name, vote: t(vote) })}</div>) : <span className="muted">{t('No votes yet')}</span>) },
  ];

  return <>
    <fieldset className="tile pick"><legend>{t('Choose 2 to 4 plots')}</legend>
      {plots.map(p => { const on = chosen.some(c => c.id === p.id); return <label className="check" key={p.id}><input type="checkbox" checked={on} disabled={!on && chosen.length >= MOST} onChange={() => toggle(p.id)} /><bdi>{p.address}</bdi></label>; })}</fieldset>
    {chosen.length < 2 ? <p className="note">{t('Choose one more plot to see the table.')}</p> : <>
      <div className="tile compare-wrap" tabIndex={0} role="region" aria-label={t('Compare')}><table className="compare">
        <thead><tr><th />{chosen.map(p => <th key={p.id} scope="col"><bdi>{p.address}</bdi></th>)}</tr></thead>
        <tbody>{lines.map(line => <tr key={line.label}><th scope="row">{line.label}</th>{line.cells.map((cell, i) => <td key={chosen[i].id} className={line.best?.[i] ? 'best' : ''}>{cell}{line.best?.[i] && <small>{t('best')}</small>}</td>)}</tr>)}</tbody></table></div>
      <p className="tiny">{t('{n} of {houses} houses on this plot, with fees and building.', { n: finance.loanFamilies, houses: finance.houses })} {t('Flood data is not a promise: ask the city before you buy.')}</p></>}
  </>;
}
