import { useState } from 'react';
import { setAdmin, type Login } from '../api/client';

// Admin page: who is an admin?
export default function UserList({ login, onLogin }: { login: Login; onLogin: (login: Login) => void }) {
  const [error, setError] = useState('');
  const change = (name: string, admin: boolean) => {
    if (name === login.me?.name && !confirm('You will lose your own admin right. Continue?')) return;
    setAdmin(name, admin).then(l => { setError(''); onLogin(l); }).catch(e => setError((e as Error).message));
  };
  return <div className="tile"><h2 className="section-title">Users</h2>
    <p>An admin can change the collection area, the general values and other admins. Salary, savings and loan belong to each user: nobody else can see them in the app, also not an admin.</p>
    {error && <p className="tag warn">{error}</p>}
    {login.users.map(u => <div className="source-row" key={u.name}><b>{u.name}{u.name === login.me?.name && ' (you)'}</b><span className="tag">{u.admin ? 'Admin' : 'User'}</span>
      <button className="btn" onClick={() => change(u.name, !u.admin)}>{u.admin ? 'Make normal user' : 'Make admin'}</button></div>)}
    <p className="tiny">New users add themselves on the first page.</p></div>;
}
