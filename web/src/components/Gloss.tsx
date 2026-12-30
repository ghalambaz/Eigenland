import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Title } from '../api/client';

let closeOther: (() => void) | null = null; // only one card is open at a time

// A word with a line under it. It shows the German word and one translation.
// It is a span with role "button": a real <button> cannot break over two lines like text.
export default function Gloss({ word, lang, children }: { word: Title; lang: 'en' | 'fa'; children: ReactNode }) {
  const [open, setOpen] = useState(false), id = useId();
  const text = useRef<HTMLSpanElement>(null), card = useRef<HTMLSpanElement>(null);
  const mouse = useRef<number | null>(null), tappedOpen = useRef(false);
  const other = lang === 'fa' ? 'en' : 'fa';

  // Put the card under the line of the word that was touched, or above it, always inside the window.
  useLayoutEffect(() => {
    const el = card.current, lines = [...text.current?.getClientRects() ?? []]; // el = element
    if (!open || !el || !lines.length) return;
    const y = mouse.current;
    const line = y === null ? lines[0] : lines.find(l => y >= l.top - 2 && y <= l.bottom + 2) ?? lines[0];
    const width = el.offsetWidth, height = el.offsetHeight, room = document.documentElement.clientWidth;
    const floor = innerWidth <= 720 ? innerHeight - 75 : innerHeight - 8; // floor = lowest free line, above the menu of the phone
    const left = lang === 'fa' ? line.right - width : line.left;
    el.style.left = `${Math.max(8, Math.min(left, room - 8 - width))}px`;
    el.style.top = `${line.bottom + 8 + height <= floor ? line.bottom + 8 : Math.max(8, line.top - 8 - height)}px`;
    el.style.visibility = 'visible';
  }, [open, lang]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    closeOther?.();
    closeOther = close;
    const place = () => text.current!.getBoundingClientRect();
    const start = place();
    // Close only when the word really moved: focus with the keyboard can scroll just before the card opens.
    const scrolled = () => { const now = place(); if (Math.abs(now.top - start.top) > 2 || Math.abs(now.left - start.left) > 2) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const outside = (e: PointerEvent) => { if (!text.current?.contains(e.target as Node)) close(); };
    addEventListener('scroll', scrolled, true); addEventListener('resize', close);
    document.addEventListener('keydown', key); document.addEventListener('pointerdown', outside);
    return () => {
      removeEventListener('scroll', scrolled, true); removeEventListener('resize', close);
      document.removeEventListener('keydown', key); document.removeEventListener('pointerdown', outside);
      if (closeOther === close) closeOther = null;
    };
  }, [open]);

  const hidden: CSSProperties = { left: 0, top: 0, visibility: 'hidden' };
  return <><span ref={text} role="button" tabIndex={0} className="gloss" aria-describedby={open ? id : undefined}
    onPointerEnter={e => { if (e.pointerType === 'mouse') { mouse.current = e.clientY; setOpen(true); } }}
    onPointerLeave={e => { if (e.pointerType === 'mouse') setOpen(false); }}
    onPointerDown={e => { mouse.current = e.clientY; tappedOpen.current = open && e.pointerType === 'touch'; }}
    onClick={() => { setOpen(!tappedOpen.current); tappedOpen.current = false; }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mouse.current = null; setOpen(true); } }}
    onFocus={e => { if (e.currentTarget.matches(':focus-visible')) { mouse.current = null; setOpen(true); } }}
    onBlur={() => setOpen(false)}>{children}</span>
    {open && createPortal(<span ref={card} id={id} role="tooltip" className="gloss-card" dir={lang === 'fa' ? 'rtl' : 'ltr'} style={hidden}>
      <b><bdi lang="de">{word.de}</bdi></b><span lang={other} dir={other === 'fa' ? 'rtl' : 'ltr'}>{word[other]}</span></span>, document.body)}</>;
}
