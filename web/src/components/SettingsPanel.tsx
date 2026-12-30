import { RotateCcw, Save, X } from 'lucide-react';
import { budgetOf, buildingCost, money, type Finance, type Values } from '../lib/calc';
import { t } from '../lib/i18n';
import ExtraFields from './ExtraFields';
import Guide from './Guide';
import { houseCount, LoanChoice, MoneyFields, OfferFields } from './LoanFields';
import Term from './Term';

export default function SettingsPanel({ finance, values, testing, onChange, onSave, onReset, onClose }: {
  finance: Finance; values: Values; testing: boolean; onChange: (f: Finance) => void; onSave: () => void; onReset: () => void; onClose?: () => void;
}) {
  const set = (part: Partial<Finance>) => onChange({ ...finance, ...part });
  const check = (label: string, key: 'basement' | 'garage' | 'flatRoof') =>
    <label className="check"><input type="checkbox" checked={finance[key]} onChange={e => set({ [key]: e.target.checked })} /> {t(label)}</label>;
  return <div className="panel settings-panel">
    <div className="panel-head"><div><div className="eyebrow">{t('Your house and money')}</div><h2>{t('My settings')}</h2></div>
      {onClose && <button className="btn" onClick={onClose} aria-label={t('Close')}><X size={15} /></button>}</div>
    {testing && <span className="tag warn">{t('Testing - not saved')}</span>}
    <div className="field"><label>{finance.loanFamilies > 1 ? t('House size (each) · {n} m²', { n: finance.houseSize }) : t('House size · {n} m²', { n: finance.houseSize })}</label><input type="range" min="80" max="200" value={finance.houseSize} onChange={e => set({ houseSize: +e.target.value })} /></div><Guide id="houseSize" about="house size" />
    <div className="field"><label>{finance.loanFamilies > 1 ? t('Plot size for each house · {n} m²', { n: finance.plotSize }) : t('Plot size for your house · {n} m²', { n: finance.plotSize })}</label><input type="range" min="150" max="1200" step="10" value={finance.plotSize} onChange={e => set({ plotSize: +e.target.value })} /></div><Guide id="plotSize" about="plot size" />
    <div className="field"><label>{t('House type')}</label><select value={String(finance.attached)} onChange={e => set({ attached: e.target.value === 'true' })}><option value="true">{t('Attached (shares a wall)')}</option><option value="false">{t('Separate')}</option></select></div><Guide id="type" about="house type" />
    <div className="row">{check('Garage', 'garage')}{check('Basement', 'basement')}{check('Flat roof', 'flatRoof')}</div>
    <Guide id="garage" about="garage" /><Guide id="basement" about="basement" /><Guide id="roof" about="roof" />
    <ExtraFields finance={finance} values={values} onChange={set} />
    <h3 className="group">{t('Loan')}</h3><LoanChoice finance={finance} onChange={set} /><MoneyFields finance={finance} onChange={set} /><Guide id="money" about="savings" /><OfferFields finance={finance} values={values} onChange={set} />
    <div className="stat-grid" style={{ margin: 0 }}>
      <div className="stat"><small>{t('Budget')} <Term id="eigenkapital" /></small><strong>{money(budgetOf(finance, values).budget)}</strong></div>
      <div className="stat"><small>{t('Building {houses}, without land', { houses: houseCount(finance.loanFamilies) })}</small><strong>{money(buildingCost(finance, values).sum)}</strong></div>
    </div>
    <p className="tiny" style={{ margin: 0 }}>{t('Hamburg: new houses need solar on at least 30% of the roof. From 2027, roofs up to 10° must also be planted.')}</p>
    <div className="row"><button className="btn primary" disabled={!testing} onClick={onSave}><Save size={14} />{t('Save as my default')}</button>
      <button className="btn" disabled={!testing} onClick={onReset}><RotateCcw size={14} />{t('Reset')}</button></div>
  </div>;
}
