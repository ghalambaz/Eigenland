import { useEffect, useState } from 'react';
import { getAi, saveAi, type Ai } from '../../api/client';
import { rich, t } from '../../lib/i18n';

const Command = ({ text, command }: { text: string; command: string }) => <p className="note">{rich(text, { command: <code dir="ltr">{command}</code> })}</p>;

// Settings page: which AI works now, and the switch of the admin.
export default function AiSettings({ admin }: { admin: boolean }) {
  const [ai, setAi] = useState<Ai | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { getAi().then(setAi).catch(e => setError((e as Error).message)); }, []);
  const change = (friends: boolean) => {
    setBusy(true); setError('');
    saveAi(friends).then(getAi).then(setAi).catch(e => setError((e as Error).message)).finally(() => setBusy(false));
  };
  const state = (works: boolean) => <span className={`tag ${works ? '' : 'warn'}`}>{works ? t('works') : t('not available')}</span>;

  return <section className="tile ai-settings"><h2 className="section-title">{t('AI')}</h2>
    {error && <p className="tag warn" role="alert">{error}</p>}
    {!ai ? !error && <p className="tiny" role="status">{t('Loading ...')}</p> : <>
      <div className="ai-state"><span><b>{t('Local')}</b> {ai.local && <small dir="ltr">{ai.localName}</small>}<br /><small>{t('Free, on this computer. For "Describe" in the advisor.')}</small></span>{state(ai.local)}</div>
      <div className="ai-state"><span><b>{t('Claude')}</b><br /><small>{t('By Anthropic. For "Describe", the web search and questions about the book.')}</small></span>{state(ai.claude)}</div>
      {!admin ? (!ai.local || !ai.claude) && <p className="note">{t('Only the admin can set up the AI.')}</p> : <>
        {!ai.local && <Command text="Local AI: run {command} in the project folder." command="make ai-local" />}
        {!ai.helper && <Command text="Claude: run {command} in the project folder." command="make ai-claude" />}
        <label className="advice-check"><input type="checkbox" role="switch" checked={!!ai.friends} disabled={busy} onChange={e => change(e.target.checked)} />{t('Other users may use Claude')}</label>
        <p className="note">{t('Anthropic does not allow that your own Claude login answers questions of other people. So their questions use the API key in the file .env, which costs money. Without a key they use the local AI.')}</p>
        {!ai.key && <p className="tag warn">{t('No API key yet: this switch has no effect.')}</p>}
      </>}
    </>}
  </section>;
}
