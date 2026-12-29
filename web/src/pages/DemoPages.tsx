// Screens from the first design. They still show sample data; each one gets
// real data in its own phase, or is removed after the review.
import { useState } from 'react';
import { Copy, Plus, Send } from 'lucide-react';
import { articles, companies, glossary, letter, plots as samplePlots } from '../api/mock';
import { buildingCost, feePercent, money, type Finance, type Values } from '../lib/calc';

const Demo = ({ children }: { children: string }) => <p className="demo-note"><b>Demo screen.</b> {children}</p>;

export function Plots({ user, finance, values }: { user: string; finance: Finance; values: Values }) {
  const [plots, setPlots] = useState(samplePlots), [open, setOpen] = useState(false);
  const add = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget), text = (key: string) => String(form.get(key) ?? '');
    setPlots([...plots, { id: String(Date.now()), address: text('address'), price: +text('price'), size: +text('size'), link: text('link'), note: text('note'), votes: {} }]);
    setOpen(false);
  };
  return <div className="content"><Demo>Sample plot. New plots are not saved yet (phase P6).</Demo>
    <div className="row" style={{ justifyContent: 'space-between', marginBottom: 17 }}><h2 className="section-title">Saved plots</h2><button className="btn primary" onClick={() => setOpen(!open)}><Plus size={15} />Add plot</button></div>
    {open && <form className="tile" style={{ marginBottom: 15 }} onSubmit={add}><div className="page-grid">
      <div className="field"><label>Address</label><input name="address" required /></div><div className="field"><label>Price (€)</label><input name="price" type="number" min="1" required /></div><div className="field"><label>Size (m²)</label><input name="size" type="number" min="1" required /></div></div>
      <div className="field"><label>Link</label><input name="link" type="url" placeholder="https://..." /></div><div className="field"><label>Note</label><textarea name="note" /></div><button className="btn primary">Add</button></form>}
    <div className="page-grid">{plots.map(p => <div className="tile" key={p.id}><h3>{p.address}</h3>
      <div className="stat-grid"><div className="stat"><small>Asking price</small><strong>{money(p.price)}</strong></div><div className="stat"><small>Size</small><strong>{p.size} m²</strong></div></div><p>{p.note}</p>
      <p className="tiny">Your loan ({finance.loanFamilies} of {finance.houses} houses): {money(p.price * finance.loanFamilies / finance.houses * (1 + feePercent('Hamburg') / 100) + buildingCost(finance, values).sum)}</p>
      <div className="row">{['yes', 'maybe', 'no'].map(v => <button key={v} className={`btn ${p.votes[user] === v ? 'soft' : ''}`} onClick={() => setPlots(plots.map(x => x.id === p.id ? { ...x, votes: { ...x.votes, [user]: v } } : x))}>{v}</button>)}</div></div>)}</div></div>;
}

export function Companies() {
  const [type, setType] = useState('All');
  return <div className="content"><Demo>These companies are invented (phase P7).</Demo>
    <div className="row" style={{ justifyContent: 'space-between' }}><h2 className="section-title">Companies and banks</h2><select className="btn" value={type} onChange={e => setType(e.target.value)}><option>All</option><option>Builder</option><option>Bank</option></select></div>
    <div className="page-grid" style={{ marginTop: 17 }}>{companies.filter(c => type === 'All' || c.type === type).map(c => <div className="tile" key={c.id}><span className="tag">{c.type}</span><h3 style={{ marginTop: 12 }}>{c.name}</h3><p>{c.area}</p>
      <div className="stat"><small>Price per m² · {c.date}</small><strong>{c.price ? `${money(c.price)}/m²` : 'Consultation'}</strong></div><p><b>Includes:</b> {c.included}</p><p><b>Status:</b> {c.status}</p></div>)}</div></div>;
}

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
