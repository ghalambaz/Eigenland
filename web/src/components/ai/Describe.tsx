import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { findPlaces, readWish, type Ai, type AiName, type Reading, type Wish } from '../../api/client';
import { ranking, type Found } from '../../lib/advice';
import { t } from '../../lib/i18n';
import type { Criterion } from '../../lib/score';
import { reduced } from '../../lib/motion';
import Filters, { limits } from './Filters';
import Wait from './Wait';

// The ranking for a wish. to = name of the travel destination, limited = a land value limit is set.
export interface Wished extends Found { to?: string; limited: boolean }

const EXAMPLES = [
  'A quiet place near a train station, land under 500 € per m²',
  'Near a school and a supermarket, at most 45 minutes to the central station',
  'یک جای آرام در Winsen، نزدیک مهدکودک',
];
const KEY = 'eigenland.ai';
const saved = (): AiName | null => { try { const v = localStorage.getItem(KEY); return v === 'local' || v === 'claude' ? v : null; } catch { return null; } };

export default function Describe({ ai, priorities, version, onAsked, onFound }: {
  ai: Ai | null; priorities: Criterion[]; version: string; onAsked: () => void; onFound: (found: Wished | null) => void;
}) {
  const [text, setText] = useState(''), [choice, setChoice] = useState<AiName | null>(saved);
  const [waiting, setWaiting] = useState<AiName | null>(null), [error, setError] = useState('');
  // turn counts the answers of the AI: a new one builds the filters again and searches at once.
  const [reading, setReading] = useState<Reading & { turn: number } | null>(null);
  const [searching, setSearching] = useState(false), [failed, setFailed] = useState(''), [retry, setRetry] = useState(0), [empty, setEmpty] = useState(false);
  const asking = useRef<AbortController | null>(null), searched = useRef(0), turns = useRef(0);
  useEffect(() => () => asking.current?.abort(), []);
  // After an answer of the AI (not after a change of a filter), "This is what the AI understood"
  // goes to the top of the panel, when the results are there and the panel is long enough.
  const [arrived, setArrived] = useState(0), understood = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = understood.current, panel = box?.closest('.panel');
    if (!arrived || !box?.offsetParent || !panel) return; // offsetParent null = hidden
    panel.scrollTo({ top: panel.scrollTop + box.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8, behavior: reduced() ? 'auto' : 'smooth' });
  }, [arrived]);

  const available = (['local', 'claude'] as const).filter(name => ai?.[name]);
  const chosen = choice && available.includes(choice) ? choice : available.includes('claude') ? 'claude' : available[0];
  const choose = (name: AiName) => { setChoice(name); try { localStorage.setItem(KEY, name); } catch { /* private mode */ } };

  const label = (name: AiName) => name === 'local' ? t('Local ({name})', { name: ai!.localName }) : ai!.keyEnd ? t('Claude (my API key)') : t('Claude');

  const send = () => {
    const content = text.trim();
    if (!content || !chosen || waiting) return;
    const controller = new AbortController();
    asking.current = controller;
    setWaiting(chosen); setError('');
    readWish(content, chosen, controller.signal).then(answer => {
      if (controller.signal.aborted) return;
      setReading({ ...answer, turn: ++turns.current }); onAsked();
    }).catch(e => { if (!controller.signal.aborted) setError((e as Error).message); })
      .finally(() => { if (asking.current === controller) setWaiting(null); });
  };
  const cancel = () => { asking.current?.abort(); asking.current = null; setWaiting(null); };

  // Search without AI: at once after an answer, and a short pause after a change of the filters.
  // The cleanup stops the older search, so an old answer never replaces a newer one.
  const wish = reading?.wish, question = reading && JSON.stringify([reading.turn, reading.wish, priorities, version, retry]);
  useEffect(() => {
    if (!wish) return;
    const controller = new AbortController(), fresh = searched.current !== reading.turn;
    setSearching(true); setFailed('');
    const timer = setTimeout(() => {
      searched.current = reading.turn;
      findPlaces(wish, priorities, controller.signal).then(a => {
        if (controller.signal.aborted) return;
        const next = ranking(a, a.priorities);
        onFound({ ...next, to: wish.travel?.name, limited: wish.maxValue !== null || wish.minValue !== null });
        setEmpty(!next.places.length && !next.noPrice.length); setSearching(false); setArrived(reading.turn);
      }).catch(e => { if (!controller.signal.aborted) { onFound(null); setEmpty(false); setFailed((e as Error).message); setSearching(false); setArrived(reading.turn); } });
    }, fresh ? 0 : 500);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [question]); // eslint-disable-line react-hooks/exhaustive-deps

  // A filter that the user changed or removed does not need "please check" any more.
  const change = (next: Wish, checked: string) => setReading(r => r && { ...r, wish: next, unsure: r.unsure.filter(name => name !== checked) });
  const relax = wish && empty ? limits(wish) : [];

  return <div className="ai-describe">
    <label className="ai-label" htmlFor="ai-text">{t('Describe the place you want')}</label>
    <textarea id="ai-text" value={text} maxLength={1000} rows={3} dir="auto" placeholder={t('In your own words, in English, Farsi or German ...')} onChange={e => setText(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
    {!reading && <div className="ai-examples">{EXAMPLES.map(example => <button key={example} type="button" className="btn small" dir="auto" onClick={() => setText(t(example))}>{t(example)}</button>)}</div>}
    {ai === null ? <p className="tiny" role="status">{t('Loading ...')}</p> : available.length === 0 ? <p className="tag warn">{t('No AI is connected. Add your API key in Settings, part "AI", or the admin can install the local AI.')}</p>
      : <fieldset className="ai-choice"><legend>{t('Which AI?')}</legend>{available.map(name => <label key={name}><input type="radio" name="ai" checked={chosen === name} onChange={() => choose(name)} />{label(name)}</label>)}</fieldset>}
    {available.length > 0 && !ai?.claude && <p className="tiny">{t('For Claude, add your own API key in Settings, part "AI".')}</p>}
    {!reading && <p className="tiny">{t('With Local, nothing leaves this computer. With Claude, the description goes to Anthropic. Salary and savings are never sent.')}</p>}
    {waiting ? <Wait text={t('The AI is reading your description ...')} onCancel={cancel}
      normal={waiting === 'local' ? t('Normally 20 to 40 seconds, the first question up to 1 minute.') : t('Normally about 5 seconds.')} />
      : <button type="button" className="btn primary ai-send" disabled={!text.trim() || !chosen} onClick={send}><Sparkles size={15} />{t('Find it')}</button>}
    {error && <p className="tag warn" role="alert">{error}</p>}
    <div ref={understood}>{reading && <Filters key={reading.turn} wish={reading.wish} regions={reading.regions} unsure={reading.unsure} left={reading.left} onChange={change} />}</div>
    {searching && <p className="tiny" role="status">{t('Searching ...')}</p>}
    {failed && <p className="tag warn" role="alert">{failed} <button type="button" className="btn small" onClick={() => setRetry(n => n + 1)}>{t('Try again')}</button></p>}
    {empty && !searching && <div className="note" role="status"><b>{t('No place fits all your limits.')}</b>
      {relax.length > 0 ? <>{' '}{t('Try to relax one of these:')}<ul className="ai-list">{relax.map(line => <li key={line}>{line}</li>)}</ul></> : <>{' '}{t('The collectors are perhaps not finished yet, or everything here is a flood area.')}</>}</div>}
  </div>;
}
