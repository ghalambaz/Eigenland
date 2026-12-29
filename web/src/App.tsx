import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Building2, LogOut, Map as MapIcon, MapPin, MessageCircle, Settings, Shield } from 'lucide-react';
import { getDistricts, getState, type AppState, type Districts } from './api/client';
import SettingsPanel from './components/SettingsPanel';
import { DEFAULT_FINANCE, DEFAULT_VALUES, type Family, type Finance } from './lib/calc';
import { isStored, useStored } from './lib/store';
import AdminPage from './pages/AdminPage';
import { Chat, Companies, Knowledge, Plots } from './pages/DemoPages';
import MapPage from './pages/MapPage';
import Wizard from './pages/Wizard';

const PAGES = [['Map', MapIcon], ['Plots', MapPin], ['Companies', Building2], ['Knowledge', BookOpen], ['Chat', MessageCircle], ['Settings', Settings], ['Admin', Shield]] as const;
type Page = typeof PAGES[number][0];

// Settings saved before families existed: put the old money values into family 1.
function upgradeFinance(old: Record<string, unknown>) {
  if (old.families) return old;
  const { applicants, netPerPerson, savings, otherLoans, ...rest } = old as unknown as Family & Record<string, unknown>;
  return { ...rest, families: [{ applicants, netPerPerson, savings, otherLoans }, ...DEFAULT_FINANCE.families.slice(1)] };
}

const Brand = () => <div className="brand"><span className="brand-mark">e</span><span>eigenland</span></div>;

export default function App() {
  const [login, setLogin] = useStored('eigenland.user', { name: '' });
  if (!login.name) return <div className="wizard-wrap"><div className="wizard" style={{ maxWidth: 460 }}><Brand /><p className="tagline">Your own land. Your own house. In Germany.</p><h1>Who are you?</h1>
    <p className="intro">Each user has their own house and money settings. Real login with a password comes in phase P3.</p>
    <div className="choice-grid">{['Mohammad', 'Friend'].map(name => <button key={name} className="choice" onClick={() => setLogin({ name })}><b>{name}</b><div className="tiny">{name === 'Mohammad' ? 'Admin' : 'User'}</div></button>)}</div></div></div>;
  return <Home key={login.name} user={login.name} onLogout={() => setLogin({ name: '' })} />;
}

function Home({ user, onLogout }: { user: string; onLogout: () => void }) {
  const key = `eigenland.settings.${user}`;
  const [saved, setSaved] = useStored<Finance>(key, DEFAULT_FINANCE, upgradeFinance);
  const [draft, setDraft] = useState<Finance | null>(null), [wizard, setWizard] = useState(!isStored(key));
  const [page, setPage] = useState<Page>('Map');
  const [state, setState] = useState<AppState | null>(null), [districts, setDistricts] = useState<Districts | null>(null), [error, setError] = useState('');

  const load = useCallback((next?: AppState) => { (next ? Promise.resolve(next) : getState()).then(s => { setState(s); setError(''); }).catch(e => setError(e.message)); }, []);
  const running = state?.sources.some(s => s.status === 'running');
  useEffect(() => { load(); const timer = setInterval(() => load(), running ? 2000 : 30000); return () => clearInterval(timer); }, [load, running]);
  const version = state && state.area.updatedAt + state.sources.map(s => s.lastOk).join();
  useEffect(() => { if (version) getDistricts().then(setDistricts).catch(e => setError(e.message)); }, [version]);

  const values = { ...DEFAULT_VALUES, ...state?.values }, finance = draft ?? saved;
  if (wizard) return <Wizard initial={saved} values={values} onDone={f => { setSaved(f); setWizard(false); }} />;

  const settings = { finance, values, testing: draft !== null, onChange: setDraft, onSave: () => { setSaved(finance); setDraft(null); }, onReset: () => setDraft(null) };
  const pages = PAGES.filter(([name]) => name !== 'Admin' || user === 'Mohammad');
  const buttons = pages.map(([name, Icon]) => <button key={name} className={page === name ? 'active' : ''} onClick={() => setPage(name)}><Icon size={17} /><span>{name}</span></button>);
  return <div className="app-shell">
    <aside className="sidebar"><Brand /><div className="nav">{buttons}</div><div className="sidebar-bottom"><div className="user-mini"><div className="avatar">{user[0]}</div><div className="user-copy"><b style={{ fontSize: 13 }}>{user}</b><small>{user === 'Mohammad' ? 'Admin' : 'User'}</small></div></div></div></aside>
    <main className="main">
      <div className="topbar"><div><div className="eyebrow">{state?.area.label ?? '...'}{running && ' · collecting data ...'}</div><h1>{page}</h1></div><button className="btn" onClick={onLogout}><LogOut size={15} />Switch user</button></div>
      {error && <p className="tag warn" style={{ margin: '14px 30px 0' }}>{error}</p>}
      {page === 'Settings' ? <div className="content" style={{ maxWidth: 650 }}><SettingsPanel {...settings} /><button className="btn" style={{ marginTop: 14 }} onClick={() => setWizard(true)}>Start the setup again</button></div>
        : page === 'Plots' ? <Plots user={user} finance={finance} values={values} /> : page === 'Companies' ? <Companies /> : page === 'Knowledge' ? <Knowledge /> : page === 'Chat' ? <Chat />
        : !state || !districts ? <div className="empty">Loading ...</div>
        : page === 'Admin' ? <AdminPage state={state} districts={districts} values={values} onState={load} />
        : <MapPage state={state} districts={districts} {...settings} />}
    </main>
    <div className="mobile-bottom">{buttons}</div>
  </div>;
}
