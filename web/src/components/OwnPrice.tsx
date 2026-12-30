import { useState } from 'react';
import PriceResult from './PriceResult';
import { calculate, MAX_PRICES, ownPrice, today, type Finance, type LandPrice, type Values } from '../lib/calc';
import { far } from './NearBy';
import { date, t } from '../lib/i18n';

// The user's own price for places without an official land value.
// It counts up to 1 km around the point where it was typed.
export default function OwnPrice({ point, state, finance, values, onSave }: {
  point: [number, number]; state: string; finance: Finance; values: Values; onSave: (landPrices: LandPrice[]) => void;
}) {
  const own = ownPrice(finance.landPrices, ...point);
  const [text, setText] = useState<string | null>(null); // the form of "Change"; null = closed
  const full = !own && finance.landPrices.length >= MAX_PRICES;
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(text), others = finance.landPrices.filter(p => p !== own?.price);
    const [lng, lat] = own ? [own.price.lng, own.price.lat] : point; // a changed price stays where it was
    onSave([...others, { lng, lat, value, date: today() }]);
    setText(null);
  };

  if (!own || text !== null) return <form className="own-price" onSubmit={save}>
    <div className="field"><label>{t('What do you expect to pay per m² here?')}
      <input type="number" min="1" max="20000" step="any" required inputMode="decimal" placeholder={t('€ per m²')} value={text ?? ''} onChange={e => setText(e.target.value)} /></label></div>
    <div className="row"><button className="btn primary" disabled={full}>{t('Save my price')}</button>
      {own && <button type="button" className="btn" onClick={() => setText(null)}>{t('Cancel')}</button>}</div>
    {full && <p className="tag warn">{t('You have {n} own prices. Remove one first.', { n: MAX_PRICES })}</p>}
    <p className="tiny">{t('Your own number, for example from an offer or from an agent. Only you see it. It counts for places up to 1 km around this point.')}</p></form>;

  const { price, distance } = own, size = finance.plotSize, day = date(price.date, { day: 'numeric', month: 'short', year: 'numeric' });
  // This is already the price you expect to pay, so nothing is added to it.
  const calc = calculate(finance, { ...values, landMarketFactor: 1 }, price.value, state);
  return <>
    <PriceResult finance={finance} values={values} calc={calc} state={state} priceLabel={t('Your price')} price={price.value}
      landText={finance.loanFamilies > 1 ? t('Land, {n} × {size} m²', { n: finance.loanFamilies, size }) : t('Land, {size} m²', { size })} />
    <p className="tiny">{distance > 50 ? t('Your price from {date}, typed {distance} from here', { date: day, distance: far(distance) }) : t('Your price from {date}', { date: day })}</p>
    <div className="row"><button className="btn" onClick={() => setText(String(price.value))}>{t('Change')}</button>
      <button className="btn" onClick={() => onSave(finance.landPrices.filter(p => p !== price))}>{t('Remove')}</button></div>
  </>;
}
