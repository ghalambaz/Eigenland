import Guide from './Guide';
import { t } from '../lib/i18n';
import { money, type Finance, type Values } from '../lib/calc';

// Heat pump, solar and workshop. The prices are in Admin → General values.
export default function ExtraFields({ finance, values, onChange }: { finance: Finance; values: Values; onChange: (part: Partial<Finance>) => void }) {
  const check = (label: string, key: 'heatPump' | 'solar' | 'workshop') =>
    <label className="check"><input type="checkbox" checked={finance[key]} onChange={e => onChange({ [key]: e.target.checked })} /> {t(label)} · {money(values[key])}</label>;
  return <>
    {check('Heat pump (only if it is not in the price of the builder)', 'heatPump')}<Guide id="heatPump" about="heat pump" />
    {check('Solar panels, 10 kWp', 'solar')}<Guide id="solar" about="solar" />
    {check('Workshop in the garden', 'workshop')}
    {finance.workshop && <div className="field"><label>{t('Foundation, power and machines (€)')}<input type="number" min="0" value={finance.workshopTools} onChange={e => onChange({ workshopTools: Math.max(0, +e.target.value) })} /></label>
      {finance.workshopTools === 0 && <span className="tiny">{t('Not in the price yet. Enter your own number.')}</span>}</div>}
    <Guide id="workshop" about="workshop" />
  </>;
}
