import { useLayoutEffect, useRef, useState } from 'react';
import { Info, X } from 'lucide-react';
import { language, t } from '../lib/i18n';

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
  // The popup must stay on the screen, also inside the panel on a phone: measure it and move it.
  const pop = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = pop.current; // el = element
    if (!at || !el) return;
    const box = el.getBoundingClientRect();
    const x = box.left < 10 ? 10 - box.left : Math.min(0, document.documentElement.clientWidth - 10 - box.right); // x = move to the side
    const floor = innerWidth <= 720 ? innerHeight - 75 : innerHeight - 10; // floor = lowest free line, above the menu of the phone
    const y = box.top < 10 ? 10 - box.top : Math.max(10 - box.top, Math.min(0, floor - box.bottom)); // y = move up or down
    if (x) el.style.left = `${at.left + x}px`;
    if (y) el.style.top = `${at.top + y}px`;
  }, [at]);
  return <span className="term-wrap">
    <button className="term-button" aria-label={t('Explain {word}', { word: de })} onClick={e => {
      const box = e.currentTarget.getBoundingClientRect();
      const side = language() === 'fa' ? box.right - 250 : box.left; // open to the left in Farsi
      setAt(at ? null : { left: Math.max(10, Math.min(side, innerWidth - 270)), top: Math.min(box.bottom + 6, innerHeight - 220) });
    }}><Info size={14} /></button>
    {at && <span ref={pop} className="term-pop" style={{ position: 'fixed', ...at }}>
      <button className="term-close" onClick={() => setAt(null)} aria-label={t('Close')}><X size={14} /></button>
      <b><bdi>{de}</bdi></b>{language() !== 'fa' && <span>{en}</span>}<span dir="rtl" lang="fa" className="fa">{fa}</span><small>{t(meaning)}</small><i>{t(example)}</i>
    </span>}
  </span>;
}
