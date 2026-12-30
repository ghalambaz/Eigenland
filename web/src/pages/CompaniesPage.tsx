import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { deleteCompany, getCompanies, saveCompany, type Company, type CompanyInput } from '../api/client';
import { money } from '../lib/calc';
import { date, t } from '../lib/i18n';

const STATUS = ['Not contacted', 'Contacted', 'Offer received', 'Not for us', 'Chosen'];
const EMPTY: CompanyInput = { name: '', kind: 'builder', area: '', price: null, included: '', status: STATUS[0], link: '', note: '' };

export default function CompaniesPage() {
  const [all, setAll] = useState<Company[] | null>(null), [kind, setKind] = useState<'all' | 'builder' | 'bank'>('all');
  const [form, setForm] = useState<{ id?: number; data: CompanyInput } | null>(null), [error, setError] = useState('');
  const run = (job: Promise<unknown>) => job.then(() => { setError(''); return getCompanies().then(setAll); }).catch(e => setError((e as Error).message));
  useEffect(() => { run(Promise.resolve()); }, []);
  const set = (part: Partial<CompanyInput>) => form && setForm({ ...form, data: { ...form.data, ...part } });
  const text = (label: string, key: 'name' | 'area' | 'included' | 'link', hint = '', required = false) =>
    <div className="field"><label>{t(label)}<input dir={key === 'link' ? 'ltr' : 'auto'} required={required} placeholder={hint && t(hint)} value={form!.data[key]} onChange={e => set({ [key]: e.target.value })} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const data = form!.data.kind === 'bank' ? { ...form!.data, price: null } : form!.data;
    saveCompany(data, form!.id).then(() => { setForm(null); run(Promise.resolve()); }).catch(problem => setError((problem as Error).message));
  };
  const shown = all?.filter(c => kind === 'all' || c.kind === kind);

  return <div className="content">
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 17 }}><div className="row">{(['all', 'builder', 'bank'] as const).map(k =>
      <button key={k} className={`btn ${kind === k ? 'soft' : ''}`} onClick={() => setKind(k)}>{t({ all: 'All', builder: 'Builders', bank: 'Banks' }[k])}</button>)}</div>
      <button className="btn primary" onClick={() => { setError(''); setForm({ data: { ...EMPTY, kind: kind === 'bank' ? 'bank' : 'builder' } }); }}><Plus size={15} />{t('Add company')}</button></div>
    {error && <p className="tag warn">{error}</p>}
    {form && <form className="tile" style={{ marginBottom: 17 }} onSubmit={submit}><h2 className="section-title">{form.id ? t('Change company') : t('Add company')}</h2>
      <div className="row" style={{ marginTop: 12 }}>{(['builder', 'bank'] as const).map(k => <button key={k} type="button" className={`btn ${form.data.kind === k ? 'soft' : ''}`} onClick={() => set({ kind: k })}>{k === 'builder' ? t('Builder') : t('Bank')}</button>)}</div>
      <div className="page-grid">{text('Name', 'name', '', true)}{text('Area', 'area', 'Hamburg and 50 km around')}
        {form.data.kind === 'builder' && <div className="field"><label>{t('Price per m² (€)')}<input type="number" min="1" step="any" placeholder={t('empty = not known')} value={form.data.price ?? ''} onChange={e => set({ price: e.target.value === '' ? null : +e.target.value })} /></label></div>}
        {text(form.data.kind === 'builder' ? 'What is in the price?' : 'Offer', 'included', form.data.kind === 'builder' ? 'heat pump, floors, no basement' : '4.1%, 10 years, 15 months free')}
        <div className="field"><label>{t('Status')}<select value={form.data.status} onChange={e => set({ status: e.target.value })}>{STATUS.map(s => <option key={s} value={s}>{t(s)}</option>)}</select></label></div>
        {text('Website', 'link', 'https://...')}</div>
      <div className="field"><label>{t('Note')}<textarea dir="auto" value={form.data.note} onChange={e => set({ note: e.target.value })} /></label></div>
      <div className="row"><button className="btn primary">{t('Save')}</button><button type="button" className="btn" onClick={() => setForm(null)}>{t('Cancel')}</button></div></form>}
    {shown?.length === 0 && <div className="tile empty">{t('No companies yet. Add the first builder or bank.')}</div>}
    <div className="page-grid">{shown?.map(({ id, by, mine, updatedAt, ...data }) => <div className="tile" key={id}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span className="tag">{data.kind === 'builder' ? t('Builder') : t('Bank')}</span><span className={`tag ${data.status === 'Not for us' ? 'warn' : ''}`}>{t(data.status)}</span></div>
      <h3 dir="auto" style={{ marginTop: 12 }}>{data.name}</h3>{data.area && <p dir="auto">{data.area}</p>}
      {data.kind === 'builder' && <div className="stat"><small>{t('Price per m²')}</small><strong className={data.price ? '' : 'muted'}>{data.price ? money(data.price) : t('Not known')}</strong></div>}
      {data.included && <p><b>{data.kind === 'builder' ? t('Included:') : t('Offer:')}</b> <bdi>{data.included}</bdi></p>}
      {data.note && <p dir="auto" style={{ whiteSpace: 'pre-wrap' }}>{data.note}</p>}
      {data.link && <p><a href={data.link} target="_blank" rel="noreferrer">{t('Website')}</a></p>}
      <p className="tiny"><bdi>{by ?? t('Unknown')}</bdi> · {date(updatedAt)}</p>
      {mine && <div className="row"><button className="btn" onClick={() => { setError(''); setForm({ id, data }); scrollTo(0, 0); }}><Pencil size={14} />{t('Change')}</button>
        <button className="btn" onClick={() => confirm(t('Delete {name}?', { name: data.name })) && run(deleteCompany(id))}><Trash2 size={14} />{t('Delete')}</button></div>}</div>)}</div></div>;
}
