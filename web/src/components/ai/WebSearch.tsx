import { useEffect, useRef, useState } from 'react';
import { Globe, Plus } from 'lucide-react';
import { addSearch, searchWeb, type Place, type WebFound, type WebItem } from '../../api/client';
import { houseZone } from '../../lib/advice';
import { dateTime, language, raw, serverText, t } from '../../lib/i18n';
import Wait from './Wait';

// Names that a person would search for, at most 5. Zone names can be internal codes
// ("STD - CITY - M - Wallstr."), so the town or the district is better.
export function townNames(places: Place[]) {
  const names = places.map(place => {
    // "Stadt Winsen (Luhe)" -> "Winsen", "Bremervörde. Stadt" -> "Bremervörde"
    const zone = houseZone(place), town = zone?.municipality?.replace(/\(.*?\)|,.*$|\. Stadt\b/g, '').replace(/^(Stadt|Hansestadt|Gemeinde|Samtgemeinde|Flecken) /, '').trim();
    if (town && town !== zone!.state) return town;
    const part = zone?.name, district = place.district?.name ?? place.district?.state;
    if (part && district && !/\d| - |_|\//.test(part)) return part === district ? part : `${part}, ${district}`;
    return district;
  });
  return [...new Set(names.filter((name): name is string => !!name).map(name => name.slice(0, 100)))].slice(0, 5);
}

export default function WebSearch({ places }: { places: string[] }) {
  const [found, setFound] = useState<WebFound | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [added, setAdded] = useState<Record<string, string>>({}); // url -> what happened
  const asking = useRef<AbortController | null>(null);
  useEffect(() => () => asking.current?.abort(), []);

  const search = () => {
    const controller = new AbortController();
    asking.current = controller;
    setBusy(true); setError('');
    searchWeb(places, language(), controller.signal).then(answer => { if (!controller.signal.aborted) setFound(answer); })
      .catch(e => { if (!controller.signal.aborted) setError((e as Error).message); })
      .finally(() => { if (asking.current === controller) setBusy(false); });
  };
  const cancel = () => { asking.current?.abort(); asking.current = null; setBusy(false); };
  const add = ({ url, title }: WebItem) => {
    const say = (text: string) => setAdded(old => ({ ...old, [url]: text }));
    say('busy');
    addSearch([...title.trim()].slice(0, 100).join(''), url).then(() => say('added'))
      .catch(e => { const message = (e as Error).message; say(message === serverText('this page is already in the list') ? 'there' : message); });
  };

  if (!places.length) return null;
  // The text of the AI is plain text. Only web links are shown.
  const items = found?.items.filter(item => /^https?:\/\//i.test(item.url)) ?? [];
  return <section className="ai-web">
    {busy ? <Wait text={t('Claude searches the web ...')} normal={t('Normally about 30 seconds.')} onCancel={cancel} />
      : <button type="button" className="btn soft ai-web-button" onClick={search}><Globe size={15} />{t('Search the web for building areas here')}</button>}
    <p className="tiny">{t('Only these names are sent to Anthropic:')} <bdi>{places.join(' · ')}</bdi></p>
    <p className="tiny"><b>{t('Found by AI on the web. Check every page yourself.')}</b></p>
    {error && <p className="tag warn" role="alert">{error}</p>}
    {found && <div aria-live="polite">
      <p className="tiny">{t('Searched on {time}', { time: dateTime(found.searchedAt, { dateStyle: 'medium', timeStyle: 'short' }) })}</p>
      {items.length === 0 ? <p className="note">{t('Nothing found.')}</p> : <ul className="ai-web-list enter-list">{items.map(item => { const state = added[item.url]; return <li key={item.url}>
        <a href={item.url} target="_blank" rel="noreferrer" dir="auto">{item.title}</a>
        <small><bdi>{item.place}</bdi> · {item.date ? <bdi>{raw(item.date)}</bdi> : t('Date unknown')}</small>
        <p dir="auto">{item.summary}</p>
        {state === 'added' || state === 'there' ? <span className="tag" role="status">{state === 'added' ? t('Added to the search list') : t('Already in the search list')}</span>
          : <button type="button" className="btn small" disabled={state === 'busy'} onClick={() => add(item)}><Plus size={13} />{t('Add to the search list')}</button>}
        {state && !['busy', 'added', 'there'].includes(state) && <p className="tag warn" role="alert">{state}</p>}
      </li>; })}</ul>}
    </div>}
  </section>;
}
