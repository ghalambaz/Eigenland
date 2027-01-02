import { useEffect, useState, type FormEvent } from 'react';
import { deleteKey, getAi, saveKey, type Ai } from '../../api/client';
import { rich, t } from '../../lib/i18n';
import KeyHelp from './KeyHelp';

const Command = ({ text, command }: { text: string; command: string }) => <p className="note">{rich(text, { command: <code dir="ltr">{command}</code> })}</p>;

// Settings page: which AI works now, and the own API key of this user.
// The key stays only in the input until it is saved: never in localStorage or a log.
export default function AiSettings({ admin, onKey }: { admin: boolean; onKey: () => void }) {
  const [ai, setAi] = useState<Ai | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [key, setKey] = useState(''), [replacing, setReplacing] = useState(false), [deleted, setDeleted] = useState(false);
  useEffect(() => { getAi().then(setAi).catch(e => setError((e as Error).message)); }, []);
  // onKey: the book must be loaded again, it says if questions work.
  const change = (work: Promise<void>, done: () => void) => {
    setBusy(true); setError(''); setDeleted(false);
    work.then(() => { done(); onKey(); return getAi().then(setAi); }).catch(e => setError((e as Error).message)).finally(() => setBusy(false));
  };
  const save = (e: FormEvent) => { e.preventDefault(); if (key.trim() && !busy) change(saveKey(key.trim()), () => { setKey(''); setReplacing(false); }); };
  const remove = () => change(deleteKey(), () => { setKey(''); setReplacing(false); setDeleted(true); });
  const state = (works: boolean) => <span className={`tag ${works ? '' : 'warn'}`}>{works ? t('works') : t('not available')}</span>;

  return <section className="tile ai-settings"><h2 className="section-title">{t('AI')}</h2>
    {!ai ? error ? <p className="tag warn" role="alert">{error}</p> : <p className="tiny" role="status">{t('Loading ...')}</p> : <>
      <div className="ai-state"><span><b>{t('Local')}</b> {ai.local && <small dir="ltr">{ai.localName}</small>}<br /><small>{t('Free, private, on this computer. For "Describe" in the advisor.')}</small></span>{state(ai.local)}</div>
      <div className="ai-state"><span><b>{t('Claude')}</b><br /><small>{t('By Anthropic, with your own API key. For "Describe", the web search and questions about the book.')}</small></span>{state(ai.claude)}</div>
      {ai.keyEnd && <>
        <p className="note">{rich('Your key: {key}', { key: <bdi dir="ltr">sk-ant-…{ai.keyEnd}</bdi> })}</p>
        <div className="row">{!replacing && <button type="button" className="btn" disabled={busy} onClick={() => { setReplacing(true); setError(''); }}>{t('Replace the key')}</button>}
          <button type="button" className="btn" disabled={busy} onClick={remove}>{t('Delete the key')}</button></div>
      </>}
      {deleted && <p className="note" role="status">{t('The key is deleted from this app. If it should stop working everywhere, also disable or delete it at Anthropic.')}</p>}
      {(!ai.keyEnd || replacing) && <form onSubmit={save}>
        <div className="field"><label htmlFor="ai-key">{t('Your API key of Anthropic')}</label>
          <input id="ai-key" type="password" autoComplete="off" spellCheck={false} dir="ltr" placeholder="sk-ant-api..." value={key} disabled={busy} onChange={e => setKey(e.target.value)} /></div>
        <div className="row"><button className="btn primary" disabled={busy || !key.trim()}>{busy ? t('Checking the key ...') : t('Save the key')}</button>
          {replacing && <button type="button" className="btn" disabled={busy} onClick={() => { setReplacing(false); setKey(''); setError(''); }}>{t('Cancel')}</button>}</div>
      </form>}
      {error && <p className="tag warn" role="alert">{error}</p>}
      {admin && ai.helper && !ai.keyEnd && <p className="note">{t('Now your Claude Code login on this computer is used, only for you, the admin. If you save your own key, the key is used instead.')}</p>}
      <p className="tiny">{t('The key is saved in the database on this computer, also in its backups. Other users never see it, but the owner of this computer can read it. Use a key only for this app, with a spending limit. In your home network the connection is not encrypted.')}</p>
      <KeyHelp />
      {!admin ? !ai.local && <p className="note">{t('Only the admin can install the local AI.')}</p> : <>
        {!ai.local && <Command text="Local AI: run {command} in the project folder." command="make ai-local" />}
        {!ai.helper && !ai.keyEnd && <Command text="Without a key: to use your Claude Code login on this computer (only for you, the admin), run {command} in the project folder." command="make ai-claude" />}
      </>}
    </>}
  </section>;
}
