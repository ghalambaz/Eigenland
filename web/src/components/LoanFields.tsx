import Guide from './Guide';
import { budgetOf, calculateOffer, inLoan, money, netOf, type Family, type Finance, type Offer, type Values } from '../lib/calc';

type Props = { finance: Finance; onChange: (part: Partial<Finance>) => void };
export const familyName = (i: number) => i === 0 ? 'Your family' : `Family ${i + 1}`;
export const houseCount = (n: number) => n === 1 ? 'your house' : `${n} houses`;

const change = ({ finance, onChange }: Props, index: number, part: Partial<Family>) =>
  onChange({ families: finance.families.map((family, i) => i === index ? { ...family, ...part } : family) });

// Who takes the loan: each family alone, or 2-3 families together.
export function LoanChoice(props: Props) {
  const { finance, onChange } = props;
  return <>
    {finance.houses > 1 && <div className={`choice-grid ${finance.houses === 3 ? 'three' : ''}`}>{Array.from({ length: finance.houses }, (_, i) => i + 1).map(n =>
      <button key={n} type="button" className={`choice ${finance.loanFamilies === n ? 'selected' : ''}`} onClick={() => onChange({ loanFamilies: n })}>
        <b>{n === 1 ? 'Each family separately' : `${n} families together`}</b><div className="tiny">{n === 1 ? 'Your own loan for your own house' : `One loan for ${n} houses`}</div></button>)}</div>}
    {finance.houses > 1 && <Guide id="loan" about="separate or together" />}
    {finance.loanFamilies > 1 && <p className="demo-note">With one loan together, the bank can normally ask <b>each</b> person for the <b>whole</b> debt if another family stops paying. Ask the bank and a lawyer first.</p>}
    {inLoan(finance).map((family, i) => <div className="row family-row" key={i}><b>{familyName(i)}</b>{[1, 2].map(n =>
      <button key={n} type="button" className={`btn ${family.applicants === n ? 'soft' : ''}`} aria-pressed={family.applicants === n} onClick={() => change(props, i, { applicants: n })}>{n === 1 ? '1 person' : '2 people (couple)'}</button>)}</div>)}
    <Guide id="people" about="1 person or a couple" />
  </>;
}

// A bank offer replaces the rule of the app. Empty fields use the defaults of the admin.
export function OfferFields({ finance, values, onChange }: Props & { values: Values }) {
  const { offer } = finance, budget = budgetOf(finance, values), result = calculateOffer(offer, values);
  const set = (part: Partial<Offer>) => onChange({ offer: { ...offer, ...part } });
  const field = (label: string, key: 'government' | 'interest' | 'governmentInterest' | 'repayment' | 'freeMonths', standard: number) =>
    <div className="field"><label>{label}<input type="number" min="0" step="any" value={offer[key] ?? ''} placeholder={`${standard} (default)`}
      onChange={e => set({ [key]: e.target.value === '' ? null : Math.max(0, +e.target.value) })} /></label></div>;
  return <>
    <label className="check"><input type="checkbox" checked={offer.on} onChange={e => set({ on: e.target.checked })} /> I have an offer from a bank</label>
    {!offer.on && <p className="tiny" style={{ margin: 0 }}>Without an offer, the app uses a rule: pay at most {values.maxPaymentPercent}% of your net salary, with {values.interest}% interest and {values.repayment}% repayment. Possible loan: {money(budget.ruleLoan)}.</p>}
    {offer.on && <fieldset className="family"><legend>Bank offer{finance.loanFamilies > 1 && ` for ${finance.loanFamilies} families`}</legend>
      <label className="check"><input type="checkbox" checked={offer.old} onChange={e => set({ old: e.target.checked })} /> The offer is from an earlier year: calculate it with the interest of today ({values.interest}%)</label>
      <div className="family-grid">
        <div className="field"><label>Loan in the offer (€)<input type="number" min="0" value={offer.total} onChange={e => set({ total: Math.max(0, +e.target.value) })} /></label></div>
        {field('Part of it from the government, KfW (€)', 'government', values.governmentLoan)}
        {field('Bank interest in the offer (%)', 'interest', offer.old ? values.oldInterest : values.interest)}
        {field('Interest of the KfW part (%)', 'governmentInterest', values.governmentInterest)}
        {field('Repayment, Tilgung (%)', 'repayment', values.repayment)}
        {field('Months without repayment while building', 'freeMonths', values.freeMonths)}</div>
      {(offer.government ?? 0) > offer.total && <p className="tag warn">The KfW part is bigger than the total</p>}
      {offer.total > 0 && <table className="breakdown"><tbody>
        <tr><td>{offer.old ? 'Loan today for the same monthly payment' : 'Loan'}</td><td>{money(result.loan)}</td></tr>
        {result.freeMonths > 0 && <tr><td>Month 1-{result.freeMonths}: only interest on the money already paid out, up to</td><td>{money(result.building)} per month</td></tr>}
        <tr><td>{result.freeMonths > 0 ? 'After that' : 'You pay'}{budget.net > 0 && ` (${Math.round((result.payment / budget.net) * 100)}% of your net salary)`}</td><td>{money(result.payment)} per month</td></tr>
        {offer.old && <tr><td>If you still take {money(offer.total)} today</td><td>{money(result.sameLoanNow)} per month</td></tr>}
      </tbody></table>}
      {result.payment > budget.maxPayment && <p className="tag warn">More than the {values.maxPaymentPercent}% rule ({money(budget.maxPayment)} after other loans)</p>}
      <p className="tiny">An estimate, not a bank offer. Empty fields use the defaults from Admin → General values.</p>
    </fieldset>}
    <Guide id="offer" about="bank offer" />
  </>;
}

export function MoneyFields(props: Props) {
  const { finance } = props;
  const number = (label: string, value: number, save: (n: number) => void) =>
    <div className="field"><label>{label}<input type="number" min="0" value={value} onChange={e => save(Math.max(0, +e.target.value))} /></label></div>;
  return <>{inLoan(finance).map((family, i) => <fieldset className="family" key={i}>
    <legend>{familyName(i)}{netOf(family) === 0 && <span className="tag warn">Salary missing</span>}</legend>
    <div className="family-grid">{family.netPerPerson.slice(0, family.applicants).map((net, p) => <div key={p}>
      {number(`Person ${p + 1} · net salary per month (€)`, net, n => change(props, i, { netPerPerson: family.netPerPerson.map((v, j) => j === p ? n : v) }))}</div>)}
      {number('Savings (€)', family.savings, n => change(props, i, { savings: n }))}
      {number('Other loan payments per month (€)', family.otherLoans, n => change(props, i, { otherLoans: n }))}</div></fieldset>)}</>;
}
