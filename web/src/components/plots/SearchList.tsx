import { useEffect, useState } from 'react';
import { Check, MapPin, Minus, Plus, Trash2 } from 'lucide-react';
import { addSearch, checkSearch, deleteSearch, getAdvice, getSearches, type Advice, type SearchPage } from '../../api/client';
import { houseZone, nameOf, option, reasons } from '../../lib/advice';
import { money, type Finance, type Values } from '../../lib/calc';
import { scoreText } from '../../lib/score';
import { LAND } from '../../lib/sources';
import { date, raw, t } from '../../lib/i18n';
import { useMoveList } from '../../lib/motion';
import Skeleton from '../Skeleton';

// A look is old after this many days.
const OLD_DAYS = 7;
// Days between that day and today, counted with the local calendar.
const daysAgo = (text: string) => {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(new Date()) - day(new Date(text))) / 86400000);
};

// The places that the advisor finds best for this user.
function WhereToSearch({ finance, values, onShow }: { finance: Finance; values: Values; onShow: (point: [number, number]) => void }) {
  const [advice, setAdvice] = useState<Advice | null>(null), [error, setError] = useState('');
  const load = () => { setError(''); getAdvice({ line: [], priorities: finance.priorities, maxValues: {}, avoidFlood: true }).then(setAdvice).catch(e => setError((e as Error).message)); };
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <section className="search-part"><h2 className="section-title">{t('Where to search')}</h2>
    <p className="note">{t('The best areas for your priorities, without official flood areas. These are areas, not plots for sale.')}</p>
    {error ? <p className="tag warn" role="alert">{error} <button className="btn small" onClick={load}>{t('Try again')}</button></p>
      : !advice ? <Skeleton cards={3} />
        : !advice.places.length ? <p className="note">{t('No place with a land price found.')}</p>
          : <div className="page-grid enter-list">{advice.places.slice(0, 5).map((found, i) => {
            const o = option(found.lng, found.lat, found.place, finance.priorities), name = nameOf(o), zone = houseZone(found.place); // o = one place of the ranking
            const { good, bad } = reasons(o, finance.priorities, finance, values, advice.median);
            return <div className="tile area-card" key={`${o.lng} ${o.lat}`}>
              <div className="area-head"><span className="advice-number">{raw(i + 1)}</span><span><b><bdi>{name.title}</bdi></b><small><bdi>{name.near}</bdi></small></span></div>
              <div className="stat-grid"><div className="stat"><small>{t('Area score')}</small><strong style={{ color: o.score === null ? undefined : scoreText(o.score, 20, 80) }}>{o.score === null ? t('No data') : raw(o.score)}</strong></div>
                <div className="stat"><small>{t('Official land value')}</small><strong>{zone ? t('{value}/m²', { value: money(zone.value) }) : t('No data')}</strong></div></div>
              <ul>{good.slice(0, 2).map(line => <li key={line}><Check size={14} className="good" aria-label={t('Good:')} /><span>{line}</span></li>)}{bad.slice(0, 1).map(line => <li key={line}><Minus size={14} className="bad" aria-label={t('Not so good:')} /><span>{line}</span></li>)}</ul>
              <button className="btn" onClick={() => onShow([o.lng, o.lat])}><MapPin size={14} />{t('Show on the map')}</button></div>;
          })}</div>}
  </section>;
}

// The form "I looked today".
function Look({ url, onSaved, onCancel }: { url: string; onSaved: () => Promise<unknown>; onCancel: () => void }) {
  const [offers, setOffers] = useState(''), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    checkSearch(url, +offers, note.trim()).then(onSaved).catch(e => { setError((e as Error).message); setBusy(false); });
  };
  return <form className="look-form" onSubmit={submit}>
    <label>{t('New offers')}<input type="number" min="0" max="999" step="1" required autoFocus value={offers} onChange={e => setOffers(e.target.value)} /></label>
    <label className="grow">{t('Short note')}<input dir="auto" maxLength={500} value={note} onChange={e => setNote(e.target.value)} /></label>
    <button className="btn primary small" disabled={busy}>{t('Save')}</button><button type="button" className="btn small" onClick={onCancel}>{t('Cancel')}</button>
    {error && <p className="tag warn" role="alert">{error}</p>}</form>;
}

interface Row { url: string; name: string; id: number | null; mine: boolean; look: SearchPage | null }

// The town pages of the app and the own pages of the users, the old looks first.
function PagesToCheck({ onAdd }: { onAdd: () => void }) {
  const [saved, setSaved] = useState<SearchPage[] | null>(null), [error, setError] = useState('');
  const [open, setOpen] = useState(''), [name, setName] = useState(''), [url, setUrl] = useState(''), [busy, setBusy] = useState(false);
  const list = useMoveList<HTMLDivElement>();
  const load = () => getSearches().then(s => { setSaved(s); setError(''); });
  const show = (e: unknown) => setError((e as Error).message);
  useEffect(() => { load().catch(show); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const byUrl = new Map(saved?.map(s => [s.url, s]));
  const rows: Row[] = saved === null ? [] : [
    ...LAND.map(page => { const s = byUrl.get(page.url); return { url: page.url, name: s?.name || t(page.name), id: s?.id ?? null, mine: !!s?.mine, look: s ?? null }; }),
    ...saved.filter(s => s.name && !LAND.some(page => page.url === s.url)).map(s => ({ url: s.url, name: s.name, id: s.id, mine: s.mine, look: s })),
  ];
  const checkedAt = (row: Row) => row.look?.checkedAt ?? null;
  const due = (row: Row) => { const at = checkedAt(row); return at === null || daysAgo(at) >= OLD_DAYS; };
  // Due pages first. Inside both groups: never checked, then the oldest look.
  const time = (row: Row) => { const at = checkedAt(row); return at === null ? 0 : Date.parse(at); };
  const sorted = [...rows].sort((a, b) => +due(b) - +due(a) || time(a) - time(b));
  const done = rows.filter(row => !due(row)).length;

  const add = (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    addSearch(name.trim(), url.trim()).then(() => { setName(''); setUrl(''); return load(); }).catch(show).finally(() => setBusy(false));
  };
  const remove = (row: Row) => {
    if (!confirm(t('Delete {name}?', { name: row.name }))) return;
    setBusy(true);
    deleteSearch(row.id!).then(load).catch(show).finally(() => setBusy(false));
  };

  return <section className="search-part"><h2 className="section-title">{t('Pages to check')}</h2>
    <p className="note">{t('The app only links to these pages. It never reads them.')}</p>
    {error && <p className="tag warn" role="alert">{error}</p>}
    {saved === null ? !error && <Skeleton lines={6} /> : <>
      <div className="week"><b>{t('{n} of {total} checked this week', { n: done, total: rows.length })}</b>
        <div className="progress" role="progressbar" aria-label={t('Pages checked this week')} aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={done}><span style={{ width: `${rows.length ? done / rows.length * 100 : 0}%` }} /></div></div></>}
    <div className="move-list search-list" ref={list}>{sorted.map(row => {
      const look = row.look, at = checkedAt(row);
      return <div className={`tile search-row ${due(row) ? 'due' : ''}`} key={row.url} data-key={row.url}>
        <div className="search-head"><a href={row.url} target="_blank" rel="noreferrer" dir="auto">{row.name}</a>{due(row) && <span className="tag warn">{t('Look again')}</span>}</div>
        <p>{at === null ? t('Not checked yet') : <>{t('Last look: {date} by {name}', { date: date(at), name: look!.checkedBy ?? t('unknown') })} · <b>{t('New offers: {n}', { n: look!.offers ?? 0 })}</b></>}</p>
        {look?.note && <p dir="auto">{look.note}</p>}
        {open === row.url ? <Look url={row.url} onCancel={() => setOpen('')} onSaved={() => getSearches().then(s => { setSaved(s); setOpen(''); })} />
          : <div className="row"><button className="btn small soft" onClick={() => setOpen(row.url)}><Check size={14} />{t('I looked today')}</button>
            {at !== null && !!look!.offers && <button className="btn small primary" onClick={onAdd}><Plus size={14} />{t('Add a new plot')}</button>}
            {row.mine && <button className="btn small" disabled={busy} onClick={() => remove(row)}><Trash2 size={14} />{t('Delete')}</button>}</div>}
      </div>;
    })}</div>
    {saved !== null && <form className="tile own-page" onSubmit={add}><h3>{t('Add your own page')}</h3>
      <p>{t('For example the address of a saved search.')}</p>
      <div className="look-form"><label>{t('Name')}<input dir="auto" required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="grow">{t('Link')}<input dir="ltr" type="url" required maxLength={2000} placeholder="https://..." value={url} onChange={e => setUrl(e.target.value)} /></label>
        <button className="btn primary small" disabled={busy}><Plus size={14} />{t('Add page')}</button></div></form>}
  </section>;
}

export default function SearchList({ finance, values, onShow, onAdd }: { finance: Finance; values: Values; onShow: (point: [number, number]) => void; onAdd: () => void }) {
  return <><WhereToSearch finance={finance} values={values} onShow={onShow} /><PagesToCheck onAdd={onAdd} /></>;
}
