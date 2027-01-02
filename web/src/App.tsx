import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Building2, Link2, LogOut, NotebookPen, Map as MapIcon, MapPin, MessageCircle, Settings, Shield } from 'lucide-react';
import { getBook, getDistricts, getLogin, getState, logout, saveSettings, type AppState, type Book, type Districts, type Login, type Message } from './api/client';
import LoginPage from './components/LoginPage';
import LanguageChoice from './components/LanguageChoice';
import AiSettings from './components/ai/AiSettings';
import Skeleton from './components/Skeleton';
import Sliding from './components/Sliding';
import SettingsPanel from './components/SettingsPanel';
import { DEFAULT_FINANCE, DEFAULT_VALUES, type Family, type Finance } from './lib/calc';
import { areaName, rememberLanguage, savedLanguage, setLanguage, t, type Language } from './lib/i18n';
import AdminPage from './pages/AdminPage';
import AskPage from './pages/AskPage';
import BookPage from './pages/BookPage';
import CompaniesPage from './pages/CompaniesPage';
import MapPage from './pages/MapPage';
import NotesPage from './pages/NotesPage';
import PlotsPage from './pages/PlotsPage';
import SourcesPage from './pages/SourcesPage';
import Wizard from './pages/Wizard';
import { prioritiesOf } from './lib/score';

const PAGES = [['Map', MapIcon], ['Plots', MapPin], ['Companies', Building2], ['Notes', NotebookPen], ['Book', BookOpen], ['Ask AI', MessageCircle], ['Sources', Link2], ['Settings', Settings], ['Admin', Shield]] as const;
type Page = typeof PAGES[number][0];

// Settings saved before families existed: put the old money values into family 1.
function upgradeFinance(old: Record<string, unknown>) {
  if (old.families || !old.netPerPerson) return old;
  const { applicants, netPerPerson, savings, otherLoans, ...rest } = old as unknown as Family & Record<string, unknown>;
  return { ...rest, families: [{ applicants, netPerPerson, savings, otherLoans }, ...DEFAULT_FINANCE.families.slice(1)] };
}

const Brand = () => <div className="brand" dir="ltr"><span className="brand-mark">e</span><span>eigenland</span></div>;

const merged = (settings: Record<string, unknown>) => {
  // weights = saved before the priority list existed: turned into a list.
  const { weights, ...rest } = upgradeFinance(settings) as Record<string, unknown>;
  return { ...DEFAULT_FINANCE, ...rest, priorities: prioritiesOf(rest.priorities, weights) } as Finance;
};

// Before the login existed, the settings were in this browser. The first login
// of a user with the same name moves them into the account.
const oldKey = (name: string) => `eigenland.settings.${name}`;
function oldSettings(name: string): Finance | null {
  try { const text = localStorage.getItem(oldKey(name)); return text ? merged(JSON.parse(text)) : null; } catch { return null; }
}

export default function App() {
  const [login, setLogin] = useState<Login | null>(null), [error, setError] = useState('');
  const load = () => getLogin().then(l => { setLogin(l); setError(''); }).catch(e => setError((e as Error).message));
  useEffect(() => { load(); }, []);
  const [, redraw] = useState(0);
  if (login?.me) return <Home key={login.me.name} login={login} me={login.me} onLogin={setLogin} onLogout={() => { logout().catch(() => {}).then(load); }} />;
  // Nobody is logged in: use the last language of this browser.
  setLanguage(savedLanguage());
  return <div className="wizard-wrap"><div className="wizard" style={{ maxWidth: 460 }}><Brand /><p className="tagline">{t('Your own land. Your own house. In Germany.')}</p>
    <LanguageChoice onChange={l => { rememberLanguage(l); setError(''); redraw(n => n + 1); }} />
    {error && <p className="tag warn">{error}</p>}
    {login ? <LoginPage key={login.users.length} users={login.users} onLogin={setLogin} /> : !error && <Skeleton />}
  </div></div>;
}

function Home({ login, me, onLogin, onLogout }: { login: Login; me: NonNullable<Login['me']>; onLogin: (login: Login) => void; onLogout: () => void }) {
  const user = me.name;
  // A new user starts with the language of the login page. A saved language wins.
  // Settings with no money values (for example only a language) are not a finished setup.
  const own = me.settings && (me.settings.families || me.settings.netPerPerson) ? me.settings : null;
  const [saved, setSaved] = useState<Finance>(() => own ? merged(own) : oldSettings(user) ?? { ...DEFAULT_FINANCE, language: me.settings?.language as Language | undefined ?? savedLanguage() });
  const [stored, setStored] = useState(!!own); // stored = the server has settings of this user
  setLanguage(saved.language);
  useEffect(() => rememberLanguage(saved.language), [saved.language]);
  const save = (next: Finance) => saveSettings(next).then(() => { setSaved(next); setStored(true); try { localStorage.removeItem(oldKey(user)); } catch { /* private mode */ } });
  const [draft, setDraft] = useState<Finance | null>(null), [wizard, setWizard] = useState(!own && !oldSettings(user));
  const [page, setPage] = useState<Page>('Map');
  // Between the map and the plots: which place to show, and which place was chosen.
  const [view, setView] = useState<{ point: [number, number] | null; plotId?: number }>({ point: null });
  const [chosen, setChosen] = useState<{ id?: number; point: [number, number] } | null>(null);
  const [state, setState] = useState<AppState | null>(null), [districts, setDistricts] = useState<Districts | null>(null), [error, setError] = useState('');

  const [library, setLibrary] = useState<{ book: Book; ai: boolean; changedAt: string | null } | null>(null), [chapter, setChapter] = useState<string | null>(null);
  const [talk, setTalk] = useState<Message[]>([]), [question, setQuestion] = useState('');
  const reads = page === 'Book' || page === 'Ask AI';
  const needsBook = reads || page === 'Sources';
  useEffect(() => { if (needsBook && !library) getBook().then(setLibrary).catch(e => setError((e as Error).message)); }, [needsBook, library]);

  useEffect(() => { if (!own && oldSettings(user)) save(saved).catch(e => setError((e as Error).message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback((next?: AppState) => { (next ? Promise.resolve(next) : getState()).then(s => { setState(s); setError(''); }).catch(e => setError(e.message)); }, []);
  const running = state?.sources.some(s => s.status === 'running');
  useEffect(() => { load(); const timer = setInterval(() => load(), running ? 2000 : 30000); return () => clearInterval(timer); }, [load, running]);
  const version = state?.version;
  useEffect(() => { if (version) getDistricts(version).then(setDistricts).catch(e => setError(e.message)); }, [version]);

  // Save the language and the own places at once. Other values that are not saved stay only
  // in the draft. In the first setup nothing is saved yet: it is saved at the end of it.
  const saving = useRef(Promise.resolve()); // one save after the other, so the last one wins
  const keep = (part: Partial<Finance>) => {
    const next = { ...saved, ...part };
    setSaved(next); setError('');
    if (draft) setDraft({ ...draft, ...part });
    if (stored) saving.current = saving.current.then(() => saveSettings(next)).catch(e => setError((e as Error).message));
  };
  const changeLanguage = (language: Language) => keep({ language });

  const values = { ...DEFAULT_VALUES, ...state?.values }, finance = draft ?? saved;
  if (wizard) return <Wizard initial={saved} values={values} onLanguage={changeLanguage} onDone={f => { save({ ...f, language: saved.language }).then(() => setWizard(false)).catch(e => setError((e as Error).message)); }} error={error} />;

  const settings = { finance, values, testing: draft !== null, onChange: setDraft, onSave: () => { save(finance).then(() => setDraft(null)).catch(e => setError((e as Error).message)); }, onReset: () => setDraft(null) };
  const pages = PAGES.filter(([name]) => name !== 'Admin' || me.admin);
  const buttons = pages.map(([name, Icon]) => <button key={name} className={page === name ? 'active' : ''} onClick={() => { setView({ point: null }); setChosen(null); if (page === 'Book') setChapter(null); setPage(name); }}><Icon size={17} /><span>{t(name)}</span></button>);
  return <div className="app-shell">
    <aside className="sidebar"><Brand /><Sliding className="nav">{buttons}</Sliding><div className="sidebar-bottom"><div className="user-mini"><div className="avatar">{user[0]}</div><div className="user-copy"><b style={{ fontSize: 13 }}><bdi>{user}</bdi></b><small>{me.admin ? t('Admin') : t('User')}</small></div></div></div></aside>
    <main className="main">
      <div className="topbar"><div><div className="eyebrow">{state ? areaName(state.area.label) : '...'}{running && t(' · collecting data ...')}</div><h1>{t(page)}</h1></div><button className="btn" onClick={onLogout}><LogOut size={15} className="mirror" />{t('Switch user')}</button></div>
      {error && <p className="tag warn" style={{ margin: '14px 30px 0' }}>{error}</p>}
      {/* A new key for each page: the page enters softly. The map only fades, its bottom sheet is position:fixed. */}
      <div key={page} className={page === 'Map' ? 'page page-map' : 'page'}>
      {page === 'Settings' ? <div className="content" style={{ maxWidth: 650 }}><LanguageChoice onChange={changeLanguage} /><SettingsPanel {...settings} /><AiSettings admin={me.admin} onKey={() => setLibrary(null)} /><button className="btn" style={{ marginTop: 14 }} onClick={() => setWizard(true)}>{t('Start the setup again')}</button></div>
        : page === 'Plots' ? <PlotsPage user={user} finance={finance} values={values} sources={state?.sources ?? []} start={chosen} onStartUsed={() => setChosen(null)} onShow={(point, plotId) => { setView({ point, plotId }); setPage('Map'); }} /> : page === 'Companies' ? <CompaniesPage /> : page === 'Notes' ? <NotesPage /> : reads ? !library ? <div className="content"><Skeleton cards={3} /></div>
          : page === 'Book' ? <BookPage book={library.book} changedAt={library.changedAt} admin={me.admin} onChanged={() => getBook().then(setLibrary)} open={chapter} onOpen={setChapter} onAsk={text => { setQuestion(text); setPage('Ask AI'); }} />
          : <AskPage {...library} admin={me.admin} talk={talk} onTalk={setTalk} draft={question} onDraft={setQuestion} onOpen={id => { setChapter(id); setPage('Book'); }} onSettings={() => setPage('Settings')} />
        : !state ? <div className="content"><Skeleton cards={3} /></div>
        : page === 'Sources' ? <SourcesPage state={state} book={library?.book ?? null} />
        : page === 'Admin' && me.admin ? !districts ? <div className="content"><Skeleton cards={3} /></div> : <AdminPage login={login} onLogin={onLogin} state={state} districts={districts} values={values} onState={load} />
        : <MapPage state={state} districts={districts} {...settings} view={view} onKeep={keep} onPlot={(point, id) => { setChosen({ point, id }); setPage('Plots'); }} />}
      </div>
    </main>
    <Sliding className="mobile-bottom">{buttons}</Sliding>
  </div>;
}
