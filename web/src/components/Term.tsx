import { useState } from 'react';
import { Info, X } from 'lucide-react';

const TERMS = {
  bodenrichtwert: ['Bodenrichtwert', 'official land value', 'قیمت مرجع رسمی زمین', 'The average land price in a zone, set by official experts. Real plots often cost more.', '€435 per m² × 350 m² = €152,250'],
  grunderwerbsteuer: ['Grunderwerbsteuer', 'property purchase tax', 'مالیات خرید ملک', 'You pay it once when you buy. Each state has its own rate.', 'Hamburg 5.5%, Bayern 3.5%'],
  baunebenkosten: ['Baunebenkosten', 'side costs of building', 'هزینه‌های جانبی ساخت', 'Architect, permits, soil report, electricity and water connection.', 'About 25% of the house price'],
  eigenkapital: ['Eigenkapital', 'own money', 'آورده شخصی', 'Money you pay yourself. More own money often means a lower interest rate.', '€120,000 savings'],
  tilgung: ['Tilgung', 'repayment', 'بازپرداخت اصل وام', 'The part of your monthly payment that makes the loan smaller.', '4.2% interest + 2% Tilgung = 6.2% per year'],
} as const;

export default function Term({ id }: { id: keyof typeof TERMS }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const [de, en, fa, meaning, example] = TERMS[id];
  return <span className="term-wrap">
    <button className="term-button" aria-label={`Explain ${de}`} onClick={e => {
      const box = e.currentTarget.getBoundingClientRect();
      setAt(at ? null : { left: Math.max(10, Math.min(box.left, innerWidth - 270)), top: Math.min(box.bottom + 6, innerHeight - 220) });
    }}><Info size={14} /></button>
    {at && <span className="term-pop" style={{ position: 'fixed', ...at }}>
      <button className="term-close" onClick={() => setAt(null)} aria-label="Close"><X size={14} /></button>
      <b>{de}</b><span>{en}</span><span dir="rtl" lang="fa" className="fa">{fa}</span><small>{meaning}</small><i>{example}</i>
    </span>}
  </span>;
}
