import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, MapPin, Minus, PenLine, Search, Sparkles, X } from 'lucide-react';
import { getAdvice, getPlace, type AppState } from '../api/client';
import { maxValues, nameOf, option, ranking, reasons, whyFirst, type Found, type Option } from '../lib/advice';
import { budgetOf, money, type Finance, type Values } from '../lib/calc';
import { PARTS, scoreText } from '../lib/score';
import { num, raw, t } from '../lib/i18n';
import { enterInTurn, reduced } from '../lib/motion';
import { crossesItself, type Point } from '../lib/shape';
import { placeName } from '../lib/travel';
import { Weights } from './AreaScore';
import Describe, { type Wished } from './ai/Describe';
import useAi from './ai/useAi';
import WebSearch, { townNames } from './ai/WebSearch';

export type Tool = 'none' | 'line' | 'points';
export interface Marker { lng: number; lat: number; text: string; plain: boolean; active: boolean }
type Mode = 'find' | 'compare' | 'describe';

const LETTERS = 'ABC';

export default function Advisor({ hidden, state, finance, values, testing, line, points, tool, onTool, onLine, onPoints, onMarkers, onFit, picked, onDetails, onWeights, onSave, onClose }: {
  hidden: boolean; state: AppState; finance: Finance; values: Values; testing: boolean;
  line: Point[]; points: Point[]; tool: Tool; onTool: (tool: Tool) => void; onLine: (line: Point[]) => void; onPoints: (points: Point[]) => void;
  onMarkers: (markers: Marker[]) => void; onFit: (points: Point[]) => void; picked: { text: string } | null; // picked = a click on a number in the map
  onDetails: (point: Point) => void; onWeights: (weights: number[]) => void; onSave: () => void; onClose: () => void;
}) {
  const [mode, setMode] = useState<Mode>('find'), [inside, setInside] = useState(false);
  const [budgetOnly, setBudgetOnly] = useState(false), [avoidFlood, setAvoidFlood] = useState(true);
  const [found, setFound] = useState<(Found & { key: string }) | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [compared, setCompared] = useState<{ point: Point; option: Option }[]>([]), [active, setActive] = useState('');
  const list = useRef<HTMLDivElement>(null), latest = useRef(0);
  // Describe: it stays in memory after the first visit, so an answer of the AI is not lost.
  const [wished, setWished] = useState<Wished | null>(null), [described, setDescribed] = useState(false), [asked, setAsked] = useState(0);
  const ai = useAi(mode === 'describe');
  const weights = finance.weights, budget = budgetOf(finance, values).budget;
  const crossed = inside && crossesItself(line);
  // Does the shown ranking still belong to the settings above it?
  const key = JSON.stringify([inside ? line : [], weights.map(Math.round), budgetOnly && maxValues(finance, values).Hamburg, avoidFlood, state.version]);

  const search = () => {
    const mine = ++latest.current; // ignore the answer of an older search
    setBusy(true); setError(''); onTool('none');
    getAdvice({ line: inside ? line : [], weights, maxValues: budgetOnly ? maxValues(finance, values) : {}, avoidFlood }).then(a => {
      if (mine !== latest.current) return;
      const next = { ...ranking(a, weights), key };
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

  // The ranking on the screen: of "Find places" or of "Describe".
  const result: Found | null = mode === 'find' ? found : mode === 'describe' ? wished : null;
  useEffect(() => {
    if (mode !== 'describe' || !wished) return;
    setActive('');
    const spots = [...wished.places, ...wished.noPrice].map((o): Point => [o.lng, o.lat]);
    if (spots.length) onFit(spots);
  }, [wished]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown: { text: string; plain: boolean; option: Option }[] = mode === 'compare' ? ranked.map((o, i) => ({ text: String(i + 1), plain: false, option: o }))
    : result ? [...result.places.map((o, i) => ({ text: String(i + 1), plain: false, option: o })), ...result.noPrice.map((o, i) => ({ text: LETTERS[i], plain: true, option: o }))] : [];
  const markers = JSON.stringify(shown.map(({ text, plain, option: { lng, lat } }) => ({ text, plain, lng, lat, active: text === active })));
  useEffect(() => { onMarkers(JSON.parse(markers)); }, [markers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (picked) setActive(picked.text); }, [picked]);
  useEffect(() => { if (active && !hidden) list.current?.querySelector(`[data-place="${active}"]`)?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }, [active, hidden]);

  // The cards enter one after the other, only for a new search or a new point to compare.
  const enter = () => enterInTurn(list.current?.querySelectorAll('.advice-card'));
  useLayoutEffect(enter, [result]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = useRef(0);
  useLayoutEffect(() => { if (compared.length > count.current) enter(); count.current = compared.length; }, [compared]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (next: Mode) => { setMode(next); if (next === 'describe') setDescribed(true); setActive(''); setError(''); onTool(next === 'compare' ? 'points' : next === 'find' && inside && line.length < 3 ? 'line' : 'none'); };
  const used = result ? result.weights : weights;
  const card = ({ text, plain, option: o }: typeof shown[number]) => {
    const { good, bad } = reasons(o, used, finance, values, result?.median ?? null), name = nameOf(o);
    const choose = () => { setActive(text); onFit([[o.lng, o.lat]]); };
    // A click anywhere on the card chooses it. The keyboard uses the button at the top.
    return <div key={text} data-place={text} className={`advice-card ${text === active ? 'active' : ''}`} onClick={e => { if (!(e.target as Element).closest('button')) choose(); }}>
      <button className="advice-head" onClick={choose}><span className={`advice-number ${plain ? 'plain' : ''}`}>{raw(text)}</span><span><b><bdi>{name.title}</bdi></b><small><bdi>{name.near}</bdi></small></span>
        <strong style={{ color: o.score === null ? undefined : scoreText(o.score, 20, 80) }}>{o.score === null ? '–' : raw(o.score)}</strong></button>
      {mode === 'describe' && wished?.to !== undefined && o.minutes !== undefined && <p className="ai-minutes">{t('{n} min by public transport to {destination}', { n: o.minutes, destination: placeName({ name: wished.to, lng: 0, lat: 0 }) })}</p>}
      <ul>{good.map(line => <li key={line}><Check size={14} className="good" aria-label={t('Good:')} /><span>{line}</span></li>)}{bad.map(line => <li key={line}><Minus size={14} className="bad" aria-label={t('Not so good:')} /><span>{line}</span></li>)}</ul>
      <div className="row"><button className="btn" onClick={() => { setActive(text); onDetails([o.lng, o.lat]); }}>{t('All details')}</button>
        {mode === 'compare' && <button className="btn" onClick={() => onPoints(points.filter(p => p[0] !== o.lng || p[1] !== o.lat))}>{t('Remove')}</button>}</div></div>;
  };
  const priced = shown.filter(s => !s.plain), plain = shown.filter(s => s.plain);

  return <>
    <div className="panel-head"><div><div className="eyebrow">{t('Advisor')}</div><h2>{t('Where is it best for you?')}</h2></div><button className="btn" onClick={onClose} aria-label={t('Close the advisor')}><X size={14} /></button></div>
    <div className="row" style={{ margin: '12px 0' }} role="group" aria-label={t('What should the advisor do?')}>
      <button className={`btn ${mode === 'find' ? 'soft' : ''}`} aria-pressed={mode === 'find'} onClick={() => change('find')}><Search size={14} />{t('Find places')}</button>
      <button className={`btn ${mode === 'compare' ? 'soft' : ''}`} aria-pressed={mode === 'compare'} onClick={() => change('compare')}><MapPin size={14} />{t('Compare my points')}</button>
      <button className={`btn ${mode === 'describe' ? 'soft' : ''}`} aria-pressed={mode === 'describe'} onClick={() => change('describe')}><Sparkles size={14} />{t('Describe')}</button></div>

    {described && <div hidden={mode !== 'describe'}><Describe ai={ai} weights={weights} version={state.version} onAsked={() => setAsked(n => n + 1)} onFound={setWished} /></div>}
    {mode === 'find' ? <>
      <b>{t('Where?')}</b>
      <div className="row" style={{ margin: '6px 0' }}><button className={`btn ${!inside ? 'soft' : ''}`} aria-pressed={!inside} onClick={() => { setInside(false); onTool('none'); onLine([]); }}>{t('Whole area')}</button>
        <button className={`btn ${inside ? 'soft' : ''}`} aria-pressed={inside} onClick={() => { setInside(true); onTool('line'); }}><PenLine size={14} />{t('Draw a line')}</button>
        {inside && line.length > 0 && <button className="btn" onClick={() => { onLine([]); onTool('line'); }}>{t('Clear')}</button>}</div>
      {inside && <p className="tiny">{tool === 'line' ? t('Hold the mouse button and draw around the places you like, or click point by point. Drag a point to move it.') : t('The ranking uses only places inside your line.')}</p>}
      {crossed && <p className="tag warn">{t('The lines cross each other. Drag a point until they do not cross.')}</p>}
    </> : mode === 'compare' && <p className="note">{points.length < 2 ? t('Click 2 to 5 places on the map. The advisor ranks them for you.') : points.length < 5 ? t('Click the map to add one more place (up to 5).') : t('This is the maximum: 5 places.')}
      {points.length > 0 && <> <button className="chapter-link" onClick={() => onPoints([])}>{t('Remove all')}</button></>}</p>}

    {mode !== 'describe' && <details className="guide"><summary>{t('Your priorities: {list}', { list: PARTS.map(([, name], i) => [name, Math.round(weights[i])] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([name, n]) => t('{name} {n}%', { name: t(name), n })).join(t(', ')) })}</summary><div style={{ padding: '0 14px 12px' }}>
      <Weights weights={weights} onWeights={onWeights} /><button className="btn primary" disabled={!testing} onClick={onSave}>{t('Save as my default')}</button></div></details>}
    {mode === 'find' && <>
      <label className="advice-check"><input type="checkbox" checked={avoidFlood} onChange={e => setAvoidFlood(e.target.checked)} />{t('No places in official flood areas')}</label>
      <label className="advice-check"><input type="checkbox" checked={budgetOnly} disabled={budget <= 0} onChange={e => setBudgetOnly(e.target.checked)} />{t('Only places that fit my budget ({amount})', { amount: money(budget) })}</label>
      <button className="btn primary" style={{ width: '100%', justifyContent: 'center', marginTop: 10 }} disabled={busy || inside && (line.length < 3 || crossed)} onClick={search}><Search size={15} />{busy ? t('Searching ...') : t('Find the best places')}</button>
    </>}
    {error && <p className="tag warn">{error}</p>}

    <div ref={list} aria-live="polite">
      {mode === 'find' && found && found.key !== key && !busy && <p className="tag warn">{t('You changed something. Search again to update the ranking.')}</p>}
      {mode === 'find' && found && priced.length === 0 && <p className="note"><b>{t('No place with a land price found.')}</b> {found.checked === 0 ? t('There are no land values for houses inside this line.') : budgetOnly ? t('None of the {n} checked zones fits your budget. Try a smaller house or plot in the settings, or remove the budget limit.', { n: num(found.checked) }) : t('The collectors are perhaps not finished yet, or everything here is a flood area.')}</p>}
      {mode === 'describe' && wished && priced.length === 0 && plain.length > 0 && <p className="note"><b>{t('No place with a land price found.')}</b></p>}
      {priced.length > 1 && <><p className="advice-why"><b>{t('Why number 1?')}</b> {whyFirst(priced[0].option, priced[1].option, used)}</p>
        <table className="advice-table"><thead><tr><th />{PARTS.map(([k, name]) => <th key={k}>{t(name.replace('Land price', 'Price').replace('Supermarkets', 'Shops'))}</th>)}<th>{t('All')}</th></tr></thead>
          <tbody>{shown.map(({ text, option: o }) => <tr key={text}><td><b>{raw(text)}</b></td>{PARTS.map(([k]) => <td key={k} style={{ color: o.parts[k] === null ? '#87918b' : scoreText(o.parts[k]!, 20, 80) }}>{o.parts[k] === null ? '–' : raw(o.parts[k]!)}</td>)}<td><b>{o.score === null ? '–' : raw(o.score)}</b></td></tr>)}</tbody></table></>}
      {priced.map(card)}
      {plain.length > 0 && <><h3 className="advice-title">{t('Good places without a land price')}</h3><p className="tiny">{t('This state does not give its land values to apps. These places are rated only by the other parts, so do not compare their points with the list above.')}</p>
        {mode === 'describe' && wished?.limited && <p className="tag warn">{t('Their price is unknown, so the app cannot check your land value limit.')}</p>}{plain.map(card)}</>}
      {shown.length > 0 && <p className="tiny">{result && <>{t('{n} land value zones checked.', { n: num(result.checked) })} </>}{t('100 = best. A place in this list is not a plot for sale: it shows where your search is worth it. The noise maps know only main roads and railways, and nobody knows the neighbours, so visit the place. Building plan and groundwater are in "All details".')}</p>}
    </div>
    {described && <div hidden={mode !== 'describe'}>{ai?.claude && wished && <WebSearch key={asked} places={townNames([...wished.places, ...wished.noPrice].map(o => o.place))} />}</div>}
  </>;
}
