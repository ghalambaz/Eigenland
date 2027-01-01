import { useEffect, useState } from 'react';
import { getCompanies, getDirectory, saveCompany, type Company, type Directory, type DirectoryCompany } from '../api/client';
import Finder from '../components/companies/Finder';
import OurList from '../components/companies/OurList';
import WorkGuide from '../components/companies/WorkGuide';
import Skeleton from '../components/Skeleton';
import Sliding from '../components/Sliding';
import { t } from '../lib/i18n';

const TABS = [['find', 'Find companies'], ['diy', 'Do it yourself'], ['list', 'Our list']] as const;
type Tab = typeof TABS[number][0];

export default function CompaniesPage() {
  const [tab, setTab] = useState<Tab>('find'), [section, setSection] = useState('prefab');
  const [open, setOpen] = useState<string[]>([]), [jump, setJump] = useState<string | null>(null); // the unfolded works
  const [directory, setDirectory] = useState<Directory | null>(null), [all, setAll] = useState<Company[] | null>(null), [error, setError] = useState('');
  const fail = (e: unknown) => setError((e as Error).message);
  const run = (job: Promise<unknown>) => job.then(() => { setError(''); return getCompanies().then(setAll); }).catch(fail);
  useEffect(() => { getDirectory().then(setDirectory).catch(fail); run(Promise.resolve()); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const add = (c: DirectoryCompany) => run(saveCompany({ name: c.name, kind: c.section, area: c.place, price: null, included: '', status: 'Not contacted', link: c.link, note: '' }));
  const show = (next: Tab) => { setTab(next); scrollTo(0, 0); };

  return <div className="content">
    <Sliding className="tabs" role="tablist" aria-label={t('Companies')}>{TABS.map(([id, name]) =>
      <button key={id} id={`tab-${id}`} role="tab" aria-selected={tab === id} aria-controls="companies-panel" onClick={() => setTab(id)}>{t(name)}</button>)}</Sliding>
    {error && <p className="tag warn" role="alert">{error}</p>}
    <div id="companies-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
      {tab === 'list' ? <OurList all={all} sections={directory?.sections ?? []} run={run} onError={setError} />
        : !directory ? !error && <Skeleton cards={3} lines={6} />
          : tab === 'find' ? <Finder directory={directory} sectionId={section} onSection={setSection} own={all ?? []} onAdd={add} onShowList={() => show('list')}
            onWork={id => { setOpen(list => list.includes(id) ? list : [...list, id]); setJump(id); setTab('diy'); }} />
            : <WorkGuide directory={directory} open={open} onToggle={id => setOpen(list => list.includes(id) ? list.filter(x => x !== id) : [...list, id])}
              jump={jump} onJumped={() => setJump(null)} onCompanies={id => { setSection(id); show('find'); }} />}
    </div></div>;
}
