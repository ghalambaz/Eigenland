import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { deleteCompany, saveCompany, type Company, type CompanyInput, type Section } from '../../api/client';
import { money } from '../../lib/calc';
import { date, t } from '../../lib/i18n';
import { tx } from './shared';

const STATUS = ['Not contacted', 'Contacted', 'Offer received', 'Not for us', 'Chosen'];
const EMPTY: CompanyInput = { name: '', kind: 'prefab', area: '', price: null, included: '', status: STATUS[0], link: '', note: '' };
const OLD: Record<string, string> = { builder: 'Builder', bank: 'Bank' }; // kinds of old entries
const BUILDS = ['builder', 'prefab', 'solid']; // only these have a price per m²

// Our own list of companies, with status and notes.
export default function OurList({ all, sections, run, onError }: { all: Company[] | null; sections: Section[]; run: (job: Promise<unknown>) => Promise<unknown>; onError: (message: string) => void }) {
  const [picked, setKind] = useState('all');
  const [form, setForm] = useState<{ id?: number; data: CompanyInput; old: string } | null>(null); // old = the kind before the change
  const set = (part: Partial<CompanyInput>) => form && setForm({ ...form, data: { ...form.data, ...part } });
  const text = (label: string, key: 'name' | 'area' | 'included' | 'link', hint = '', required = false) =>
    <div className="field"><label>{t(label)}<input dir={key === 'link' ? 'ltr' : 'auto'} required={required} placeholder={hint && t(hint)} value={form!.data[key]} onChange={e => set({ [key]: e.target.value })} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = BUILDS.includes(form!.data.kind) ? form!.data : { ...form!.data, price: null };
    saveCompany(data, form!.id).then(() => { setForm(null); run(Promise.resolve()); }).catch(problem => onError((problem as Error).message));
  };
  const titleOf = (kind: string) => { const section = sections.find(s => s.id === kind); return section ? tx(section.title) : t(OLD[kind] ?? kind); };
  const kinds = [...new Set(all?.map(c => c.kind))];
  const kind = kinds.includes(picked) ? picked : 'all';
  const shown = all?.filter(c => kind === 'all' || c.kind === kind);
  const builds = !!form && BUILDS.includes(form.data.kind);

  return <>
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 17 }}><div className="row">{['all', ...kinds].map(k =>
      <button key={k} className={`btn ${kind === k ? 'soft' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{k === 'all' ? t('All') : titleOf(k)}</button>)}</div>
      <button className="btn primary" onClick={() => { onError(''); setForm({ data: { ...EMPTY, kind: kind === 'all' ? EMPTY.kind : kind }, old: '' }); }}><Plus size={15} />{t('Add company')}</button></div>
    {form && <form className="tile" style={{ marginBottom: 17 }} onSubmit={submit}><h2 className="section-title">{form.id ? t('Change company') : t('Add company')}</h2>
      <div className="field"><label>{t('Section')}<select value={form.data.kind} onChange={e => set({ kind: e.target.value })}>
        {OLD[form.old] && <option value={form.old}>{t(OLD[form.old])}</option>}{sections.map(s => <option key={s.id} value={s.id}>{tx(s.title)}</option>)}</select></label></div>
      <div className="page-grid">{text('Name', 'name', '', true)}{text('Area', 'area', 'Hamburg and 50 km around')}
        {builds && <div className="field"><label>{t('Price per m² (€)')}<input type="number" min="1" step="any" placeholder={t('empty = not known')} value={form.data.price ?? ''} onChange={e => set({ price: e.target.value === '' ? null : +e.target.value })} /></label></div>}
        {text(builds ? 'What is in the price?' : 'Offer', 'included', builds ? 'heat pump, floors, no basement' : '4.1%, 10 years, 15 months free')}
        <div className="field"><label>{t('Status')}<select value={form.data.status} onChange={e => set({ status: e.target.value })}>{STATUS.map(s => <option key={s} value={s}>{t(s)}</option>)}</select></label></div>
        {text('Website', 'link', 'https://...')}</div>
      <div className="field"><label>{t('Note')}<textarea dir="auto" value={form.data.note} onChange={e => set({ note: e.target.value })} /></label></div>
      <div className="row"><button className="btn primary">{t('Save')}</button><button type="button" className="btn" onClick={() => setForm(null)}>{t('Cancel')}</button></div></form>}
    {shown?.length === 0 && <div className="tile empty">{t('No companies yet. Add the first builder or bank.')}</div>}
    <div className="page-grid">{shown?.map(({ id, by, mine, updatedAt, ...data }) => <div className="tile" key={id}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="tag">{titleOf(data.kind)}</span><span className={`tag ${data.status === 'Not for us' ? 'warn' : ''}`}>{t(data.status)}</span></div>
      <h3 dir="auto" style={{ marginTop: 12 }}>{data.name}</h3>{data.area && <p dir="auto">{data.area}</p>}
      {BUILDS.includes(data.kind) && <div className="stat"><small>{t('Price per m²')}</small><strong className={data.price ? '' : 'muted'}>{data.price ? money(data.price) : t('Not known')}</strong></div>}
      {data.included && <p><b>{BUILDS.includes(data.kind) ? t('Included:') : t('Offer:')}</b> <bdi>{data.included}</bdi></p>}
      {data.note && <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{data.note}</p>}
      {data.link && <p><a href={data.link} target="_blank" rel="noreferrer">{t('Website')}</a></p>}
      <p className="tiny"><bdi>{by ?? t('Unknown')}</bdi> · {date(updatedAt)}</p>
      {mine && <div className="row"><button className="btn" onClick={() => { onError(''); setForm({ id, data, old: data.kind }); scrollTo(0, 0); }}><Pencil size={14} />{t('Change')}</button>
        <button className="btn" onClick={() => confirm(t('Delete {name}?', { name: data.name })) && run(deleteCompany(id))}><Trash2 size={14} />{t('Delete')}</button></div>}</div>)}</div>
  </>;
}
