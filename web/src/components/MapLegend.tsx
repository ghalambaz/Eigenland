import { SlidersHorizontal } from 'lucide-react';
import { t } from '../lib/i18n';

// The colors of the map. For the area score "Change" opens the priorities at the top of the map.
export default function MapLegend({ color, typePrice, editing, onEdit }: {
  color: 'price' | 'area'; typePrice: boolean; editing: boolean; onEdit: () => void; // typePrice = a state without land values is collected
}) {
  return <div className="map-legend">
    <div className="legend-head"><b>{color === 'price' ? t('Price score: can you pay it?') : t('Area score: is it a good place?')}</b>
      {color === 'area' && <button type="button" className="btn small" aria-expanded={editing} onClick={onEdit}><SlidersHorizontal size={13} />{t('Change')}</button>}</div>
    <div className="legend-bar" /><div className="row" style={{ justifyContent: 'space-between', width: 150 }}>{(color === 'price' ? ['≤50', '75', '100'] : ['≤20', '50', '≥80']).map(step => <span key={step}>{t(step)}</span>)}</div>
    <div style={{ marginTop: 6 }}>{color === 'price' ? t('Gray = no land price or outside the area') : t('Gray = no data or outside the area')}</div>
    {color === 'area' ? <div>{t('Squares: no land price, scored without it')}</div> : typePrice && <div>{t('Schleswig-Holstein: click a place and type your price')}</div>}
  </div>;
}
