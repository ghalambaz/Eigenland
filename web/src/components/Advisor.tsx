import { useEffect, useRef, useState } from 'react';
import { Check, MapPin, Minus, PenLine, Search, X } from 'lucide-react';
import { getAdvice, getPlace, type AppState } from '../api/client';
import { maxValues, nameOf, option, reasons, whyFirst, type Option } from '../lib/advice';
import { budgetOf, money, type Finance, type Values } from '../lib/calc';
import { PARTS, scoreText } from '../lib/score';
import { crossesItself, type Point } from '../lib/shape';
import { Weights } from './AreaScore';

export type Tool = 'none' | 'line' | 'points';
export interface Marker { lng: number; lat: number; text: string; plain: boolean; active: boolean }
interface Found { places: Option[]; noPrice: Option[]; checked: number; median: number | null; weights: number[]; key: string }

const LETTERS = 'ABC';

export default function Advisor({ hidden, state, finance, values, testing, line, points, tool, onTool, onLine, onPoints, onMarkers, onFit, picked, onDetails, onWeights, onSave, onClose }: {
  hidden: boolean; state: AppState; finance: Finance; values: Values; testing: boolean;
  line: Point[]; points: Point[]; tool: Tool; onTool: (tool: Tool) => void; onLine: (line: Point[]) => void; onPoints: (points: Point[]) => void;
  onMarkers: (markers: Marker[]) => void; onFit: (points: Point[]) => void; picked: { text: string } | null; // picked = a click on a number in the map
  onDetails: (point: Point) => void; onWeights: (weights: number[]) => void; onSave: () => void; onClose: () => void;
}) {
  const [mode, setMode] = useState<'find' | 'compare'>('find'), [inside, setInside] = useState(false);
  const [budgetOnly, setBudgetOnly] = useState(false), [avoidFlood, setAvoidFlood] = useState(true);
  const [found, setFound] = useState<Found | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [compared, setCompared] = useState<{ point: Point; option: Option }[]>([]), [active, setActive] = useState('');
  const list = useRef<HTMLDivElement>(null), latest = useRef(0);
  const weights = finance.weights, budget = budgetOf(finance, values).budget;
  const crossed = inside && crossesItself(line);
  // Does the shown ranking still belong to the settings above it?
  const key = JSON.stringify([inside ? line : [], weights.map(Math.round), budgetOnly && maxValues(finance, values).Hamburg, avoidFlood, state.version]);

  const search = () => {
    const mine = ++latest.current; // ignore the answer of an older search
    setBusy(true); setError(''); onTool('none');
    getAdvice({ line: inside ? line : [], weights, maxValues: budgetOnly ? maxValues(finance, values) : {}, avoidFlood }).then(a => {
      if (mine !== latest.current) return;
      const all = (places: typeof a.places) => places.map(p => option(p.lng, p.lat, p.place, weights));
      const next = { places: all(a.places), noPrice: all(a.noPrice), checked: a.checked, median: a.median, weights, key };
      setFound(next); setActive('');
      const shown = [...next.places, ...next.noPrice].map((o): Point => [o.lng, o.lat]);
      if (shown.length) onFit(shown);
    }).catch(e => { if (mine === latest.current) { setFound(null); setError((e as Error).message); } }).finally(() => { if (mine === latest.current) setBusy(false); });
  };

  // Compare: ask for every new point, then rank them again when a priority changes.
  useEffect(() => {
    let old = false;
    Promise.all(points.map(point => compared.find(c => c.point === point) ?? getPlace(...point).then(place => ({ point, option: option(...point, place, weights) }))))
      .then(all => { if (!old) { setCompared(all); setError(''); } }).catch(e => { if (!old) setError((e as Error).message); });
    return () => { old = true; };
  }, [points]); // eslint-disable-line react-hooks/exhaustive-deps
  const ranked = compared.map(c => option(...c.point, c.option.place, weights)).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));

  const shown: { text: string; plain: boolean; option: Option }[] = mode === 'compare' ? ranked.map((o, i) => ({ text: String(i + 1), plain: false, option: o }))
    : found ? [...found.places.map((o, i) => ({ text: String(i + 1), plain: false, option: o })), ...found.noPrice.map((o, i) => ({ text: LETTERS[i], plain: true, option: o }))] : [];
  const markers = JSON.stringify(shown.map(({ text, plain, option: { lng, lat } }) => ({ text, plain, lng, lat, active: text === active })));
  useEffect(() => { onMarkers(JSON.parse(markers)); }, [markers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (picked) setActive(picked.text); }, [picked]);
  useEffect(() => { if (active && !hidden) list.current?.querySelector(`[data-place="${active}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [active, hidden]);

  const change = (next: 'find' | 'compare') => { setMode(next); setActive(''); setError(''); onTool(next === 'compare' ? 'points' : inside && line.length < 3 ? 'line' : 'none'); };
  const used = mode === 'find' && found ? found.weights : weights;
  const card = ({ text, plain, option: o }: typeof shown[number]) => {
    const { good, bad } = reasons(o, used, finance, values, mode === 'find' ? found?.median ?? null : null), name = nameOf(o);
    return <div key={text} data-place={text} className={`advice-card ${text === active ? 'active' : ''}`}>
      <button className="advice-head" onClick={() => { setActive(text); onFit([[o.lng, o.lat]]); }}><span className={`advice-number ${plain ? 'plain' : ''}`}>{text}</span><span><b>{name.title}</b><small>{name.near}</small></span>
        <strong style={{ color: o.score === null ? undefined : scoreText(o.score, 20, 80) }}>{o.score ?? '–'}</strong></button>
      <ul>{good.map(t => <li key={t}><Check size={14} className="good" aria-label="Good:" /><span>{t}</span></li>)}{bad.map(t => <li key={t}><Minus size={14} className="bad" aria-label="Not so good:" /><span>{t}</span></li>)}</ul>
      <div className="row"><button className="btn" onClick={() => { setActive(text); onDetails([o.lng, o.lat]); }}>All details</button>
        {mode === 'compare' && <button className="btn" onClick={() => onPoints(points.filter(p => p[0] !== o.lng || p[1] !== o.lat))}>Remove</button>}</div></div>;
  };
  const priced = shown.filter(s => !s.plain), plain = shown.filter(s => s.plain);

  return <>
    <div className="panel-head"><div><div className="eyebrow">Advisor</div><h2>Where is it best for you?</h2></div><button className="btn" onClick={onClose} aria-label="Close the advisor"><X size={14} /></button></div>
    <div className="row" style={{ margin: '12px 0' }} role="group" aria-label="What should the advisor do?">
      <button className={`btn ${mode === 'find' ? 'soft' : ''}`} aria-pressed={mode === 'find'} onClick={() => change('find')}><Search size={14} />Find places</button>
      <button className={`btn ${mode === 'compare' ? 'soft' : ''}`} aria-pressed={mode === 'compare'} onClick={() => change('compare')}><MapPin size={14} />Compare my points</button></div>

    {mode === 'find' ? <>
      <b>Where?</b>
      <div className="row" style={{ margin: '6px 0' }}><button className={`btn ${!inside ? 'soft' : ''}`} aria-pressed={!inside} onClick={() => { setInside(false); onTool('none'); onLine([]); }}>Whole area</button>
        <button className={`btn ${inside ? 'soft' : ''}`} aria-pressed={inside} onClick={() => { setInside(true); onTool('line'); }}><PenLine size={14} />Draw a line</button>
        {inside && line.length > 0 && <button className="btn" onClick={() => { onLine([]); onTool('line'); }}>Clear</button>}</div>
      {inside && <p className="tiny">{tool === 'line' ? 'Hold the mouse button and draw around the places you like, or click point by point. Drag a point to move it.' : 'The ranking uses only places inside your line.'}</p>}
      {crossed && <p className="tag warn">The lines cross each other. Drag a point until they do not cross.</p>}
    </> : <p className="note">{points.length < 2 ? 'Click 2 to 5 places on the map. The advisor ranks them for you.' : points.length < 5 ? 'Click the map to add one more place (up to 5).' : 'This is the maximum: 5 places.'}
      {points.length > 0 && <> <button className="chapter-link" onClick={() => onPoints([])}>Remove all</button></>}</p>}

    <details className="guide"><summary>Your priorities: {PARTS.map(([, name], i) => [name, Math.round(weights[i])] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}%`).join(', ')}</summary><div style={{ padding: '0 14px 12px' }}>
      <Weights weights={weights} onWeights={onWeights} /><button className="btn primary" disabled={!testing} onClick={onSave}>Save as my default</button></div></details>
    {mode === 'find' && <>
      <label className="advice-check"><input type="checkbox" checked={avoidFlood} onChange={e => setAvoidFlood(e.target.checked)} />No places in official flood areas</label>
      <label className="advice-check"><input type="checkbox" checked={budgetOnly} disabled={budget <= 0} onChange={e => setBudgetOnly(e.target.checked)} />Only places that fit my budget ({money(budget)})</label>
      <button className="btn primary" style={{ width: '100%', justifyContent: 'center', marginTop: 10 }} disabled={busy || inside && (line.length < 3 || crossed)} onClick={search}><Search size={15} />{busy ? 'Searching ...' : 'Find the best places'}</button>
    </>}
    {error && <p className="tag warn">{error}</p>}

    <div ref={list} aria-live="polite">
      {mode === 'find' && found && found.key !== key && !busy && <p className="tag warn">You changed something. Search again to update the ranking.</p>}
      {mode === 'find' && found && priced.length === 0 && <p className="note"><b>No place with a land price found.</b> {found.checked === 0 ? 'There are no land values for houses inside this line.' : budgetOnly ? `None of the ${found.checked.toLocaleString('en-US')} checked zones fits your budget. Try a smaller house or plot in the settings, or remove the budget limit.` : 'The collectors are perhaps not finished yet, or everything here is a flood area.'}</p>}
      {priced.length > 1 && <><p className="advice-why"><b>Why number 1?</b> {whyFirst(priced[0].option, priced[1].option, used)}</p>
        <table className="advice-table"><thead><tr><th />{PARTS.map(([k, name]) => <th key={k}>{name.replace('Land price', 'Price').replace('Supermarkets', 'Shops')}</th>)}<th>All</th></tr></thead>
          <tbody>{shown.map(({ text, option: o }) => <tr key={text}><td><b>{text}</b></td>{PARTS.map(([k]) => <td key={k} style={{ color: o.parts[k] === null ? '#87918b' : scoreText(o.parts[k]!, 20, 80) }}>{o.parts[k] ?? '–'}</td>)}<td><b>{o.score ?? '–'}</b></td></tr>)}</tbody></table></>}
      {priced.map(card)}
      {plain.length > 0 && <><h3 className="advice-title">Good places without a land price</h3><p className="tiny">This state does not give its land values to apps. These places are rated only by the other parts, so do not compare their points with the list above.</p>{plain.map(card)}</>}
      {shown.length > 0 && <p className="tiny">{mode === 'find' && found && <>{found.checked.toLocaleString('en-US')} land value zones checked. </>}100 = best. A place in this list is not a plot for sale: it shows where your search is worth it. The noise maps know only main roads and railways, and nobody knows the neighbours, so visit the place. Building plan and groundwater are in "All details".</p>}
    </div></>;
}
