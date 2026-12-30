import { Minus, Plus } from 'lucide-react';
import type { Company, Directory, DirectoryCompany, Review, Section } from '../../api/client';
import { num, raw, t } from '../../lib/i18n';
import { scoreText } from '../../lib/score';
import { month, sourceOf, tx } from './shared';

const AREA = { hamburg: 'Works in Hamburg', germany: 'Whole of Germany', ask: 'Ask if they work in Hamburg' };
const LEVEL = ['low', 'low to middle', 'middle', 'middle to high', 'high'];
const MARK = { 'very good': 'very good', good: 'good', award: 'award', tested: 'tested, not among the best' };

function value(r: Review) { // r = review
  if (r.mark) return t(MARK[r.mark]);
  if (r.stars) return r.count ? t('{stars} of 5 stars ({count} reviews)', { stars: num(r.stars), count: num(r.count) }) : t('{stars} of 5 stars', { stars: num(r.stars) });
  if (r.grade) return t('mark {grade} (1 = best)', { grade: num(r.grade) });
  return t('{points} of 100 points', { points: num(r.points ?? 0) });
}

function Source({ directory, id }: { directory: Directory; id: string }) {
  const source = sourceOf(directory, id);
  return source ? <small> · <a href={source.url} target="_blank" rel="noreferrer"><bdi>{source.name}</bdi></a>, {month(source.date)}</small> : null;
}

function PriceLine({ company: c, section, directory }: { company: DirectoryCompany; section: Section; directory: Directory }) {
  if (c.price) return <p className="price"><b>{c.price.to ? t('≈ €{from}–{to} per m²', { from: num(c.price.from), to: num(c.price.to) }) : t('from ≈ €{from} per m²', { from: num(c.price.from) })}</b><Source directory={directory} id={c.price.source} /></p>;
  if (c.level) return <p className="price"><b>{t('Price level: {level}', { level: t(LEVEL[c.level.value - 1]) })}</b> ({t('no exact price')})<Source directory={directory} id={c.level.source} /></p>;
  if (c.cost) return <p className="price">{tx(c.cost)}</p>;
  return section.builds ? <p className="price muted">{t('No price found')}</p> : null;
}

export default function CompanyCard({ company: c, section, directory, own, onAdd, onShowList }: {
  company: DirectoryCompany; section: Section; directory: Directory; own: Company | undefined; onAdd: () => void; onShowList: () => void; // own = the same company in our list
}) {
  const rating = c.rating;
  return <article className="tile dir-card">
    <div className="dir-head"><div><h3><bdi>{c.name}</bdi></h3><p className="muted"><bdi>{c.place}</bdi></p>
      <span className={`tag ${c.area === 'ask' ? 'warn' : ''}`}>{t(AREA[c.area])}</span></div>
      {rating ? <div className="rating"><strong style={{ color: scoreText(rating.total, 50, 90) }}><span className="sr-only">{t('Rating:')} </span>{raw(rating.total)}</strong>
        <small>{t('Reviews {n}', { n: rating.reviews })}{section.builds && <> · {rating.price === null ? t('Price: not known, counts as 50') : t('Price {n}', { n: rating.price })}</>}</small></div>
        : <div className="rating"><span className="muted">{t('No rating')}</span></div>}</div>
    <PriceLine company={c} section={section} directory={directory} />
    {!!c.reviews?.length && <ul className="reviews">{c.reviews.map((r, i) => { const source = sourceOf(directory, r.source); return <li key={i}>
      {source && <a href={source.url} target="_blank" rel="noreferrer"><bdi>{source.name}</bdi></a>}: <b>{value(r)}</b>{source && <>, {month(source.date)}</>}{!r.used && <em> · {t('too few reviews, not counted')}</em>}</li>; })}</ul>}
    <h4>{t('Good')}</h4><ul className="dir-pros">{c.pros.map((p, i) => <li key={i}><Plus size={14} aria-hidden />{tx(p)}</li>)}</ul>
    <h4>{t('Watch out')}</h4><ul className="dir-cons">{c.cons.map((p, i) => <li key={i}><Minus size={14} aria-hidden />{tx(p)}</li>)}</ul>
    <div className="row actions">
      {c.link && <a className="btn" href={c.link} target="_blank" rel="noreferrer">{t('Website')}</a>}
      <a className="btn" href={`https://www.google.com/search?q=${encodeURIComponent(`${c.name} Erfahrungen Bewertungen`)}`} target="_blank" rel="noreferrer">{t('Search reviews')}</a>
      {own ? <><span className="tag">{t('In our list: {status}', { status: t(own.status) })}</span><button className="btn" onClick={onShowList}>{t('Show our list')}</button></>
        : <button className="btn soft" onClick={onAdd}>{t('Add to our list')}</button>}
    </div>
  </article>;
}
