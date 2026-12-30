import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { addUser, sendLogin, type Login } from '../api/client';
import { language, t } from '../lib/i18n';

// First page: choose your name and enter the password, or add a new user.
export default function LoginPage({ users, onLogin }: { users: Login['users']; onLogin: (login: Login) => void }) {
  const [chosen, setChosen] = useState(''), [adding, setAdding] = useState(users.length === 0);
  const [name, setName] = useState(''), [password, setPassword] = useState(''), [again, setAgain] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const shown = language();
  useEffect(() => setError(''), [shown]); // an old message would stay in the other language
  const go = (user: string, add: boolean) => { setChosen(user); setAdding(add); setName(''); setPassword(''); setAgain(''); setError(''); };
  const secret = (label: string, value: string, change: (text: string) => void, focus: boolean) =>
    <div className="field"><label>{label}<input type="password" autoComplete={adding ? 'new-password' : 'current-password'} maxLength={6} autoFocus={focus} value={value} onChange={e => change(e.target.value)} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (adding && password !== again) { setError(t('The two passwords are not the same')); return; }
    setBusy(true); setError('');
    (adding ? addUser(name, password) : sendLogin(chosen, password)).then(onLogin)
      .catch(problem => { setError((problem as Error).message); if (!adding) setPassword(''); setBusy(false); });
  };

  if (!adding && !chosen) return <><h1>{t('Who are you?')}</h1><p className="intro">{t('Each user has their own house and money settings.')}</p>
    <div className="choice-grid">{users.map(u => <button key={u.name} className="choice" onClick={() => go(u.name, false)}><b><bdi>{u.name}</bdi></b><div className="tiny">{u.admin ? t('Admin') : t('User')}</div></button>)}
      <button className="choice" onClick={() => go('', true)}><b><UserPlus size={15} /> {t('Add user')}</b><div className="tiny">{t('Name and password')}</div></button></div></>;
  return <form onSubmit={submit}>
    <h1>{adding ? t('Add user') : t('Hello {name}', { name: chosen })}</h1>
    <p className="intro">{!adding ? t('Enter your password.') : users.length ? t('Your name will be on the first page.') : t('You are the first user, so you will be the admin: you choose the collection area and the general values.')}</p>
    {adding && <div className="field"><label>{t('Name')}<input dir="auto" value={name} maxLength={20} autoComplete="username" autoFocus onChange={e => setName(e.target.value)} /></label></div>}
    {secret(adding ? t('Password (4 to 6 characters)') : t('Password'), password, setPassword, !adding)}{adding && secret(t('Password again'), again, setAgain, false)}
    {error && <p className="tag warn">{error}</p>}
    <div className="wizard-footer">{users.length > 0 ? <button type="button" className="btn" onClick={() => go('', false)}>{t('Back')}</button> : <span />}
      <button className="btn primary" disabled={busy || password.length < 4 || adding && name.trim().length < 2}>{adding ? t('Add and log in') : t('Log in')}</button></div>
  </form>;
}
