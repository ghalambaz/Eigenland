import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { originalBook, uploadBook, type BookResult } from '../api/client';
import { date, serverText, t } from '../lib/i18n';

// Messages without a translation stay English and are read left to right.
const dirOf = (text: string) => /[\u0600-\u06ff]/.test(text) ? undefined : 'ltr';

// Download the book as text files. The admin can change them and upload them again.
export default function BookFiles({ admin, changedAt, onChanged }: { admin: boolean; changedAt: string | null; onChanged: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null), [back, setBack] = useState(false), [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BookResult | null>(null), [error, setError] = useState('');
  const clear = () => { setFile(null); setBack(false); setResult(null); setError(''); };
  const run = (change: () => Promise<BookResult | void>) => {
    clear(); setBusy(true);
    change().then(async done => { await onChanged(); if (done) setResult(done); })
      .catch(e => setError((e as Error).message)).finally(() => setBusy(false));
  };

  return <div className="book-files">
    {changedAt && <p className="note">{t('This is your own version, updated on {date}.', { date: date(changedAt, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>}
    <div className="row">
      <a className="btn" href="/api/book/zip" download><Download size={14} />{t('Download the book (zip)')}</a>
      {admin && <button className="btn" disabled={busy} onClick={() => input.current?.click()}><Upload size={14} />{t('Update the book')}</button>}
      {admin && changedAt && <button className="btn" disabled={busy} onClick={() => { clear(); setBack(true); }}>{t('Back to the original book')}</button>}
    </div>
    {admin && <>
      <input ref={input} type="file" accept=".zip" hidden onChange={e => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) { clear(); setFile(chosen); } }} />
      <p className="tiny">{t('Unpack the zip, change the text files, zip them again and upload. The file how-to.txt explains the format.')}</p></>}
    {(file || back) && <div className="tile">
      {file && <p><b><bdi>{file.name}</bdi></b></p>}
      <p>{file ? t('Replace the book with this file? All users will see the new texts.') : t('Your changes will be deleted. Download the zip first if you want to keep them.')}</p>
      <div className="row"><button className="btn primary" onClick={() => run(file ? () => uploadBook(file) : originalBook)}>{file ? t('Replace') : t('Back to the original book')}</button>
        <button className="btn" onClick={clear}>{t('Cancel')}</button></div></div>}
    {busy && <p className="note" role="status">{t('Changing the book ...')} <progress /></p>}
    {/* The answer is below the buttons: on a phone it must be scrolled into view. */}
    <div aria-live="polite" ref={answer => { if (result || error) answer?.scrollIntoView({ block: 'nearest' }); }}>
      {result && <><p className="advice-why">{t('The book is updated: {chapters} chapters, {words} words.', { chapters: result.chapters, words: result.words })}</p>
        {result.warnings.length > 0 && <><b>{t('Small mistakes, please check:')}</b><ul>{result.warnings.map((w, i) => { const text = serverText(w); return <li key={i} dir={dirOf(text)}>{text}</li>; })}</ul></>}</>}
      {error && <div className="demo-note"><b>{t('The book was not changed.')}</b><p dir={dirOf(error)}>{error}</p></div>}
    </div>
  </div>;
}
