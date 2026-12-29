import { useState } from 'react';
import AreaEditor from '../components/AreaEditor';
import UserList from '../components/UserList';
import { collectNow, saveValues, type AppState, type Districts, type Login } from '../api/client';
import { SH_MAP } from './MapPage';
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
const time = (text: string | null) => text ? new Date(text).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never';

export default function AdminPage({ login, onLogin, state, districts, values, onState }: { login: Login; onLogin: (login: Login) => void; state: AppState; districts: Districts; values: Values; onState: (s?: AppState) => void }) {
  const [tab, setTab] = useState('Areas'), [form, setForm] = useState(values), [message, setMessage] = useState('');
  return <div className="content">
    <div className="row" style={{ marginBottom: 17 }}>{['Areas', 'Data sources', 'General values', 'Users'].map(t => <button key={t} className={`btn ${tab === t ? 'soft' : ''}`} onClick={() => { setTab(t); setMessage(''); setForm(values); }}>{t}</button>)}</div>
    {tab === 'Users' && <UserList login={login} onLogin={onLogin} />}
    {tab === 'Areas' && <AreaEditor state={state} districts={districts} onSaved={onState} />}
    {tab === 'Data sources' && <div className="tile"><h2 className="section-title">Data sources</h2>
      <p>The app collects again once a month, and directly after you change the area.</p>
      {state.sources.map(s => <div className="source-row" key={s.key}><div><b>{s.title}</b><div className="tiny">{s.inArea ? `${s.zones.toLocaleString('en-US')} saved · last good run: ${time(s.lastOk)}` : 'Not used: outside the collection area'}</div>
        {s.message && <div className="tiny" style={{ color: s.status === 'failed' ? '#b74e45' : undefined, overflowWrap: 'anywhere' }}>{s.message}</div>}</div>
        <span className={`tag ${s.status === 'failed' ? 'warn' : ''}`}>{{ none: 'No data', running: 'Running', ok: 'OK', failed: 'Failed' }[s.status]}</span>
        <button className="btn" disabled={!s.inArea || s.status === 'running'} onClick={() => collectNow(s.key).then(() => setTimeout(() => onState(), 300)).catch(e => setMessage(e.message))}>Collect now</button></div>)}
      {state.missingStates.map(name => <div className="source-row" key={name}><div><b>Land values {name}</b><div className="tiny">{name === 'Schleswig-Holstein'
        ? <>Not allowed to copy: it needs a written OK of the local expert committee (Gutachterausschuss). <a href={SH_MAP} target="_blank" rel="noreferrer">Official map</a></>
        : 'Inside the area, but this state needs its own adapter'}</div></div><span className="tag warn">{name === 'Schleswig-Holstein' ? 'Not allowed' : 'Not built yet'}</span></div>)}</div>}
    {tab === 'General values' && <div className="tile"><h2 className="section-title">General values</h2><p>All calculations use these numbers. The start values are examples; replace them when you have real offers.</p>
      <div className="page-grid">{FIELDS.map(([key, label]) => <div className="field" key={key}><label htmlFor={key}>{label}</label><input id={key} type="number" step="any" min="0" value={form[key]} onChange={e => setForm({ ...form, [key]: +e.target.value })} /></div>)}</div>
      <button className="btn primary" onClick={() => saveValues(form).then(s => { onState(s); setMessage('Saved'); }).catch(e => setMessage(e.message))}>Save</button>
      <h3 style={{ marginTop: 24 }}>Buying fees by state</h3><p>Purchase tax + {NOTARY_PERCENT}% notary and land register + {BROKER_PERCENT}% broker</p>
      <div className="fee-list">{Object.keys(PURCHASE_TAX).map(s => <span key={s}>{s} <b>{feePercent(s).toFixed(2)}%</b></span>)}</div></div>}
    {message && <p className="tag">{message}</p>}
  </div>;
}
