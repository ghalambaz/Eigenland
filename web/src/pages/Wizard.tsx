import { useState } from 'react';
import { ArrowLeft, ArrowRight, Home } from 'lucide-react';
import ExtraFields from '../components/ExtraFields';
import Guide from '../components/Guide';
import LanguageChoice from '../components/LanguageChoice';
import { houseCount, LoanChoice, MoneyFields, OfferFields } from '../components/LoanFields';
import { budgetOf, buildingCost, money, type Finance, type Values } from '../lib/calc';
import { t, type Language } from '../lib/i18n';

const TITLES = ['How many houses are you planning?', 'Who applies for the loan?', 'Income and savings', 'Your house', 'Your estimate'];

export default function Wizard({ initial, values, error, onDone, onLanguage }: { initial: Finance; values: Values; error: string; onDone: (f: Finance) => void; onLanguage: (l: Language) => void }) {
  const [step, setStep] = useState(0), [f, setF] = useState(initial);
  const set = (part: Partial<Finance>) => setF({ ...f, ...part });
  const [slide, setSlide] = useState(''); // from which side the new step comes; empty at the start
  const go = (next: number) => { setSlide(next > step ? 'step-next' : 'step-back'); setStep(next); };
  const budget = budgetOf(f, values), building = buildingCost(f, values), left = budget.budget - building.sum;
  return <div className="wizard-wrap"><div className="wizard">
    <div className="row" style={{ justifyContent: 'space-between' }}><div className="brand" dir="ltr" style={{ padding: 0 }}><span className="brand-mark">e</span><span>eigenland</span></div><span className="tiny">{t('SETUP · {n} OF 5', { n: step + 1 })}</span></div>
    <div className="progress"><span style={{ width: `${(step + 1) * 20}%` }} /></div>
    <div key={step} className={slide}>
    <h1>{t(TITLES[step])}</h1><p className="intro">{t('You can change everything later in My settings.')}</p>
    {step === 0 && <>
      <div style={{ marginTop: 14 }}><LanguageChoice onChange={onLanguage} /></div>
      <div className="choice-grid three">{[1, 2, 3].map(n => <button key={n} className={`choice ${f.houses === n ? 'selected' : ''}`} onClick={() => set({ houses: n, loanFamilies: Math.min(f.loanFamilies, n) })}>
        <div className="house-illustration">{Array.from({ length: n }, (_, i) => <Home key={i} size={34} />)}</div><b>{n === 1 ? t('1 house') : t('{n} houses', { n })}</b><div className="tiny">{n === 1 ? t('Only you') : t('One house per family')}</div></button>)}</div>
      <Guide id="houses" about="number of houses" />
      <div className="choice-grid">{[true, false].map(v => <button key={String(v)} className={`choice ${f.attached === v ? 'selected' : ''}`} onClick={() => set({ attached: v })}><b>{v ? t('Attached') : t('Separate')}</b><div className="tiny">{v ? t('Houses share a wall') : t('Houses stand apart')}</div></button>)}</div><Guide id="type" about="attached or separate" /></>}
    {step === 1 && <LoanChoice finance={f} onChange={set} />}
    {step === 2 && <><MoneyFields finance={f} onChange={set} /><Guide id="money" about="savings" />
      <OfferFields finance={f} values={values} onChange={set} />
      <label className="check"><input type="checkbox" checked={f.estimated} onChange={e => set({ estimated: e.target.checked })} /> {t("I don't know the exact numbers yet: mark my results as an estimate")}</label></>}
    {step === 3 && <>
      <div className="field"><label>{f.loanFamilies > 1 ? t('House size (each): {n} m²', { n: f.houseSize }) : t('House size: {n} m²', { n: f.houseSize })}</label><input type="range" min="80" max="200" value={f.houseSize} onChange={e => set({ houseSize: +e.target.value })} /></div><Guide id="houseSize" about="house size" />
      <div className="field"><label>{f.loanFamilies > 1 ? t('Plot size for each house: {n} m²', { n: f.plotSize }) : t('Plot size for your house: {n} m²', { n: f.plotSize })}</label><input type="range" min="150" max="1200" step="10" value={f.plotSize} onChange={e => set({ plotSize: +e.target.value })} /></div><Guide id="plotSize" about="plot size" />
      <div className="choice-grid">{[false, true].map(v => <button key={String(v)} className={`choice ${f.flatRoof === v ? 'selected' : ''}`} onClick={() => set({ flatRoof: v })}>{v ? t('Flat roof') : t('Pitched roof')}</button>)}</div><Guide id="roof" about="roof" />
      <label className="check"><input type="checkbox" checked={f.basement} onChange={e => set({ basement: e.target.checked })} /> {t('Basement')}</label><Guide id="basement" about="basement" />
      <label className="check"><input type="checkbox" checked={f.garage} onChange={e => set({ garage: e.target.checked })} /> {t('Garage')}</label><Guide id="garage" about="garage" />
      <ExtraFields finance={f} values={values} onChange={set} /></>}
    {step === 4 && <><div className="stat-grid">
      <div className="stat"><small>{budget.hasOffer ? t('Loan from your bank offer') : t('Possible loan (rule)')}</small><strong>{money(budget.loan)}</strong></div><div className="stat"><small>{t('Budget (loan + savings)')}</small><strong>{money(budget.budget)}</strong></div>
      <div className="stat"><small>{t('Building {houses}, without land', { houses: houseCount(f.loanFamilies) })}</small><strong>{money(building.sum)}</strong></div><div className="stat"><small>{left >= 0 ? t('Left for land and fees') : t('Missing before land')}</small><strong>{money(Math.abs(left))}</strong></div></div>
      <p className="tiny">{t('An estimate, not a bank offer. The map shows what is realistic in each area.')}</p></>}
    </div>
    {(step === 2 || step === 3) && <div className="livebar"><b>{t('Budget {amount}', { amount: money(budget.budget) })}</b><span>{t('Building {houses}, without land: {amount}', { houses: houseCount(f.loanFamilies), amount: money(building.sum) })}</span></div>}
    {error && <p className="tag warn">{error}</p>}
    <div className="wizard-footer"><button className="btn" disabled={step === 0} onClick={() => go(step - 1)}><ArrowLeft size={15} className="mirror" />{t('Back')}</button>
      <button className="btn primary" onClick={() => step === 4 ? onDone(f) : go(step + 1)}>{step === 4 ? t('Show on map') : t('Next')}<ArrowRight size={15} className="mirror" /></button></div>
  </div></div>;
}
