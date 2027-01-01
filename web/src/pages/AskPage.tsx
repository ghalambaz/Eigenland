import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Send } from 'lucide-react';
import { ask, type Book, type Message } from '../api/client';
import RichText, { type ChapterLinks } from '../lib/richText';
import { rich, t } from '../lib/i18n';

const IDEAS = ['How can I pay less purchase tax?', 'What does "Bereitstellungszinsen" mean?', 'با واحد دوم چقدر مالیات کم می‌شود؟', 'Which house type is cheapest for two families?'];
const farsi = (text: string) => /[\u0600-\u06ff]/.test(text);

// The talk lives in App, so it stays when you open a chapter and come back.
export default function AskPage({ book, ai, admin, talk, onTalk, draft, onDraft, onOpen }: { book: Book; ai: boolean; admin: boolean; talk: Message[]; onTalk: (talk: Message[]) => void; draft: string; onDraft: (text: string) => void; onOpen: (id: string) => void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const box = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, []); // el = element
  useEffect(() => { if (talk.length) end.current?.scrollIntoView({ block: 'nearest' }); }, [talk.length, busy]);
  const links = (fa: boolean): ChapterLinks => ({ open: onOpen, title: id => book.parts.flatMap(p => p.chapters).find(c => c.id === id)?.title[fa ? 'fa' : 'en'] });
  const send = (text: string) => {
    const content = text.trim();
    if (!content || busy) return;
    const next: Message[] = [...talk, { role: 'user', content }];
    setBusy(true); setError('');
    // The last 10 questions and answers are enough, and cost less.
    ask(next.slice(-21)).then(answer => { onTalk([...next, { role: 'assistant', content: answer }]); onDraft(''); })
      .catch(e => { setError((e as Error).message); onDraft(content); }).finally(() => setBusy(false));
  };

  if (!ai) return <div className="content" style={{ maxWidth: 750 }}><div className="tile"><h2 className="section-title">{t('Connect the AI first')}</h2>
    {!admin ? <p>{t('The book and its search work without AI. For questions, the admin must open the AI for other users (Settings, part "AI").')}</p> : <>
      <p>{t('The book and its search work without AI. For questions, connect Claude in one of two ways.')}</p>
      <h3>{t('With your Claude Code login on this computer')}</h3>
      <p>{rich('In the project folder, run {command} and reload this page. This works only for you, the admin.', { command: <code dir="ltr">make ai-claude</code> })}</p>
      <h3>{t('With an API key (you pay for each question, usually a few cents)')}</h3>
      <ol className="ask-steps"><li>{rich('Open {link}, create a key and set a monthly limit.', { link: <a href="https://platform.claude.com" target="_blank" rel="noreferrer">platform.claude.com</a> })}</li>
        <li>{rich('In the project folder, write this line into the file {file} (create the file if it is missing):', { file: <code dir="ltr">.env</code> })}<pre className="letter" dir="ltr">ANTHROPIC_API_KEY=your-key</pre></li>
        <li>{rich('Run {command} and reload this page.', { command: <code dir="ltr">make restart</code> })}</li></ol>
      <p className="tiny">{t('Never send the key to anybody, also not in a chat. Git ignores the file .env.')}</p></>}</div></div>;

  return <div className="content" style={{ maxWidth: 820 }}><div className="tile">
    <div className="row" style={{ justifyContent: 'space-between' }}><h2 className="section-title">{t('Ask the book')}</h2>{talk.length > 0 && <button className="btn" disabled={busy} onClick={() => { onTalk([]); setError(''); }}><RotateCcw size={14} />{t('New talk')}</button>}</div>
    <p className="tiny">{t('Write in English, Farsi or German. Only your questions and the book go to the AI service (Anthropic), not your salary, savings or plots. The AI can make mistakes, so open the named chapters.')}</p>
    {talk.length === 0 && !busy && <div className="row" style={{ margin: '16px 0' }}>{IDEAS.map(idea => <button key={idea} className="btn" dir="auto" onClick={() => send(t(idea))}>{t(idea)}</button>)}</div>}
    <div aria-live="polite">{talk.map((m, i) => { const fa = farsi(m.content); return <div key={i} className={`chat-bubble ${m.role === 'user' ? 'user' : 'answer'}`} dir={fa ? 'rtl' : 'ltr'}>{m.role === 'user' ? m.content : <RichText text={m.content} dir={fa ? 'rtl' : 'ltr'} links={links(fa)} />}</div>; })}
      {busy && <div className="chat-bubble">{t('Reading the book ... this can take half a minute.')}</div>}</div>
    {error && <p className="tag warn">{error}</p>}<div ref={end} />
    <form className="row ask-form" onSubmit={e => { e.preventDefault(); send(draft); }}><textarea ref={box} value={draft} maxLength={2000} rows={2} dir="auto" aria-label={t('Your question')} onChange={e => onDraft(e.target.value)} placeholder={t('Ask a question ...')}
      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(draft); } }} /><button className="btn primary" disabled={busy || !draft.trim()}><Send size={15} className="mirror" />{t('Send')}</button></form></div></div>;
}
