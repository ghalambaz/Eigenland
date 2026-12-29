import { useState } from 'react';
import { ArrowLeft, ArrowRight, Home, Users } from 'lucide-react';
import { budgetOf, buildingCost, money, type Finance, type Values } from '../lib/calc';

const TITLES = ['How many houses are you planning?', 'How many people apply for the loan?', 'Your household finances', 'Your house', 'Your estimate'];

export default function Wizard({ initial, values, onDone }: { initial: Finance; values: Values; onDone: (f: Finance) => void }) {
  const [step, setStep] = useState(0), [f, setF] = useState(initial);
  const set = (part: Partial<Finance>) => setF({ ...f, ...part });
  const budget = budgetOf(f, values), building = buildingCost(f, values), left = budget.budget - building.sum;
  const number = (label: string, value: number, save: (n: number) => void) =>
    <div className="field"><label>{label}</label><input type="number" min="0" value={value} onChange={e => save(Math.max(0, +e.target.value))} /></div>;
  return <div className="wizard-wrap"><div className="wizard">
    <div className="row" style={{ justifyContent: 'space-between' }}><div className="brand" style={{ padding: 0 }}><span className="brand-mark">e</span><span>eigenland</span></div><span className="tiny">SETUP · {step + 1} OF 5</span></div>
    <div className="progress"><span style={{ width: `${(step + 1) * 20}%` }} /></div>
    <h1>{TITLES[step]}</h1><p className="intro">You can change everything later in My settings.</p>
    {step === 0 && <>
      <div className="choice-grid three">{[1, 2, 3].map(n => <button key={n} className={`choice ${f.houses === n ? 'selected' : ''}`} onClick={() => set({ houses: n })}>
        <div className="house-illustration">{Array.from({ length: n }, (_, i) => <Home key={i} size={34} />)}</div><b>{n} {n === 1 ? 'house' : 'houses'}</b><div className="tiny">{n === 1 ? 'Only you' : 'One house per household'}</div></button>)}</div>
      <div className="choice-grid">{[true, false].map(v => <button key={String(v)} className={`choice ${f.attached === v ? 'selected' : ''}`} onClick={() => set({ attached: v })}><b>{v ? 'Attached' : 'Separate'}</b><div className="tiny">{v ? 'Houses share a wall' : 'Houses stand apart'}</div></button>)}</div></>}
    {step === 1 && <div className="choice-grid">{[1, 2].map(n => <button key={n} className={`choice ${f.applicants === n ? 'selected' : ''}`} onClick={() => set({ applicants: n })}><Users size={28} /><h3>{n} {n === 1 ? 'person' : 'people'}</h3></button>)}</div>}
    {step === 2 && <><div className="choice-grid" style={{ marginBottom: 0 }}>{f.netPerPerson.slice(0, f.applicants).map((net, i) => <div key={i}>{number(`Person ${i + 1} · net salary per month (€)`, net, n => set({ netPerPerson: f.netPerPerson.map((v, j) => j === i ? n : v) }))}</div>)}
      {number('Savings (€)', f.savings, n => set({ savings: n }))}{number('Other loan payments per month (€)', f.otherLoans, n => set({ otherLoans: n }))}</div>
      <label className="check"><input type="checkbox" checked={f.estimated} onChange={e => set({ estimated: e.target.checked })} /> I don't know the exact numbers yet: mark my results as an estimate</label></>}
    {step === 3 && <>
      <div className="field"><label>House size: {f.houseSize} m²</label><input type="range" min="80" max="200" value={f.houseSize} onChange={e => set({ houseSize: +e.target.value })} /></div>
      <div className="field"><label>Plot size for your house: {f.plotSize} m²</label><input type="range" min="150" max="1200" step="10" value={f.plotSize} onChange={e => set({ plotSize: +e.target.value })} /></div>
      <div className="choice-grid">{[false, true].map(v => <button key={String(v)} className={`choice ${f.flatRoof === v ? 'selected' : ''}`} onClick={() => set({ flatRoof: v })}>{v ? 'Flat roof' : 'Pitched roof'}</button>)}</div>
      <label className="check"><input type="checkbox" checked={f.basement} onChange={e => set({ basement: e.target.checked })} /> Basement</label>
      <label className="check"><input type="checkbox" checked={f.garage} onChange={e => set({ garage: e.target.checked })} /> Garage</label></>}
    {step === 4 && <><div className="stat-grid">
      <div className="stat"><small>Possible loan</small><strong>{money(budget.loan)}</strong></div><div className="stat"><small>Your budget (loan + savings)</small><strong>{money(budget.budget)}</strong></div>
      <div className="stat"><small>House without land</small><strong>{money(building.sum)}</strong></div><div className="stat"><small>{left >= 0 ? 'Left for land and fees' : 'Missing before land'}</small><strong>{money(Math.abs(left))}</strong></div></div>
      <p className="tiny">An estimate, not a bank offer. The map shows what is realistic in each area.</p></>}
    {(step === 2 || step === 3) && <div className="livebar"><b>Budget {money(budget.budget)}</b><span>House without land {money(building.sum)}</span></div>}
    <div className="wizard-footer"><button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</button>
      <button className="btn primary" onClick={() => step === 4 ? onDone(f) : setStep(step + 1)}>{step === 4 ? 'Show on map' : 'Next'}<ArrowRight size={15} /></button></div>
  </div></div>;
}
