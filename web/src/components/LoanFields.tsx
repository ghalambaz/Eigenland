import Guide from './Guide';
import { inLoan, netOf, type Family, type Finance } from '../lib/calc';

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
