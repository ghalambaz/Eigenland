import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, List, MessageCircle, Search } from 'lucide-react';
import type { Book, Chapter, Title } from '../api/client';
import BookFiles from '../components/BookFiles';
import { savedLang, saveLang, searchBook, searchWords, shown, type Lang } from '../lib/book';
import RichText, { minutes, type ChapterLinks } from '../lib/richText';
import { date, language, t } from '../lib/i18n';

const LANGS: [Lang, string][] = [['en', 'English'], ['fa', 'فارسی'], ['both', 'Both']];
const day = (text: string) => date(text, { day: 'numeric', month: 'long', year: 'numeric' });
const old = (checked: string) => Date.now() - new Date(checked).getTime() > 182 * 24 * 3600 * 1000; // about 6 months

function Words({ words, dir }: { words: Title[]; dir: 'ltr' | 'rtl' }) {
  return <div className="table-wrap" dir={dir}><table className="book-table"><thead><tr><th>Deutsch</th><th>English</th><th>فارسی</th></tr></thead>
    <tbody>{words.map(w => <tr key={w.de}><td><b><bdi>{w.de}</bdi></b></td><td><bdi>{w.en}</bdi></td><td lang="fa" dir="rtl">{w.fa}</td></tr>)}</tbody></table></div>;
}

export default function BookPage({ book, changedAt, admin, onChanged, open, onOpen, onAsk }: {
  book: Book; changedAt: string | null; admin: boolean; onChanged: () => Promise<void>; open: string | null; onOpen: (id: string | null) => void; onAsk: (question: string) => void }) {
  const [lang, setLang] = useState(savedLang), [query, setQuery] = useState('');
  const chapters = useMemo(() => book.parts.flatMap(p => p.chapters.map(chapter => ({ chapter, part: p.title }))), [book]);
  const at = chapters.findIndex(c => c.chapter.id === open), now = chapters[at];
  useEffect(() => { scrollTo(0, 0); }, [open]);
  const main = lang === 'fa' ? 'fa' : 'en'; // language of the titles
  const go = (id: string | null) => { setQuery(''); onOpen(id); };
  const choose = (next: Lang) => { setLang(next); saveLang(next); };

  const top = <div className="book-top">
    <div className="book-search"><Search size={16} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search: tax, Steuer, مالیات ...')} aria-label={t('Search in the book')} dir="auto" /></div>
    <div className="row" role="group" aria-label={t('Language')}>{LANGS.map(([key, name]) => <button key={key} className={`btn ${lang === key ? 'primary' : ''}`} aria-pressed={lang === key} onClick={() => choose(key)}>{t(name)}</button>)}</div></div>;

  if (query.trim()) {
    const hits = searchBook(book, query), words = searchWords(book.words, query);
    return <div className="book">{top}
      <p className="tiny">{t('{chapters} chapters and {words} words found', { chapters: hits.length, words: words.length })}</p>
      {hits.length + words.length === 0 && <div className="empty">{t('Nothing found. Try one short word, or ask the AI.')}<br /><button className="btn" style={{ marginTop: 14 }} onClick={() => onAsk(query)}><MessageCircle size={14} />{t('Ask AI')}</button></div>}
      {words.length > 0 && words.length <= 8 && <Words words={words} dir="ltr" />}
      {hits.map(({ chapter, part, text, fa }) => <button key={chapter.id} className="story-card" onClick={() => { if (fa && lang === 'en') choose('fa'); go(chapter.id); }}>
        <span className="eyebrow" dir="auto">{part[main]}</span><h3 dir={fa || main === 'fa' ? 'rtl' : 'ltr'}>{chapter.title[fa ? 'fa' : main]}</h3><p dir={fa ? 'rtl' : 'ltr'}>{text}</p></button>)}</div>;
  }
  if (now) return <div className="book">{top}<Reader book={book} chapter={now.chapter} part={now.part} lang={lang} onOpen={go} onAsk={onAsk} />
    <div className="book-turn">{[[at - 1, 'Before'], [at + 1, 'Next']].map(([i, name]) => { const c = chapters[i as number]?.chapter; return c ? <button key={name} className="btn" onClick={() => go(c.id)}>{name === 'Before' && <ArrowLeft size={14} className="mirror" />}<span>{t(name as string)}: <bdi>{c.title[main]}</bdi></span>{name === 'Next' && <ArrowRight size={14} className="mirror" />}</button> : <span key={name} />; })}</div></div>;

  const dir = main === 'fa' ? 'rtl' : 'ltr';
  return <div className="book">{top}
    <div dir={dir} lang={main}><h2 className="book-title">{main === 'fa' ? 'کتاب خانه‌سازی در آلمان' : 'Build your house in Germany'}</h2>
      <p className="intro">{main === 'fa' ? 'از پیدا کردن زمین تا مالیات، با زبان ساده و واژه‌های آلمانی.' : 'From finding land to saving tax, in simple words, with the German terms.'}</p></div>
    <button className="btn primary" dir={dir} onClick={() => go('my-plan')}>{main === 'fa' ? 'وقت کم دارید؟ از برنامه هوشمند شروع کنید' : 'Short of time? Start with the smart plan'}</button>
    {book.parts.map((p, i) => <section key={p.title.de} className="book-part" dir={dir} lang={main}><h3><span>{main === 'fa' ? (i + 1).toLocaleString('fa') : i + 1}</span>{p.title[main]} <small><bdi>{p.title.de}</bdi></small></h3>
      <ol>{p.chapters.map(c => <li key={c.id}><button onClick={() => go(c.id)}><b>{c.title[main]}</b><small><bdi>{c.title.de}</bdi></small></button></li>)}</ol></section>)}
    <Legend checked={book.checked} fa={main === 'fa'} />
    <BookFiles admin={admin} changedAt={changedAt} onChanged={onChanged} /></div>;
}

function Legend({ checked, fa }: { checked: string; fa: boolean }) {
  return <div className="demo-note" dir={fa ? 'rtl' : 'ltr'} style={{ marginTop: 26 }}>
    {old(checked) && <p><b>{fa ? 'این کتاب بیش از ۶ ماه پیش بررسی شده است. عددها را دوباره بررسی کنید.' : 'This book was checked more than 6 months ago. Please check the numbers again.'}</b></p>}
    {fa ? <>بررسی با منبع‌ها: <bdi>{day(checked)}</bdi>. علامت <b>≈</b> یعنی مقدار راهنما بر اساس تجربه عمومی، بدون منبع. اینجا همیشه پیشنهاد واقعی بگیرید. این کتاب اطلاعات عمومی است و جای مشاور مالیاتی، وکیل یا بانک را نمی‌گیرد.</>
      : <>Compared with the sources on {day(checked)}. The sign <b>≈</b> means: a guide value from general experience, without a source. Always get a real offer for it. The book is general information and does not replace a tax advisor, a lawyer or a bank.</>}</div>;
}

function Reader({ book, chapter, part, lang, onOpen, onAsk }: { book: Book; chapter: Chapter; part: Title; lang: Lang; onOpen: (id: string | null) => void; onAsk: (question: string) => void }) {
  const show: ('en' | 'fa')[] = lang === 'both' ? ['en', 'fa'] : [lang];
  const column = (l: 'en' | 'fa') => {
    const dir = l === 'fa' ? 'rtl' : 'ltr';
    const links: ChapterLinks = { words: book.words, lang: l, open: onOpen, title: id => book.parts.flatMap(p => p.chapters).find(c => c.id === id)?.title[l] };
    return <article key={l} lang={l} dir={dir}><span className="eyebrow">{part[l]}</span><h1>{chapter.title[l]}</h1>
      <div className="byline"><span><b><bdi>{chapter.title.de}</bdi></b> · {l === 'fa' ? `${minutes(shown(chapter.text.fa)).toLocaleString('fa')} دقیقه` : `${minutes(shown(chapter.text.en))} min read`}</span></div>
      <div className="story-text"><RichText text={chapter.text[l].replace('@words', '')} dir={dir} links={links} />{chapter.text[l].includes('@words') && <Words words={book.words} dir={dir} />}</div></article>;
  };
  return <><div className="row" style={{ margin: '4px 0 20px' }}><button className="btn" onClick={() => onOpen(null)}><List size={14} />{t('Contents')}</button><button className="btn" onClick={() => onAsk(t('About "{title}" ({de}): ', { title: language() === 'fa' ? chapter.title.fa : chapter.title.en, de: chapter.title.de }))}><MessageCircle size={14} />{t('Ask AI about this')}</button></div>
    <div className={show.length > 1 ? 'book-both' : 'book-one'}>{show.map(column)}</div>
    {chapter.sources.length > 0 && <div className="book-sources"><h4>{t('Sources, checked {date}', { date: day(book.checked) })}</h4><ul>{chapter.sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer"><bdi>{s.title}</bdi></a></li>)}</ul></div>}
    <Legend checked={book.checked} fa={lang === 'fa'} /></>;
}
