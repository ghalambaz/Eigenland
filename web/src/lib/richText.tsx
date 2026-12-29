import type { ReactNode } from 'react';

// Shows simple marks as nice text: "## " heading, "- " list, "> " quote,
// **bold** and links. It builds React elements, so no HTML of a user can run.
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s<>"]+[^\s<>".,;:!?)])/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b>
      : /^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer">{part.replace(/^https?:\/\/(www\.)?/, '')}</a> : part);
}

export default function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [], words: string[] = [];
  const flush = () => {
    if (words.length) blocks.push(<p key={blocks.length} dir="auto">{words.flatMap((line, i) => i ? [<br key={`br${i}`} />, <span key={i}>{inline(line)}</span>] : [<span key={i}>{inline(line)}</span>])}</p>);
    if (list.length) blocks.push(<ul key={blocks.length} dir="auto">{list.map((item, i) => <li key={i}>{inline(item)}</li>)}</ul>);
    words = []; list = [];
  };
  for (const line of text.split('\n')) {
    const mark = line.match(/^(##?|-|>)\s+(.*)$/);
    if (!line.trim()) flush();
    else if (mark?.[1] === '-') { if (words.length) flush(); list.push(mark[2]); }
    else if (mark) { flush(); blocks.push(mark[1] === '>' ? <blockquote key={blocks.length} dir="auto">{inline(mark[2])}</blockquote> : <h2 key={blocks.length} dir="auto">{inline(mark[2])}</h2>); }
    else { if (list.length) flush(); words.push(line); }
  }
  flush();
  return <>{blocks}</>;
}

// The first words of a note, without the marks.
export const preview = (text: string) => {
  const plain = text.replace(/^(##?|-|>)\s+/gm, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  return plain.length > 180 ? `${plain.slice(0, 180).replace(/\s\S*$/, '')} ...` : plain;
};
export const minutes = (text: string) => Math.max(1, Math.round(text.split(/\s+/).length / 200));
