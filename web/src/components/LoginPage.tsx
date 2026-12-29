import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { addUser, sendLogin, type Login } from '../api/client';

// First page: choose your name and enter the password, or add a new user.
export default function LoginPage({ users, onLogin }: { users: Login['users']; onLogin: (login: Login) => void }) {
  const [chosen, setChosen] = useState(''), [adding, setAdding] = useState(users.length === 0);
  const [name, setName] = useState(''), [password, setPassword] = useState(''), [again, setAgain] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const go = (user: string, add: boolean) => { setChosen(user); setAdding(add); setName(''); setPassword(''); setAgain(''); setError(''); };
  const secret = (label: string, value: string, change: (text: string) => void, focus: boolean) =>
    <div className="field"><label>{label}<input type="password" autoComplete={adding ? 'new-password' : 'current-password'} maxLength={6} autoFocus={focus} value={value} onChange={e => change(e.target.value)} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (adding && password !== again) { setError('The two passwords are not the same'); return; }
    setBusy(true); setError('');
    (adding ? addUser(name, password) : sendLogin(chosen, password)).then(onLogin)
      .catch(problem => { setError((problem as Error).message); if (!adding) setPassword(''); setBusy(false); });
  };

  if (!adding && !chosen) return <><h1>Who are you?</h1><p className="intro">Each user has their own house and money settings.</p>
    <div className="choice-grid">{users.map(u => <button key={u.name} className="choice" onClick={() => go(u.name, false)}><b>{u.name}</b><div className="tiny">{u.admin ? 'Admin' : 'User'}</div></button>)}
      <button className="choice" onClick={() => go('', true)}><b><UserPlus size={15} /> Add user</b><div className="tiny">Name and password</div></button></div></>;
  return <form onSubmit={submit}>
    <h1>{adding ? 'Add user' : `Hello ${chosen}`}</h1>
    <p className="intro">{!adding ? 'Enter your password.' : users.length ? 'Your name will be on the first page.' : 'You are the first user, so you will be the admin: you choose the collection area and the general values.'}</p>
    {adding && <div className="field"><label>Name<input value={name} maxLength={20} autoComplete="username" autoFocus onChange={e => setName(e.target.value)} /></label></div>}
    {secret(adding ? 'Password (4 to 6 characters)' : 'Password', password, setPassword, !adding)}{adding && secret('Password again', again, setAgain, false)}
    {error && <p className="tag warn">{error}</p>}
    <div className="wizard-footer">{users.length > 0 ? <button type="button" className="btn" onClick={() => go('', false)}>Back</button> : <span />}
      <button className="btn primary" disabled={busy || password.length < 4 || adding && name.trim().length < 2}>{adding ? 'Add and log in' : 'Log in'}</button></div>
  </form>;
}
