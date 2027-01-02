import type { AppState, Place } from '../api/client';
import { money } from '../lib/calc';
import { date, num, rich, t } from '../lib/i18n';
import { ChevronDown } from 'lucide-react';

const LEVELS = { neighborhood: '{name} (neighborhood), {year}', town: '{name} (town), {year}', district: '{name} (whole district), {year}' };

// Age of the people around the place and the income in its town. Not part of the area score.
export default function People({ place, state }: { place: Place; state: AppState }) {
  const square = place.people?.square, town = place.people?.town;
  const years = (n?: number | null) => n == null ? t('No data') : t('{n} years', { n: num(n, { maximumFractionDigits: 1 }) });
  const percent = (n?: number | null) => n == null ? t('No data') : t('{n}%', { n: num(n, { maximumFractionDigits: 1 }) });
  const euros = (n?: number | null) => n == null ? t('No data') : money(n);
  const sources = state.sources.filter(s => s.lastOk && (square && s.key === 'census' || s.key === town?.source));
  return <div className="demo-box"><b>{t('Who lives here?')}</b>
    <p className="tiny">{t('The square kilometre around this place (census of May 2022)')}</p>
    <table className="breakdown"><tbody>
      <tr><td>{t('Average age')}</td><td>{years(square?.age)}</td></tr>
      <tr><td>{t('Under 18')}</td><td>{percent(square?.under18)}</td></tr>
      <tr><td>{t('65 and older')}</td><td>{percent(square?.over65)}</td></tr></tbody></table>
    <p className="tiny">{town ? town.incomeYear === null ? <bdi>{town.name}</bdi> : t(LEVELS[town.level], { name: town.name, year: town.incomeYear }) : t('Income')}</p>
    <table className="breakdown"><tbody>
      <tr><td>{t('Average income per taxpayer')}</td><td>{euros(town?.income)}</td></tr>
      {town?.median != null && <tr><td>{t('Middle value (median)')}</td><td>{money(town.median)}</td></tr>}</tbody></table>
    {town?.level === 'district' && <p className="tag warn">{t('Income of the whole district, not only of this town.')}</p>}
    <details className="guide"><summary><ChevronDown size={15} />{t('What do these numbers mean?')}</summary>
      <ul className="people-help">
        <li>{t('Income is before tax, per taxpayer. A married couple that files together counts as one.')}</li>
        <li>{t('A few very rich people raise the average, so the median says more.')}</li>
        <li>{t('The values are some years old.')}</li>
        <li>{t('A richer area is not a better area. These numbers do not count in the area score.')}</li></ul></details>
    {sources.length > 0 && <p className="tiny">{sources.map(s => <span key={s.key}>{rich('{source}, collected {date}', { source: <bdi dir="ltr">{s.attribution}</bdi>, date: date(s.lastOk!) })}<br /></span>)}</p>}
  </div>;
}
