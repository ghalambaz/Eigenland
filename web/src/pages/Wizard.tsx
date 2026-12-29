import { useState } from 'react';
import { ArrowLeft, ArrowRight, Home } from 'lucide-react';
import ExtraFields from '../components/ExtraFields';
import Guide from '../components/Guide';
import { houseCount, LoanChoice, MoneyFields, OfferFields } from '../components/LoanFields';
import { budgetOf, buildingCost, money, type Finance, type Values } from '../lib/calc';

const TITLES = ['How many houses are you planning?', 'Who applies for the loan?', 'Income and savings', 'Your house', 'Your estimate'];

export default function Wizard({ initial, values, error, onDone }: { initial: Finance; values: Values; error: string; onDone: (f: Finance) => void }) {
  const [step, setStep] = useState(0), [f, setF] = useState(initial);
  const set = (part: Partial<Finance>) => setF({ ...f, ...part });
  const budget = budgetOf(f, values), building = buildingCost(f, values), left = budget.budget - building.sum;
  return <div className="wizard-wrap"><div className="wizard">
    <div className="row" style={{ justifyContent: 'space-between' }}><div className="brand" style={{ padding: 0 }}><span className="brand-mark">e</span><span>eigenland</span></div><span className="tiny">SETUP · {step + 1} OF 5</span></div>
    <div className="progress"><span style={{ width: `${(step + 1) * 20}%` }} /></div>
    <h1>{TITLES[step]}</h1><p className="intro">You can change everything later in My settings.</p>
    {step === 0 && <>
      <div className="choice-grid three">{[1, 2, 3].map(n => <button key={n} className={`choice ${f.houses === n ? 'selected' : ''}`} onClick={() => set({ houses: n, loanFamilies: Math.min(f.loanFamilies, n) })}>
        <div className="house-illustration">{Array.from({ length: n }, (_, i) => <Home key={i} size={34} />)}</div><b>{n} {n === 1 ? 'house' : 'houses'}</b><div className="tiny">{n === 1 ? 'Only you' : 'One house per family'}</div></button>)}</div>
      <Guide id="houses" about="number of houses" />
      <div className="choice-grid">{[true, false].map(v => <button key={String(v)} className={`choice ${f.attached === v ? 'selected' : ''}`} onClick={() => set({ attached: v })}><b>{v ? 'Attached' : 'Separate'}</b><div className="tiny">{v ? 'Houses share a wall' : 'Houses stand apart'}</div></button>)}</div><Guide id="type" about="attached or separate" /></>}
    {step === 1 && <LoanChoice finance={f} onChange={set} />}
    {step === 2 && <><MoneyFields finance={f} onChange={set} /><Guide id="money" about="savings" />
      <OfferFields finance={f} values={values} onChange={set} />
      <label className="check"><input type="checkbox" checked={f.estimated} onChange={e => set({ estimated: e.target.checked })} /> I don't know the exact numbers yet: mark my results as an estimate</label></>}
    {step === 3 && <>
      <div className="field"><label>House size{f.loanFamilies > 1 && ' (each)'}: {f.houseSize} m²</label><input type="range" min="80" max="200" value={f.houseSize} onChange={e => set({ houseSize: +e.target.value })} /></div><Guide id="houseSize" about="house size" />
      <div className="field"><label>Plot size for {f.loanFamilies > 1 ? 'each' : 'your'} house: {f.plotSize} m²</label><input type="range" min="150" max="1200" step="10" value={f.plotSize} onChange={e => set({ plotSize: +e.target.value })} /></div><Guide id="plotSize" about="plot size" />
      <div className="choice-grid">{[false, true].map(v => <button key={String(v)} className={`choice ${f.flatRoof === v ? 'selected' : ''}`} onClick={() => set({ flatRoof: v })}>{v ? 'Flat roof' : 'Pitched roof'}</button>)}</div><Guide id="roof" about="roof" />
      <label className="check"><input type="checkbox" checked={f.basement} onChange={e => set({ basement: e.target.checked })} /> Basement</label><Guide id="basement" about="basement" />
      <label className="check"><input type="checkbox" checked={f.garage} onChange={e => set({ garage: e.target.checked })} /> Garage</label><Guide id="garage" about="garage" />
      <ExtraFields finance={f} values={values} onChange={set} /></>}
    {step === 4 && <><div className="stat-grid">
      <div className="stat"><small>{budget.hasOffer ? 'Loan from your bank offer' : 'Possible loan (rule)'}</small><strong>{money(budget.loan)}</strong></div><div className="stat"><small>Budget (loan + savings)</small><strong>{money(budget.budget)}</strong></div>
      <div className="stat"><small>Building {houseCount(f.loanFamilies)}, without land</small><strong>{money(building.sum)}</strong></div><div className="stat"><small>{left >= 0 ? 'Left for land and fees' : 'Missing before land'}</small><strong>{money(Math.abs(left))}</strong></div></div>
      <p className="tiny">An estimate, not a bank offer. The map shows what is realistic in each area.</p></>}
    {(step === 2 || step === 3) && <div className="livebar"><b>Budget {money(budget.budget)}</b><span>Building {houseCount(f.loanFamilies)}, without land: {money(building.sum)}</span></div>}
    {error && <p className="tag warn">{error}</p>}
    <div className="wizard-footer"><button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}><ArrowLeft size={15} />Back</button>
      <button className="btn primary" onClick={() => step === 4 ? onDone(f) : setStep(step + 1)}>{step === 4 ? 'Show on map' : 'Next'}<ArrowRight size={15} /></button></div>
  </div></div>;
}
