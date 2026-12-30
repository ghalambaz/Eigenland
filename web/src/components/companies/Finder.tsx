import { useState } from 'react';
import { Search } from 'lucide-react';
import type { Company, Directory, DirectoryCompany } from '../../api/client';
import { date, language, raw, t } from '../../lib/i18n';
import CompanyCard from './CompanyCard';
import { month, tx } from './shared';

type Sort = 'rating' | 'price' | 'name';
const byName = (a: DirectoryCompany, b: DirectoryCompany) => a.name.localeCompare(b.name, 'de');
const SORT: Record<Sort, (a: DirectoryCompany, b: DirectoryCompany) => number> = {
  rating: (a, b) => (b.rating?.total ?? -1) - (a.rating?.total ?? -1) || byName(a, b),
  price: (a, b) => (a.price?.from ?? 1e9) - (b.price?.from ?? 1e9) || byName(a, b),
  name: byName,
};

export default function Finder({ directory, sectionId, onSection, onWork, own, onAdd, onShowList }: {
  directory: Directory; sectionId: string; onSection: (id: string) => void; onWork: (id: string) => void;
  own: Company[]; onAdd: (company: DirectoryCompany) => void; onShowList: () => void;
}) {
  const [query, setQuery] = useState(''), [sure, setSure] = useState(false), [diy, setDiy] = useState(false), [sort, setSort] = useState<Sort>('rating');
  const section = directory.sections.find(s => s.id === sectionId) ?? directory.sections[0];
  const inSection = directory.companies.filter(c => c.section === section.id);
  const hasOwn = inSection.some(c => c.own), order = sort === 'price' && !section.builds ? 'rating' : sort;
  const wanted = query.trim().toLowerCase();
  const shown = inSection.filter(c => (!wanted || `${c.name} ${c.place}`.toLowerCase().includes(wanted)) && (!sure || c.area !== 'ask') && (!diy || !hasOwn || c.own)).sort(SORT[order]);
  const works = directory.works.filter(w => w.section === section.id && w.level < 3);
  // A house company does almost everything, so all easy work can be taken out of its contract.
  const others = section.builds ? directory.works.filter(w => w.level === 1 && w.section !== section.id) : [];
  const buttons = (list: typeof works) => <div className="row">{list.map(w => <button key={w.id} className="btn" onClick={() => onWork(w.id)}>{tx(w.title)}</button>)}</div>;

  return <>
    <div className="row chips" role="group" aria-label={t('Sections')}>{directory.sections.map(s => <button key={s.id} className={`btn ${s.id === section.id ? 'primary' : ''}`} aria-pressed={s.id === section.id} onClick={() => onSection(s.id)}>
      {tx(s.title)} <small>{raw(directory.companies.filter(c => c.section === s.id).length)}</small></button>)}</div>
    <div className="section-head"><h2 className="section-title">{tx(section.title)}</h2><p className="muted"><bdi dir="ltr" lang="de">{section.de}</bdi></p><p>{tx(section.about)}</p></div>
    <div className="save-box"><h3>{t('How to pay less here')}</h3><p>{tx(section.save)}</p>
      {works.length > 0 && <><p><b>{t('You can do this yourself:')}</b></p>{buttons(works)}</>}
      {others.length > 0 && <><p><b>{t('You can take this work out of the house contract and do it yourself:')}</b></p>{buttons(others)}</>}
      {!!section.lists?.length && <><p><b>{t('Comparisons on other websites')}</b></p><ul>{section.lists.map(l => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer">{tx(l.title)}</a></li>)}</ul></>}</div>
    <div className="row dir-tools">
      <label className="find"><Search size={15} aria-hidden /><input type="search" dir="auto" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search name or place')} aria-label={t('Search name or place')} /></label>
      <label><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} />{t('Only companies that surely work in Hamburg')}</label>
      {hasOwn && <label><input type="checkbox" checked={diy} onChange={e => setDiy(e.target.checked)} />{t('Good for own work')}</label>}
      <label>{t('Sort by')}<select className="btn" value={order} onChange={e => setSort(e.target.value as Sort)}>
        <option value="rating">{t('Best rating')}</option>{section.builds && <option value="price">{t('Lowest price')}</option>}<option value="name">{t('Name')}</option></select></label></div>
    {shown.length === 0 && <div className="tile empty">{t('Nothing found.')}</div>}
    <div className="page-grid">{shown.map(c => <CompanyCard key={c.id} company={c} section={section} directory={directory} onShowList={onShowList} onAdd={() => onAdd(c)}
      own={own.find(o => o.name.trim().toLowerCase() === c.name.toLowerCase())} />)}</div>
    <details className="tile how"><summary>{t('How do we rate?')}</summary>
      <p>{t('The rating goes from 0 to 100. For house companies the reviews count 70% and the price 30%. For all others only the reviews count. "Very good" in a study = 90 points, "good" or an award = 75, tested but not among the best = 50. 5 stars = 100, 4 stars = 75, 3 stars = 50. Price per m²: below €2,000 = 100, below €2,400 = 80, below €2,800 = 60, below €3,200 = 40, more = 20. No price found = 50. Stars from fewer than 20 people are shown but do not count. A rating is only a start: visit two finished houses and talk to the owners.')}</p>
      <ul>{directory.sources.map(s => <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer"><bdi>{s.name}</bdi></a>, {month(s.date)}. <span className="muted">{s.about[language()]}</span></li>)}</ul>
      <p className="tiny">{t('Checked on {date}', { date: date(directory.checked, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p></details>
  </>;
}
