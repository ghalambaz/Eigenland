import type { ReactNode } from 'react';
import { houseCount } from './LoanFields';
import Term from './Term';
import { calculate, feePercent, money, type Finance, type Values } from '../lib/calc';
import { scoreText } from '../lib/score';
import { raw, t } from '../lib/i18n';

// What a house here would cost. Used for the official land value and for your own price.
export default function PriceResult({ finance, values, calc, state, priceLabel, price, landText }: {
  finance: Finance; values: Values; calc: ReturnType<typeof calculate>; state: string; priceLabel: ReactNode; price: number; landText: string;
}) {
  return <>
    <div className="score-ring"><div className="score" style={{ color: scoreText(calc.priceScore, 50, 100) }}>{raw(calc.priceScore)}</div><div><b>{finance.estimated ? t('Price score · estimate') : t('Price score')}</b><div className="score-label">{finance.loanFamilies > 1 ? t('Budget of {n} families pays {percent}% of the cost', { n: finance.loanFamilies, percent: calc.priceScore }) : t('Your budget pays {percent}% of the cost', { percent: calc.priceScore })}</div></div></div>
    <p className={`tag ${calc.missing ? 'warn' : ''}`} style={{ margin: '14px 0 0' }}>{calc.missing ? t('{amount} missing', { amount: money(calc.missing) }) : t('Fits the budget')}</p>
    <div className="stat-grid">
      <div className="stat"><small>{priceLabel}</small><strong>{t('{value}/m²', { value: money(price) })}</strong></div>
      <div className="stat"><small>{t('Total for {houses}', { houses: houseCount(finance.loanFamilies) })}</small><strong>{money(calc.total)}</strong></div>
      <div className="stat"><small>{finance.loanFamilies > 1 ? t('Budget together') : t('Your budget')} <Term id="eigenkapital" /></small><strong>{money(calc.budget)}</strong></div>
      <div className="stat"><small>{t('Price score')}</small><strong>{raw(calc.priceScore)}</strong></div></div>
    <table className="breakdown"><tbody>
      <tr><td>{landText}</td><td>{money(calc.land)}</td></tr>
      <tr><td>{t('Buying fees {percent}%', { percent: raw(feePercent(state).toFixed(2)) })} <Term id="grunderwerbsteuer" /></td><td>{money(calc.fees)}</td></tr>
      <tr><td>{finance.loanFamilies > 1 ? t('Houses, {n} × {size} m²', { n: finance.loanFamilies, size: finance.houseSize }) : t('House, {size} m²', { size: finance.houseSize })}</td><td>{money(calc.house)}</td></tr>
      <tr><td>{t('Side costs {percent}%', { percent: values.sideCostsPercent })} <Term id="baunebenkosten" /></td><td>{money(calc.sideCosts)}</td></tr>
      <tr><td>{t('Outside work')}</td><td>{money(calc.outsideWork)}</td></tr>
      {calc.extras > 0 && <tr><td>{t('Your extras')}</td><td>{money(calc.extras)}</td></tr>}
      <tr><td>{calc.hasOffer ? finance.offer.old ? t('Loan from your offer, with interest of today') : t('Loan from your bank offer') : t('Possible loan (rule)')} <Term id="tilgung" /></td><td>{money(calc.loan)}</td></tr></tbody></table>
  </>;
}
