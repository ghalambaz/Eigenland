import { useState } from 'react';
import { sendPin } from '../api/client';

// The first login sets the PIN, later logins check it.
export default function PinForm({ pinSet, onDone, onBack }: { pinSet: boolean; onDone: () => void; onBack: () => void }) {
  const [pin, setPin] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const field = (label: string, value: string, change: (text: string) => void, first: boolean) =>
    <div className="field"><label>{label}<input type="password" inputMode="numeric" autoComplete={pinSet ? 'current-password' : 'new-password'} maxLength={12} autoFocus={first}
      value={value} onChange={e => change(e.target.value.replace(/\D/g, ''))} /></label></div>;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinSet && pin !== again) { setError('The two PINs are not the same'); return; }
    setBusy(true); setError('');
    sendPin(pin).then(onDone).catch(problem => { setError((problem as Error).message); setPin(''); setAgain(''); }).finally(() => setBusy(false));
  };
  return <form onSubmit={submit}>
    <h1>{pinSet ? 'Enter your PIN' : 'Choose a PIN'}</h1>
    <p className="intro">{pinSet ? 'The account Mohammad is the admin.' : 'You need it from now on to open the account Mohammad. Use 4 to 12 digits.'}</p>
    {field('PIN', pin, setPin, true)}{!pinSet && field('PIN again', again, setAgain, false)}
    {error && <p className="tag warn">{error}</p>}
    <div className="wizard-footer"><button type="button" className="btn" onClick={onBack}>Back</button>
      <button className="btn primary" disabled={busy || pin.length < 4}>{pinSet ? 'Log in' : 'Save PIN'}</button></div>
  </form>;
}
