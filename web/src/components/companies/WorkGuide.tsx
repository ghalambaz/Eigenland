import { useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Directory, Work } from '../../api/client';
import { num, t } from '../../lib/i18n';
import { month, sourceOf, tx } from './shared';

const GROUPS = [[1, 'You can do this'], [2, 'With help'], [3, 'Leave it to a professional']] as const;

function Numbers({ work: w }: { work: Work }) { // w = work
  return <span className="work-numbers">
    {w.save && <span>{t('Saves ≈ €{from}–{to}', { from: num(w.save.from), to: num(w.save.to) })}</span>}
    {w.hours && <span>{t('{from}–{to} hours', { from: num(w.hours.from), to: num(w.hours.to) })}</span>}
    <span>{w.perHour > 0 ? t('one hour saves you ≈ €{n}', { n: num(w.perHour) }) : t('Saving: no data')}</span>
    {w.guess && <span className="tag warn">{t('guide value')}</span>}
  </span>;
}

function Details({ work: w, directory, onCompanies }: { work: Work; directory: Directory; onCompanies: () => void }) {
  const part = (title: string, text: { en: string; fa: string } | null) => text && <><h4>{t(title)}</h4><p>{tx(text)}</p></>;
  return <div className="work-body"><p>{tx(w.why)}</p>
    {!!w.steps?.length && <><h4>{t('Steps')}</h4><ol>{w.steps.map((step, i) => <li key={i}>{tx(step)}</li>)}</ol></>}
    {part('Tools', w.tools)}{part('Typical mistake', w.watch)}{part('Agree with the company', w.agree)}
    {part('Cheaper without doing it all yourself', w.half)}{part('What a company takes', w.pro)}
    {!!w.sources?.length && <><h4>{t('Sources')}</h4><ul>{w.sources.map(id => { const s = sourceOf(directory, id); return s && <li key={id}><a href={s.url} target="_blank" rel="noreferrer"><bdi>{s.name}</bdi></a>, {month(s.date)}</li>; })}</ul></>}
    <button className="btn soft" onClick={onCompanies}>{t('Companies for this')}</button></div>;
}

// The guide "Do it yourself". open = the unfolded works, jump = the work to scroll to.
export default function WorkGuide({ directory, open, onToggle, jump, onJumped, onCompanies }: {
  directory: Directory; open: string[]; onToggle: (id: string) => void; jump: string | null; onJumped: () => void; onCompanies: (section: string) => void;
}) {
  useEffect(() => {
    if (!jump) return;
    const card = document.getElementById(`work-${jump}`);
    card?.scrollIntoView({ block: 'start' });
    card?.querySelector('button')?.focus({ preventScroll: true });
    onJumped();
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps

  const easy = directory.works.filter(w => w.level === 1);
  const sum = (pick: (w: Work) => number) => easy.reduce((total, w) => total + pick(w), 0);
  const save = [sum(w => w.save?.from ?? 0), sum(w => w.save?.to ?? 0)], hours = [sum(w => w.hours?.from ?? 0), sum(w => w.hours?.to ?? 0)];

  return <div className="diy">
    <p>{t('All work for beginners together saves ≈ €{from}–{to}. It takes {hoursFrom}–{hoursTo} hours. That is {daysFrom}–{daysTo} Saturdays of 8 hours.',
      { from: num(save[0]), to: num(save[1]), hoursFrom: num(hours[0]), hoursTo: num(hours[1]), daysFrom: num(Math.round(hours[0] / 8)), daysTo: num(Math.round(hours[1] / 8)) })}</p>
    <p><b>{t('Nobody can do all of this next to a job. Choose two or three, and begin with the ones that bring the most for each hour.')}</b></p>
    <p className="muted">{t('The numbers are for a house of about 140 m².')}</p>
    <div className="demo-note"><h3>{t('Four rules before you start')}</h3><ol>
      <li>{t('Ask for the discount before you sign the contract; afterwards it will be small.')}</li>
      <li>{t('Friends who help must be registered at BG BAU within one week.')}</li>
      <li>{t('The company gives no warranty for your work, so write down where its work ends and yours begins.')}</li>
      <li>{t('The bank counts your work as own money, usually up to about 15% of the building cost, but it often calculates with only €10 to €15 per hour.')}</li></ol></div>
    {GROUPS.map(([level, title]) => <section key={level}><h2 className="section-title">{t(title)}</h2>
      {directory.works.filter(w => w.level === level).sort((a, b) => level < 3 ? b.perHour - a.perHour : 0).map(w => {
        const head = <><b>{tx(w.title)}</b><small><bdi dir="ltr" lang="de">{w.de}</bdi></small></>, shown = open.includes(w.id);
        return <article key={w.id} id={`work-${w.id}`} className="tile work">{level === 3
          ? <><h3 className="work-head">{head}</h3><div className="work-body"><p>{tx(w.why)}</p>{w.half && <><h4>{t('How to save anyway')}</h4><p>{tx(w.half)}</p></>}</div></>
          : <><h3><button className="work-head" aria-expanded={shown} onClick={() => onToggle(w.id)}>{head}<Numbers work={w} /><ChevronDown size={18} aria-hidden /></button></h3>
            {shown && <Details work={w} directory={directory} onCompanies={() => onCompanies(w.section)} />}</>}</article>;
      })}</section>)}
  </div>;
}
