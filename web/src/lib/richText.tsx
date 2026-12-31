import { useState, type ReactNode } from 'react';
import { Copy } from 'lucide-react';
import type { Title } from '../api/client';
import Gloss from '../components/Gloss';
import { findWord, MARK } from './book';
import { t } from './i18n';

// A link to a chapter of the book, written as [[chapter-id]].
// Only the book gives words: then marked words get a line and a translation.
export interface ChapterLinks { title: (id: string) => string | undefined; open: (id: string) => void; words?: Title[]; lang?: 'en' | 'fa' }

// Parts that stay as they are; the second pattern also cuts out the marked words of the book.
const PARTS = /(\[[^\][\n]+\]\(https:\/\/[^\s)]+\)|\*\*[^*]+\*\*|\[\[[a-z0-9-]+\]\]|https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/;
const PARTS_AND_WORDS = new RegExp(PARTS.source.replace(/\)$/, '|\\{[^{}|\\n]+\\})'));
const ONE_MARK = new RegExp(`^${MARK.source}$`);
const LATIN_START = /^[\s"'«({]*[A-Za-zÄÖÜäöü§]/, FARSI_LETTER = /[\u0621-\u064a\u0671-\u06d3]/; // digits are not letters

// Shows simple marks as nice text: "## " heading, "- " list, "1. " steps,
// "> " quote, "| a | b |" table, ``` text to copy ```, **bold** and links. It
// builds React elements, so no HTML of a user can run.
function inline(text: string, links?: ChapterLinks): ReactNode[] {
  const words = links?.words;
  return text.split(words ? PARTS_AND_WORDS : PARTS).map((part, i) => {
    const mark = words && part.match(ONE_MARK);
    if (mark) {
      const word = findWord(words, mark[2] ?? mark[1]);
      return word ? <Gloss key={i} word={word} lang={links.lang ?? 'en'}>{mark[1]}</Gloss> : mark[1];
    }
    // A law of laws.txt: [§ 311b BGB](official text). The book makes it from [§ 311b BGB].
    const law = part.match(/^\[([^\][\n]+)\]\((https:\/\/[^\s)]+)\)$/);
    if (law) return <a key={i} className="law-link" href={law[2]} target="_blank" rel="noreferrer" title={t('Official text of the law')}><bdi>{law[1]}</bdi></a>;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const bold = part.slice(2, -2), inside = inline(bold, links);
      // In the Farsi book only German or English words are kept apart. All other bold text (also
      // numbers like "- ۷٬۱۲۰") reads right to left like the text around it.
      const apart = links?.lang !== 'fa' || LATIN_START.test(bold) && !FARSI_LETTER.test(bold);
      return <b key={i}>{apart ? <bdi>{inside}</bdi> : inside}</b>;
    }
    if (/^https?:\/\//.test(part)) return <a key={i} href={part} target="_blank" rel="noreferrer">{part.replace(/^https?:\/\/(www\.)?/, '')}</a>;
    const id = links && part.match(/^\[\[(.+)\]\]$/)?.[1], title = id && links.title(id);
    return id && title ? <button key={i} type="button" className="chapter-link" onClick={() => links.open(id)}><bdi>{title}</bdi></button> : part;
  });
}

// A page opened with http://192.168.x.x has no navigator.clipboard: copy through a hidden field.
async function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  const field = document.createElement('textarea');
  field.value = text; field.setAttribute('readonly', ''); field.style.cssText = 'position:fixed;opacity:0';
  document.body.append(field); field.select(); field.setSelectionRange(0, text.length);
  const done = document.execCommand('copy');
  field.remove();
  if (!done) throw new Error('not copied');
}

function CopyBox({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <div className="copy-box" dir="ltr"><pre className="letter">{text}</pre><button type="button" className="btn" onClick={() => copy(text).then(() => setCopied(true), () => setCopied(false))}><Copy size={14} />{copied ? t('Copied') : t('Copy')}</button></div>;
}

const cellsOf = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map(cell => cell.trim());

export default function RichText({ text, dir = 'auto', links }: { text: string; dir?: 'auto' | 'ltr' | 'rtl'; links?: ChapterLinks }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [], steps: string[] = [], rows: string[] = [], words: string[] = [], box: string[] | null = null;
  const show = (part: string) => inline(part, links);
  const flush = () => {
    const key = blocks.length;
    if (words.length) blocks.push(<p key={key} dir={dir}>{words.flatMap((line, i) => i ? [<br key={`br${i}`} />, <span key={i}>{show(line)}</span>] : [<span key={i}>{show(line)}</span>])}</p>);
    if (list.length) blocks.push(<ul key={key} dir={dir}>{list.map((item, i) => <li key={i}>{show(item)}</li>)}</ul>);
    if (steps.length) blocks.push(<ol key={key} dir={dir}>{steps.map((item, i) => <li key={i}>{show(item)}</li>)}</ol>);
    if (rows.length) {
      const [head, ...body] = rows.filter(row => !/^[\s|:-]+$/.test(row) || !row.includes('-')).map(cellsOf);
      if (head) blocks.push(<div key={key} className="table-wrap" dir={dir}><table className="book-table"><thead><tr>{head.map((cell, i) => <th key={i}>{show(cell)}</th>)}</tr></thead>
        <tbody>{body.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{show(cell)}</td>)}</tr>)}</tbody></table></div>);
    }
    words = []; list = []; steps = []; rows = [];
  };
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      if (box) { blocks.push(<CopyBox key={blocks.length} text={box.join('\n')} />); box = null; } else { flush(); box = []; }
      continue;
    }
    if (box) { box.push(line); continue; }
    const mark = line.match(/^(###?|#|-|>|\d+\.)\s+(.*)$/), sign = mark?.[1] ?? '';
    if (!line.trim()) flush();
    else if (/^\|.*\|\s*$/.test(line)) { if (!rows.length) flush(); rows.push(line); }
    else if (sign === '-') { if (!list.length) flush(); list.push(mark![2]); }
    else if (/^\d/.test(sign)) { if (!steps.length) flush(); steps.push(mark![2]); }
    else if (mark) { flush(); blocks.push(sign === '>' ? <blockquote key={blocks.length} dir={dir}>{show(mark[2])}</blockquote> : <h2 key={blocks.length} dir={dir}>{show(mark[2])}</h2>); }
    else { if (!words.length) flush(); words.push(line); }
  }
  if (box) blocks.push(<CopyBox key={blocks.length} text={box.join('\n')} />);
  flush();
  return <>{blocks}</>;
}

// The first words of a note, without the marks.
export const preview = (text: string) => {
  const plain = text.replace(/^(##?|-|>)\s+/gm, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  return plain.length > 180 ? `${plain.slice(0, 180).replace(/\s\S*$/, '')} ...` : plain;
};
export const minutes = (text: string) => Math.max(1, Math.round(text.split(/\s+/).length / 200));
