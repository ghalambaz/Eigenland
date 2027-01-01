import { useEffect, useState } from 'react';
import { MapPin, Plus } from 'lucide-react';
import { getPlots, savePlot, type Plot, type PlotInput, type PlotStatus, type Source } from '../api/client';
import Compare from '../components/plots/Compare';
import PlotCard from '../components/plots/PlotCard';
import SearchList from '../components/plots/SearchList';
import { STATUSES } from '../components/plots/shared';
import Skeleton from '../components/Skeleton';
import Sliding from '../components/Sliding';
import type { Finance, Values } from '../lib/calc';
import { toTop, useMoveList } from '../lib/motion';
import { raw, rich, t } from '../lib/i18n';

const TABS = [['plots', 'Our plots'], ['search', 'Search list'], ['compare', 'Compare']] as const;
type Tab = typeof TABS[number][0];
type Form = { id?: number; address: string; price: string; size: string; link: string; note: string; point: [number, number] | null };
const blank = (point: [number, number] | null = null): Form => ({ address: '', price: '', size: '', link: '', note: '', point });

// Plots that you or the others found. start = a place that was chosen on the map.
export default function PlotsPage({ user, finance, values, sources, start, onStartUsed, onShow }: {
  user: string; finance: Finance; values: Values; sources: Source[]; start: { id?: number; point: [number, number] } | null; onStartUsed: () => void; onShow: (point: [number, number] | null, id?: number) => void;
}) {
  const [plots, setPlots] = useState<Plot[] | null>(null), [form, setForm] = useState<Form | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  // A tab stays in memory after the first visit, so it does not ask the server again.
  const [tab, setTab] = useState<Tab>('plots'), [visited, setVisited] = useState<Tab[]>(['plots']);
  const [filter, setFilter] = useState<PlotStatus | 'all'>('all');
  const list = useMoveList<HTMLDivElement>();
  const load = () => getPlots().then(p => { setPlots(p); setError(''); return p; });
  const show = (e: unknown) => setError((e as Error).message);
  const go = (next: Tab) => { setTab(next); setVisited(v => v.includes(next) ? v : [...v, next]); };
  const edit = (p: Plot, point = p.lng !== null && p.lat !== null ? [p.lng, p.lat] as [number, number] : null) =>
    setForm({ id: p.id, address: p.address, price: String(p.price), size: String(p.size), link: p.link, note: p.note, point });
  useEffect(() => { load().then(all => {
    if (!start) return;
    const old = all.find(p => p.id === start.id);
    if (old) edit(old, start.point); else setForm(blank(start.point));
    onStartUsed();
  }).catch(show); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const field = (label: string, key: 'address' | 'price' | 'size' | 'link', type = 'text', hint = '') =>
    <div className="field"><label>{t(label)}<input dir={key === 'link' ? 'ltr' : 'auto'} type={type} min="1" step="any" required={key !== 'link'} placeholder={hint} value={form![key]} onChange={e => setForm({ ...form!, [key]: e.target.value })} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    const { id, point, price, size, ...text } = form!;
    const data: PlotInput = { ...text, price: +price, size: +size, lng: point?.[0] ?? null, lat: point?.[1] ?? null };
    savePlot(data, id).then(() => { setForm(null); return load(); }).catch(show).finally(() => setBusy(false));
  };
  // Rejected plots go to the end.
  const sorted = [...plots ?? []].sort((a, b) => +(a.status === 'rejected') - +(b.status === 'rejected'));
  const shown = sorted.filter(p => filter === 'all' || p.status === filter);
  const count = (status: PlotStatus) => sorted.filter(p => p.status === status).length;

  return <div className="content">
    <Sliding className="tabs" role="tablist" aria-label={t('Plots')}>{TABS.map(([id, name]) =>
      <button key={id} id={`tab-${id}`} role="tab" aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => go(id)}>{t(name)}</button>)}</Sliding>
    {error && <p className="tag warn" role="alert">{error}</p>}

    <div className="tab-panel" id="panel-plots" role="tabpanel" aria-labelledby="tab-plots" hidden={tab !== 'plots'}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 17 }}><h2 className="section-title">{t('Plots of all users')}</h2><div className="row">
        <button className="btn" onClick={() => onShow(null)}><MapPin size={15} />{t('Choose on the map')}</button>
        <button className="btn primary" onClick={() => setForm(blank())}><Plus size={15} />{t('Add plot')}</button></div></div>
      {form && <form className="tile plot-form" style={{ marginBottom: 17 }} onSubmit={submit}><h2 className="section-title">{form.id ? t('Change plot') : t('Add plot')}</h2>
        <div className="page-grid">{field('Address', 'address', 'text', 'Musterweg 12, Rahlstedt')}{field('Asking price (€)', 'price', 'number')}{field('Size (m²)', 'size', 'number')}</div>
        {field('Link', 'link', 'url', 'https://...')}
        <div className="field"><label>{t('Note')}<textarea dir="auto" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label></div>
        <p className="note">{form.point ? rich('Place on the map: {point}', { point: <bdi dir="ltr">{form.point[1].toFixed(4)}, {form.point[0].toFixed(4)}</bdi> }) : t('No place yet. Without it the app cannot show land value, area score and flood risk. You can save now and choose the place later with "Set place".')}</p>
        <div className="row"><button className="btn primary" disabled={busy}>{t('Save')}</button><button type="button" className="btn" onClick={() => setForm(null)}>{t('Cancel')}</button></div></form>}
      {plots === null && !error && <Skeleton cards={3} lines={6} />}
      {!!plots?.length && <div className="row filter" role="group" aria-label={t('Show by status')}>{([['all', 'All'], ...STATUSES] as const).map(([status, name]) =>
        <button key={status} className={`btn small ${filter === status ? 'soft' : ''}`} aria-pressed={filter === status} onClick={() => setFilter(status)}>{t(name)} <span>{raw(status === 'all' ? sorted.length : count(status))}</span></button>)}</div>}
      {plots?.length === 0 && !form && <div className="tile empty">{t('No plots yet. Add the first one, or click a place on the map and choose "Add a plot here".')}</div>}
      {!!plots?.length && !shown.length && <p className="note">{t('No plot with this status.')}</p>}
      <div className="page-grid move-list" ref={list}>{shown.map(p => <PlotCard key={p.id} plot={p} user={user} finance={finance} values={values} onChanged={load} onShow={onShow} onEdit={() => { edit(p); toTop(); }} />)}</div>
    </div>
    {visited.includes('search') && <div className="tab-panel" id="panel-search" role="tabpanel" aria-labelledby="tab-search" hidden={tab !== 'search'}>
      <SearchList finance={finance} values={values} onShow={onShow} onAdd={() => { setForm(old => old ?? blank()); go('plots'); toTop(); }} /></div>}
    {visited.includes('compare') && <div className="tab-panel" id="panel-compare" role="tabpanel" aria-labelledby="tab-compare" hidden={tab !== 'compare'}>
      {plots === null ? !error && <Skeleton lines={6} /> : <Compare plots={sorted} finance={finance} values={values} sources={sources} />}</div>}
  </div>;
}
