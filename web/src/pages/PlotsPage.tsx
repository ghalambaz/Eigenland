import { useEffect, useState } from 'react';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { deletePlot, getPlots, savePlot, votePlot, type Plot, type PlotInput, type Vote } from '../api/client';
import { FLOOD } from '../components/NearBy';
import { budgetOf, buildingCost, feePercent, money, PURCHASE_TAX, type Finance, type Values } from '../lib/calc';
import { areaScore, scoreText } from '../lib/score';

const VOTES: [Vote, string][] = [['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']];
type Form = { id?: number; address: string; price: string; size: string; link: string; note: string; point: [number, number] | null };

// Plots that you or the others found. start = a place that was chosen on the map.
export default function PlotsPage({ user, finance, values, start, onStartUsed, onShow }: {
  user: string; finance: Finance; values: Values; start: { id?: number; point: [number, number] } | null; onStartUsed: () => void; onShow: (point: [number, number] | null, id?: number) => void;
}) {
  const [plots, setPlots] = useState<Plot[] | null>(null), [form, setForm] = useState<Form | null>(null), [error, setError] = useState('');
  const load = () => getPlots().then(p => { setPlots(p); setError(''); return p; });
  const show = (e: unknown) => setError((e as Error).message);
  const edit = (p: Plot, point = p.lng !== null && p.lat !== null ? [p.lng, p.lat] as [number, number] : null) =>
    setForm({ id: p.id, address: p.address, price: String(p.price), size: String(p.size), link: p.link, note: p.note, point });
  useEffect(() => { load().then(all => {
    if (!start) return;
    const old = all.find(p => p.id === start.id);
    if (old) edit(old, start.point); else setForm({ address: '', price: '', size: '', link: '', note: '', point: start.point });
    onStartUsed();
  }).catch(show); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const field = (label: string, key: 'address' | 'price' | 'size' | 'link', type = 'text', hint = '') =>
    <div className="field"><label>{label}<input dir="auto" type={type} min="1" step="any" required={key !== 'link'} placeholder={hint} value={form![key]} onChange={e => setForm({ ...form!, [key]: e.target.value })} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const { id, point, price, size, ...text } = form!;
    const data: PlotInput = { ...text, price: +price, size: +size, lng: point?.[0] ?? null, lat: point?.[1] ?? null };
    savePlot(data, id).then(() => { setForm(null); return load(); }).catch(show);
  };
  const budget = budgetOf(finance, values).budget, building = buildingCost(finance, values).sum;

  return <div className="content">
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 17 }}><h2 className="section-title">Plots of all users</h2><div className="row">
      <button className="btn" onClick={() => onShow(null)}><MapPin size={15} />Choose on the map</button>
      <button className="btn primary" onClick={() => setForm({ address: '', price: '', size: '', link: '', note: '', point: null })}><Plus size={15} />Add plot</button></div></div>
    {error && <p className="tag warn">{error}</p>}
    {form && <form className="tile" style={{ marginBottom: 17 }} onSubmit={submit}><h2 className="section-title">{form.id ? 'Change plot' : 'Add plot'}</h2>
      <div className="page-grid">{field('Address', 'address', 'text', 'Musterweg 12, Rahlstedt')}{field('Asking price (€)', 'price', 'number')}{field('Size (m²)', 'size', 'number')}</div>
      {field('Link', 'link', 'url', 'https://...')}
      <div className="field"><label>Note<textarea dir="auto" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></label></div>
      <p className="note">{form.point ? `Place on the map: ${form.point[1].toFixed(4)}, ${form.point[0].toFixed(4)}` : 'No place yet. Without it the app cannot show land value, area score and flood risk. You can save now and choose the place later with "Set place".'}</p>
      <div className="row"><button className="btn primary">Save</button><button type="button" className="btn" onClick={() => setForm(null)}>Cancel</button></div></form>}
    {plots?.length === 0 && !form && <div className="tile empty">No plots yet. Add the first one, or click a place on the map and choose "Add a plot here".</div>}
    <div className="page-grid">{plots?.map(p => {
      const perMetre = p.price / p.size, difference = p.landValue ? Math.round((perMetre / p.landValue - 1) * 100) : null;
      const fee = p.state && p.state in PURCHASE_TAX ? feePercent(p.state) : null;
      const total = fee === null ? null : p.price * finance.loanFamilies / finance.houses * (1 + fee / 100) + building;
      const score = areaScore(p.score, finance.weights), worst = (['legal', 'planned', 'risk'] as const).find(kind => p.flood.includes(kind));
      const point: [number, number] | null = p.lng !== null && p.lat !== null ? [p.lng, p.lat] : null;
      return <div className="tile" key={p.id}><h3 dir="auto">{p.address}</h3>
        {worst && <p className="tag warn" style={{ display: 'block', color: '#b74e45', lineHeight: 1.5 }}>{FLOOD[worst]}</p>}
        <div className="stat-grid"><div className="stat"><small>Asking price</small><strong>{money(p.price)}</strong></div><div className="stat"><small>Size</small><strong>{p.size.toLocaleString('en-US')} m²</strong></div>
          <div className="stat"><small>Price per m²</small><strong>{money(perMetre)}</strong></div><div className="stat"><small>Area score</small><strong className={score === null ? 'muted' : ''} style={score === null ? undefined : { color: scoreText(score, 20, 80) }}>{score ?? 'No data'}</strong></div></div>
        <p>{difference === null ? point ? 'No official land value for this place.' : 'Choose the place on the map to see the official land value.'
          : <>Official land value: {money(p.landValue!)}/m². The asking price is <b>{difference === 0 ? 'the same' : `${Math.abs(difference)}% ${difference > 0 ? 'higher' : 'lower'}`}</b>.</>}</p>
        {total !== null && <p><b>Your total: {money(total)}</b><br />{finance.loanFamilies} of {finance.houses} houses on this plot, with fees and building. {total <= budget ? 'Fits your budget.' : `${money(total - budget)} missing.`}</p>}
        {p.note && <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{p.note}</p>}{p.link && <p><a href={p.link} target="_blank" rel="noreferrer">Open the offer</a></p>}
        <div className="row">{VOTES.map(([vote, label]) => <button key={vote} className={`btn ${p.votes[user] === vote ? 'soft' : ''}`} aria-pressed={p.votes[user] === vote} onClick={() => votePlot(p.id, vote).then(load).catch(show)}>{label}</button>)}</div>
        {Object.keys(p.votes).length > 0 && <p className="tiny" style={{ marginTop: 9 }}>{Object.entries(p.votes).map(([name, vote]) => `${name}: ${vote}`).join(' · ')}</p>}
        <p className="tiny">Added by {p.by ?? 'unknown'} · {new Date(p.createdAt).toLocaleDateString('en-GB')}</p>
        <div className="row">{point && <button className="btn" onClick={() => onShow(point)}><MapPin size={14} />Map</button>}
          {p.mine && <><button className="btn" onClick={() => onShow(null, p.id)}><MapPin size={14} />Set place</button><button className="btn" onClick={() => { edit(p); scrollTo(0, 0); }}><Pencil size={14} />Change</button>
            <button className="btn" onClick={() => confirm(`Delete ${p.address}?`) && deletePlot(p.id).then(load).catch(show)}><Trash2 size={14} />Delete</button></>}</div></div>;
    })}</div></div>;
}
