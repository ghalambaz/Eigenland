import { useState } from 'react';
import AreaEditor from '../components/AreaEditor';
import UserList from '../components/UserList';
import { collectNow, saveValues, type AppState, type Districts, type Login } from '../api/client';
import { SH_MAP } from './MapPage';
import { dateTime, num, raw, serverText, t } from '../lib/i18n';
import { BROKER_PERCENT, feePercent, NOTARY_PERCENT, PURCHASE_TAX, type Values } from '../lib/calc';

const FIELDS: [keyof Values, string][] = [
  ['interest', 'Bank interest today (% per year)'], ['repayment', 'Repayment (% per year)'], ['maxPaymentPercent', 'Highest payment (% of net salary)'],
  ['oldInterest', 'Bank interest of an old offer (% per year)'], ['governmentLoan', 'KfW part of the loan (€)'], ['governmentInterest', 'KfW interest (% per year)'],
  ['freeMonths', 'Months without repayment while building'],
  ['buildingAttached', 'Attached house (€ per m²)'], ['buildingSeparate', 'Separate house (€ per m²)'], ['sideCostsPercent', 'Side costs (% of house)'],
  ['basement', 'Basement (€)'], ['garage', 'Garage (€)'], ['plantedFlatRoof', 'Planted flat roof (€)'],
  ['heatPump', 'Heat pump (€)'], ['solar', 'Solar, 10 kWp without battery (€)'], ['workshop', 'Workshop building (€)'],
  ['outsideWork', 'Outside work (€)'], ['landMarketFactor', 'Real price ÷ official land value'],
];
const time = (text: string | null) => text ? dateTime(text, { dateStyle: 'medium', timeStyle: 'short' }) : t('never');

export default function AdminPage({ login, onLogin, state, districts, values, onState }: { login: Login; onLogin: (login: Login) => void; state: AppState; districts: Districts; values: Values; onState: (s?: AppState) => void }) {
  const [tab, setTab] = useState('Areas'), [form, setForm] = useState(values), [message, setMessage] = useState('');
  return <div className="content">
    <div className="row" style={{ marginBottom: 17 }}>{['Areas', 'Data sources', 'General values', 'Users'].map(name => <button key={name} className={`btn ${tab === name ? 'soft' : ''}`} onClick={() => { setTab(name); setMessage(''); setForm(values); }}>{t(name)}</button>)}</div>
    {tab === 'Users' && <UserList login={login} onLogin={onLogin} />}
    {tab === 'Areas' && <AreaEditor state={state} districts={districts} onSaved={onState} />}
    {tab === 'Data sources' && <div className="tile"><h2 className="section-title">{t('Data sources')}</h2>
      <p>{t('The app collects again once a month, and directly after you change the area.')}</p>
      {state.sources.map(s => <div className="source-row" key={s.key}><div><b>{t(s.title)}</b><div className="tiny">{s.inArea ? t('{n} saved · last good run: {time}', { n: num(s.zones), time: time(s.lastOk) }) : t('Not used: outside the collection area')}</div>
        {s.message && <div className="tiny" style={{ color: s.status === 'failed' ? '#b74e45' : undefined, overflowWrap: 'anywhere' }}><bdi>{serverText(s.message)}</bdi></div>}</div>
        <span className={`tag ${s.status === 'failed' ? 'warn' : ''}`}>{t({ none: 'No data', running: 'Running', ok: 'OK', failed: 'Failed' }[s.status])}</span>
        <button className="btn" disabled={!s.inArea || s.status === 'running'} onClick={() => collectNow(s.key).then(() => setTimeout(() => onState(), 300)).catch(e => setMessage(e.message))}>{t('Collect now')}</button></div>)}
      {state.missingStates.map(name => <div className="source-row" key={name}><div><b>{t('Land values {state}', { state: name })}</b><div className="tiny">{name === 'Schleswig-Holstein'
        ? <>{t('Not allowed to copy: it needs a written OK of the local expert committee (Gutachterausschuss).')} <a href={SH_MAP} target="_blank" rel="noreferrer">{t('Official map')}</a></>
        : t('Inside the area, but this state needs its own adapter')}</div></div><span className="tag warn">{name === 'Schleswig-Holstein' ? t('Not allowed') : t('Not built yet')}</span></div>)}</div>}
    {tab === 'General values' && <div className="tile"><h2 className="section-title">{t('General values')}</h2><p>{t('All calculations use these numbers. The start values are examples; replace them when you have real offers.')}</p>
      <div className="page-grid">{FIELDS.map(([key, label]) => <div className="field" key={key}><label htmlFor={key}>{t(label)}</label><input id={key} type="number" step="any" min="0" value={form[key]} onChange={e => setForm({ ...form, [key]: +e.target.value })} /></div>)}</div>
      <button className="btn primary" onClick={() => saveValues(form).then(s => { onState(s); setMessage('Saved'); }).catch(e => setMessage(e.message))}>{t('Save')}</button>
      <h3 style={{ marginTop: 24 }}>{t('Buying fees by state')}</h3><p>{t('Purchase tax + {notary}% notary and land register + {broker}% broker', { notary: NOTARY_PERCENT, broker: BROKER_PERCENT })}</p>
      <div className="fee-list">{Object.keys(PURCHASE_TAX).map(s => <span key={s}><bdi>{s}</bdi> <b>{t('{n}%', { n: raw(feePercent(s).toFixed(2)) })}</b></span>)}</div></div>}
    {message && <p className="tag">{t(message)}</p>}
  </div>;
}
