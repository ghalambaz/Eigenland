import { useState } from 'react';
import { setAdmin, type Login } from '../api/client';
import { t } from '../lib/i18n';

// Admin page: who is an admin?
export default function UserList({ login, onLogin }: { login: Login; onLogin: (login: Login) => void }) {
  const [error, setError] = useState('');
  const change = (name: string, admin: boolean) => {
    if (name === login.me?.name && !confirm(t('You will lose your own admin right. Continue?'))) return;
    setAdmin(name, admin).then(l => { setError(''); onLogin(l); }).catch(e => setError((e as Error).message));
  };
  return <div className="tile"><h2 className="section-title">{t('Users')}</h2>
    <p>{t('An admin can change the collection area, the general values and other admins. Salary, savings and loan belong to each user: nobody else can see them in the app, also not an admin.')}</p>
    {error && <p className="tag warn">{error}</p>}
    {login.users.map(u => <div className="source-row" key={u.name}><b><bdi>{u.name}</bdi>{u.name === login.me?.name && t(' (you)')}</b><span className="tag">{u.admin ? t('Admin') : t('User')}</span>
      <button className="btn" onClick={() => change(u.name, !u.admin)}>{u.admin ? t('Make normal user') : t('Make admin')}</button></div>)}
    <p className="tiny">{t('New users add themselves on the first page.')}</p></div>;
}
