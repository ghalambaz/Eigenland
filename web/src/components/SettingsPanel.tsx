import { RotateCcw, Save, X } from 'lucide-react';
import { budgetOf, buildingCost, money, type Finance, type Values } from '../lib/calc';
import Term from './Term';

export default function SettingsPanel({ finance, values, testing, onChange, onSave, onReset, onClose }: {
  finance: Finance; values: Values; testing: boolean; onChange: (f: Finance) => void; onSave: () => void; onReset: () => void; onClose?: () => void;
}) {
  const set = (part: Partial<Finance>) => onChange({ ...finance, ...part });
  const number = (label: React.ReactNode, value: number, save: (n: number) => void) =>
    <div className="field"><label>{label}</label><input type="number" min="0" value={value} onChange={e => save(Math.max(0, +e.target.value))} /></div>;
  const check = (label: string, key: 'basement' | 'garage' | 'flatRoof') =>
    <label className="check"><input type="checkbox" checked={finance[key]} onChange={e => set({ [key]: e.target.checked })} /> {label}</label>;
  return <div className="panel settings-panel">
    <div className="panel-head"><div><div className="eyebrow">Your house and money</div><h2>My settings</h2></div>
      {onClose && <button className="btn" onClick={onClose} aria-label="Close"><X size={15} /></button>}</div>
    {testing && <span className="tag warn">Testing - not saved</span>}
    <div className="field"><label>House size · {finance.houseSize} m²</label><input type="range" min="80" max="200" value={finance.houseSize} onChange={e => set({ houseSize: +e.target.value })} /></div>
    <div className="field"><label>Plot size for your house · {finance.plotSize} m²</label><input type="range" min="150" max="1200" step="10" value={finance.plotSize} onChange={e => set({ plotSize: +e.target.value })} /></div>
    <div className="field"><label>House type</label><select value={String(finance.attached)} onChange={e => set({ attached: e.target.value === 'true' })}><option value="true">Attached (shares a wall)</option><option value="false">Separate</option></select></div>
    <div className="row">{check('Garage', 'garage')}{check('Basement', 'basement')}{check('Flat roof', 'flatRoof')}</div>
    {finance.netPerPerson.slice(0, finance.applicants).map((net, i) =>
      <div key={i}>{number(`Net salary person ${i + 1} (€ / month)`, net, n => set({ netPerPerson: finance.netPerPerson.map((v, j) => j === i ? n : v) }))}</div>)}
    {number(<>Savings (€) <Term id="eigenkapital" /></>, finance.savings, n => set({ savings: n }))}
    {number('Other loan payments (€ / month)', finance.otherLoans, n => set({ otherLoans: n }))}
    <div className="stat-grid" style={{ margin: 0 }}>
      <div className="stat"><small>Your budget</small><strong>{money(budgetOf(finance, values).budget)}</strong></div>
      <div className="stat"><small>House without land</small><strong>{money(buildingCost(finance, values).sum)}</strong></div>
    </div>
    <p className="tiny" style={{ margin: 0 }}>Hamburg: new houses need solar on at least 30% of the roof. From 2027, roofs up to 10° must also be planted.</p>
    <div className="row"><button className="btn primary" disabled={!testing} onClick={onSave}><Save size={14} />Save as my default</button>
      <button className="btn" disabled={!testing} onClick={onReset}><RotateCcw size={14} />Reset</button></div>
  </div>;
}
