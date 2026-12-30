import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bold, Eye, Heading, List, Pencil, Quote, SquarePen, Trash2 } from 'lucide-react';
import { deleteNote, getNotes, saveNote, type Note, type NoteInput } from '../api/client';
import RichText, { minutes, preview } from '../lib/richText';
import { date, t } from '../lib/i18n';

const day = (text: string) => date(text, { day: 'numeric', month: 'short', year: 'numeric' });
const Byline = ({ note }: { note: Note }) => <div className="byline"><span className="avatar">{(note.by ?? '?')[0]}</span><span><bdi>{note.by ?? t('Unknown')}</bdi> · {day(note.updatedAt)} · {t('{n} min read', { n: minutes(note.body) })}</span>{!note.published && <span className="tag warn">{t('Draft · only you')}</span>}</div>;

// Stories like on Medium: a list, a calm reading page and a simple editor.
export default function NotesPage() {
  const [notes, setNotes] = useState<Note[] | null>(null), [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<{ id?: number; data: NoteInput } | null>(null), [error, setError] = useState('');
  const load = () => getNotes().then(n => { setNotes(n); setError(''); }).catch(e => setError((e as Error).message));
  useEffect(() => { load(); }, []);
  useEffect(() => { scrollTo(0, 0); }, [open, draft === null]);
  const note = notes?.find(n => n.id === open);

  if (draft) return <Editor start={draft.data} onCancel={() => setDraft(null)} onSave={data => saveNote(data, draft.id).then(load).then(() => setDraft(null))} />;
  if (note) return <article className="story"><button className="btn" onClick={() => setOpen(null)}><ArrowLeft size={14} className="mirror" />{t('All notes')}</button>
    {error && <p className="tag warn">{error}</p>}
    <h1 dir="auto">{note.title}</h1><Byline note={note} /><div className="story-text"><RichText text={note.body} /></div>
    <div className="row">{note.mine && <button className="btn" onClick={() => setDraft({ id: note.id, data: { title: note.title, body: note.body, published: note.published } })}><Pencil size={14} />{t('Edit')}</button>}
      {note.canDelete && <button className="btn" onClick={() => confirm(t('Delete "{title}"?', { title: note.title })) && deleteNote(note.id).then(() => { setOpen(null); load(); }).catch(e => setError((e as Error).message))}><Trash2 size={14} />{t('Delete')}</button>}</div></article>;
  return <div className="story">
    <div className="row" style={{ justifyContent: 'space-between' }}><h2 className="section-title">{t('Notes of all users')}</h2><button className="btn primary" onClick={() => setDraft({ data: { title: '', body: '', published: false } })}><SquarePen size={15} />{t('Write')}</button></div>
    {error && <p className="tag warn">{error}</p>}
    {notes?.length === 0 && <div className="empty">{t('No notes yet. Click Write and start the first one.')}</div>}
    {notes?.map(n => <button key={n.id} className="story-card" onClick={() => setOpen(n.id)}><Byline note={n} /><h3 dir="auto">{n.title}</h3><p dir="auto">{preview(n.body)}</p></button>)}</div>;
}

function Editor({ start, onSave, onCancel }: { start: NoteInput; onSave: (data: NoteInput) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(start.title), [body, setBody] = useState(start.body), [look, setLook] = useState(false);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const changed = title !== start.title || body !== start.body;
  useEffect(() => { if (box.current) { box.current.style.height = 'auto'; box.current.style.height = `${box.current.scrollHeight}px`; } }, [body, look]);
  useEffect(() => { // ask before the browser closes with text that is not saved
    if (!changed) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', ask); return () => removeEventListener('beforeunload', ask);
  }, [changed]);
  // Put a mark around the selected text, or in front of the line.
  const mark = (sign: string, around = false) => {
    const el = box.current!, from = el.selectionStart, to = el.selectionEnd; // el = element
    const lineStart = body.lastIndexOf('\n', from - 1) + 1;
    const word = t('bold');
    const next = around ? `${body.slice(0, from)}${sign}${body.slice(from, to) || word}${sign}${body.slice(to)}` : `${body.slice(0, lineStart)}${sign}${body.slice(lineStart)}`;
    const cursor = around ? to + sign.length * 2 + (from === to ? word.length : 0) : to + sign.length;
    setBody(next); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(cursor, cursor); });
  };
  const save = (published: boolean) => { setBusy(true); setError(''); onSave({ title, body, published }).catch(e => { setError((e as Error).message); setBusy(false); }); };
  const tool = (Icon: typeof Bold, label: string, action: () => void) => <button type="button" className="btn" title={t(label)} aria-label={t(label)} disabled={look} onClick={action}><Icon size={15} /></button>;
  return <div className="story">
    <div className="row" style={{ justifyContent: 'space-between' }}><button className="btn" onClick={() => (!changed || confirm(t('Leave without saving?'))) && onCancel()}><ArrowLeft size={14} className="mirror" />{t('Back')}</button>
      <div className="row"><button className="btn" disabled={busy || !title.trim()} onClick={() => save(false)}>{t('Save as draft')}</button><button className="btn primary" disabled={busy || !title.trim()} onClick={() => save(true)}>{t('Publish')}</button></div></div>
    {error && <p className="tag warn">{error}</p>}
    <div className="row tools">{tool(Heading, 'Heading', () => mark('## '))}{tool(Bold, 'Bold', () => mark('**', true))}{tool(List, 'List', () => mark('- '))}{tool(Quote, 'Quote', () => mark('> '))}
      <button type="button" className={`btn ${look ? 'soft' : ''}`} onClick={() => setLook(!look)}><Eye size={15} />{look ? t('Keep writing') : t('Preview')}</button></div>
    {look ? <><h1 dir="auto">{title || t('Title')}</h1><div className="story-text"><RichText text={body} /></div></>
      : <><input className="write-title" dir="auto" autoFocus maxLength={150} placeholder={t('Title')} aria-label={t('Title')} value={title} onChange={e => setTitle(e.target.value)} />
        <textarea ref={box} className="write-body" dir="auto" placeholder={t('Tell your story ...')} aria-label={t('Text')} value={body} onChange={e => setBody(e.target.value)} /></>}
    <p className="tiny">{t('Publish: all users can read it. Draft: only you.')}</p></div>;
}
