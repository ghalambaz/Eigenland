// Screens from the first design. They still show sample data; each one gets
// real data in its own phase, or is removed after the review.
import { useState } from 'react';
import { Copy, Send } from 'lucide-react';
import { articles, glossary, letter } from '../api/mock';

const Demo = ({ children }: { children: string }) => <p className="demo-note"><b>Demo screen.</b> {children}</p>;

export function Knowledge() {
  const [query, setQuery] = useState(''), [copied, setCopied] = useState(false);
  const has = (...text: string[]) => text.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  return <div className="content"><Demo>Three sample articles. Your content from Notion comes in phase P5b.</Demo>
    <div className="field" style={{ maxWidth: 450 }}><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search in German, English or Farsi" /></div>
    <div className="tile">
      {articles.filter(a => has(a.title, a.section, a.what, a.tips)).map(a => <div className="article" key={a.id}><span className="eyebrow">{a.section}</span><h3>{a.title}</h3>
        {([['What it is', a.what], ['Why it matters', a.why], ['Example', a.example], ['Tips', a.tips], ['Common mistake', a.mistake], ['Next step', a.next]]).map(([k, v]) => <p key={k}><b>{k}:</b> {v}</p>)}</div>)}
      {has('letter ask about a plot brief') && <div className="article"><h3>Letter · Ask about a plot</h3><pre className="letter">{letter}</pre><button className="btn" onClick={() => navigator.clipboard?.writeText(letter).then(() => setCopied(true))}><Copy size={14} />{copied ? 'Copied' : 'Copy letter'}</button></div>}
      <div className="article"><h3>Glossary</h3>{glossary.filter(g => has(...g)).map(g => <p key={g[0]}><b>{g[0]}</b> · {g[1]} · <span dir="rtl" lang="fa">{g[2]}</span><br /><small>{g[3]}</small></p>)}</div></div></div>;
}

export function Chat() {
  const [text, setText] = useState(''), [sent, setSent] = useState<string[]>([]);
  return <div className="content" style={{ maxWidth: 750 }}><Demo>No AI is connected. It comes in phase P8.</Demo><div className="tile">
    <div className="row" style={{ justifyContent: 'space-between' }}><h2 className="section-title">Your project assistant</h2><select className="btn"><option>English</option><option>Farsi</option><option>German</option></select></div>
    <p className="tiny">Your salary and savings will not be sent to the AI.</p>
    {sent.map((s, i) => <div key={i}><div className="chat-bubble user">{s}</div><div className="chat-bubble">No AI is connected yet.</div></div>)}
    <form className="row" style={{ marginTop: 25 }} onSubmit={e => { e.preventDefault(); if (text.trim()) { setSent([...sent, text]); setText(''); } }}><input className="search" value={text} onChange={e => setText(e.target.value)} placeholder="Ask a question ..." /><button className="btn primary"><Send size={15} />Send</button></form></div></div>;
}
