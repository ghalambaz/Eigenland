import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Building2, LogOut, Map as MapIcon, MapPin, MessageCircle, Settings, Shield } from 'lucide-react';
import { getDistricts, getLogin, getState, logout, type AppState, type Districts, type Login } from './api/client';
import PinForm from './components/PinForm';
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

const ADMIN = 'Mohammad';

export default function App() {
  const [user, setUser] = useStored('eigenland.user', { name: '' });
  const [wanted, setWanted] = useState(user.name); // the account you clicked
  const [login, setLogin] = useState<Login | null>(null), [error, setError] = useState('');
  useEffect(() => { getLogin().then(setLogin).catch(e => setError((e as Error).message)); }, []);
  const open = (name: string) => { setWanted(name); setUser({ name }); };
  const leave = () => { open(''); logout().then(getLogin).then(setLogin).catch(e => setError((e as Error).message)); };

  if (wanted && (wanted !== ADMIN || login?.loggedIn)) return <Home key={wanted} user={wanted} onLogout={leave} />;
  return <div className="wizard-wrap"><div className="wizard" style={{ maxWidth: 460 }}><Brand /><p className="tagline">Your own land. Your own house. In Germany.</p>
    {error && <p className="tag warn">{error}</p>}
    {wanted === ADMIN ? login ? <PinForm pinSet={login.pinSet} onBack={() => open('')} onDone={() => { setLogin({ pinSet: true, loggedIn: true }); setUser({ name: ADMIN }); }} /> : !error && <p className="intro">Loading ...</p>
      : <><h1>Who are you?</h1>
        <p className="intro">Each user has their own house and money settings.</p>
        <div className="choice-grid">{[ADMIN, 'Friend'].map(name => <button key={name} className="choice" onClick={() => name === ADMIN ? setWanted(name) : open(name)}><b>{name}</b><div className="tiny">{name === ADMIN ? 'Admin · needs a PIN' : 'User'}</div></button>)}</div></>}
  </div></div>;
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
  const pages = PAGES.filter(([name]) => name !== 'Admin' || user === ADMIN);
  const buttons = pages.map(([name, Icon]) => <button key={name} className={page === name ? 'active' : ''} onClick={() => setPage(name)}><Icon size={17} /><span>{name}</span></button>);
  return <div className="app-shell">
    <aside className="sidebar"><Brand /><div className="nav">{buttons}</div><div className="sidebar-bottom"><div className="user-mini"><div className="avatar">{user[0]}</div><div className="user-copy"><b style={{ fontSize: 13 }}>{user}</b><small>{user === ADMIN ? 'Admin' : 'User'}</small></div></div></div></aside>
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
