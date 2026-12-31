import { useEffect, useState, type ReactNode } from 'react';
import { getDirectory, type AppState, type Book, type Directory } from '../api/client';
import { date, language, num, t } from '../lib/i18n';
import { LAND, LAND_CHECKED, MAP, MONEY, MONEY_CHECKED, sixMonthsOld, type Entry } from '../lib/sources';

const day = (text: string) => date(text, { day: 'numeric', month: 'long', year: 'numeric' });

function Checked({ on }: { on: string }) {
  return <p className="tiny">{t('Checked on {date}', { date: day(on) })} {sixMonthsOld(on) && <span className="tag warn">{t('older than 6 months, check again')}</span>}</p>;
}

function Row({ name, url, children }: { name: ReactNode; url: string; children?: ReactNode }) {
  return <li><a href={url} target="_blank" rel="noreferrer"><bdi>{name}</bdi></a>{children && <div className="tiny">{children}</div>}</li>;
}

const Entries = ({ list }: { list: Entry[] }) => <ul>{list.map(e => <Row key={e.url} name={t(e.name)} url={e.url}>{e.about && t(e.about)}</Row>)}</ul>;

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return <details className="tile"><summary><b>{t(title)}</b> <span className="pill">{num(count)}</span></summary>{children}</details>;
}

export default function SourcesPage({ state, book }: { state: AppState; book: Book | null }) {
  const [directory, setDirectory] = useState<Directory | null>(null), [error, setError] = useState('');
  useEffect(() => { getDirectory().then(setDirectory).catch(e => setError((e as Error).message)); }, []);
  const lang = language();
  const chapters = book?.parts.flatMap(p => p.chapters).filter(c => c.sources.length > 0) ?? [];

  return <div className="content sources">
    <p className="note">{t('All addresses the app takes data from, to look for newer data. A link to a data service shows its technical description.')}</p>
    {error && <p className="tag warn" role="alert">{error}</p>}

    <Group title="Find land (offers of plots)" count={LAND.length}>
      <p className="note">{t('The app does not read these pages. Look at them yourself and add a plot on the page "Plots".')}</p>
      <Checked on={LAND_CHECKED} />
      <Entries list={LAND} />
    </Group>

    <Group title="Map data that the app collects" count={state.sources.length}>
      <ul>{state.sources.map(s => <li key={s.key}><b>{t(s.title)}</b>
        <div className="tiny">{s.lastOk ? t('Last collected on {date}', { date: day(s.lastOk) }) : t('Not collected yet')} {s.lastOk && sixMonthsOld(s.lastOk) && <span className="tag warn">{t('older than 6 months, check again')}</span>}</div>
        <div className="tiny"><bdi>{s.attribution}</bdi></div>
        {s.links.map(url => <div className="tiny" key={url}><a href={url} target="_blank" rel="noreferrer"><bdi>{url.split('?')[0]}</bdi></a></div>)}</li>)}</ul>
    </Group>

    <Group title="Asked live, when you click or search a way" count={state.live.length}>
      <p className="note">{t('Nothing of this is saved, so it is as new as the service.')}</p>
      <ul>{state.live.map(l => <Row key={l.url} name={t(l.title)} url={l.url} />)}</ul>
    </Group>

    <Group title="Background map, borders and official maps" count={MAP.length}><Entries list={MAP} /></Group>

    <Group title="Prices and start values" count={MONEY.length}>
      <Checked on={MONEY_CHECKED} />
      <p className="note">{t('Start values without a source here are guide values. The admin can change all of them.')}</p>
      <Entries list={MONEY} />
    </Group>

    {directory && <Group title="Companies: reviews and prices" count={directory.sources.length}>
      <Checked on={directory.checked} />
      <ul>{directory.sources.map(s => <Row key={s.id} name={s.name} url={s.url}>{s.about[lang]} ({date(`${s.date}-01`, { month: 'long', year: 'numeric' })})</Row>)}</ul>
    </Group>}

    {book && <Group title="Book: facts, by chapter" count={chapters.length}>
      <Checked on={book.checked} />
      {chapters.map(c => <div key={c.id}><h4>{c.title[lang]}</h4><ul>{c.sources.map(s => <Row key={s.url} name={s.title} url={s.url} />)}</ul></div>)}
    </Group>}
  </div>;
}
