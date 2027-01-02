import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

// Motion that CSS cannot do alone. The same tokens as in styles.css (:root).
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function token(name: '--fast' | '--slow' | '--big') {
  const text = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return parseFloat(text) * (text.endsWith('ms') ? 1 : 1000); // the build writes 140ms as .14s
}
const easing = () => getComputedStyle(document.documentElement).getPropertyValue('--ease').trim();

// Follows a CSS media query, for example the width of a phone.
export function useMedia(query: string) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query), change = () => setMatches(media.matches);
    change(); media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [query]);
  return matches;
}

export const toTop = () => scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });

// The elements enter one after the other. After the 5th one there is no more waiting.
export function enterInTurn(elements: ArrayLike<Element> | undefined) {
  if (reduced()) return;
  Array.from(elements ?? []).forEach((element, i) => element.animate(
    [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
    { duration: token('--slow'), easing: easing(), delay: Math.min(i, 4) * 50, fill: 'backwards' },
  ));
}

interface Spot { element: HTMLElement; x: number; y: number; width: number; height: number }

// A list whose rows move to their new place, enter and leave softly. The list has
// the class "move-list" and each row a data-key.
export function useMoveList<T extends HTMLElement>() {
  const ref = useRef<T>(null), seen = useRef<Map<string, Spot> | null>(null);
  const measure = () => new Map(Array.from(ref.current?.querySelectorAll<HTMLElement>(':scope > [data-key]') ?? [], element =>
    [element.dataset.key!, { element, x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight }]));
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box?.offsetParent) { seen.current = null; return; } // not there or in a hidden tab
    const before = seen.current, now = measure();
    if (!before && !now.size) return;
    seen.current = now;
    if (reduced()) return;
    if (!before) { enterInTurn(Array.from(now.values(), spot => spot.element)); return; }
    const timing = { duration: token('--big'), easing: easing() };
    now.forEach((spot, key) => {
      const old = before.get(key);
      if (!old) spot.element.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], timing);
      else if (old.x !== spot.x || old.y !== spot.y) spot.element.animate([{ transform: `translate(${old.x - spot.x}px, ${old.y - spot.y}px)` }, { transform: 'none' }], timing);
    });
    // React has removed the row already: a copy of it fades out at the old place.
    before.forEach((old, key) => {
      if (now.has(key)) return;
      const ghost = old.element.cloneNode(true) as HTMLElement;
      delete ghost.dataset.key;
      ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
      Object.assign(ghost.style, { position: 'absolute', left: `${old.x}px`, top: `${old.y}px`, width: `${old.width}px`, height: `${old.height}px`, margin: '0', pointerEvents: 'none' });
      box.appendChild(ghost);
      ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { ...timing, fill: 'forwards' }).onfinish = () => ghost.remove();
    });
  });
  // A new window size moves the rows without a new render: remember the new places.
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(() => { if (seen.current && ref.current?.offsetParent) seen.current = measure(); });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return ref;
}

// Phone: the map panel follows the finger on its handle or head, then opens or closes.
export function usePanelDrag(setOpen: (open: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    let drag: { panel: HTMLElement; id: number; start: number; base: number; closed: number; y: number; time: number; speed: number } | null = null;
    let moved = false;
    const at = (d: NonNullable<typeof drag>, y: number) => Math.max(0, Math.min(d.closed, d.base + y - d.start));
    const down = (e: PointerEvent) => {
      moved = false;
      const target = e.target as Element;
      const panel = target.closest('.panel-pull, .panel-head')?.closest<HTMLElement>('.map-panel');
      if (!panel || !e.isPrimary || e.button !== 0 || !matchMedia('(max-width:720px)').matches || target.closest('button:not(.panel-pull), a, input, select')) return;
      const base = new DOMMatrix(getComputedStyle(panel).transform).m42; // the place right now
      drag = { panel, id: e.pointerId, start: e.clientY, base, closed: panel.offsetHeight - 55, y: e.clientY, time: e.timeStamp, speed: 0 };
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id || !moved && Math.abs(e.clientY - drag.start) < 8) return; // less is a tap
      moved = true;
      drag.speed = (e.clientY - drag.y) / Math.max(1, e.timeStamp - drag.time); // px per ms, down is plus
      drag.y = e.clientY; drag.time = e.timeStamp;
      drag.panel.style.transition = 'none';
      drag.panel.style.transform = `translateY(${at(drag, e.clientY)}px)`;
    };
    const up = (e: PointerEvent) => {
      const d = drag; // d = the drag that ends
      if (!d || e.pointerId !== d.id) return;
      drag = null;
      if (!moved) return;
      const speed = e.timeStamp - d.time > 100 ? 0 : d.speed; // the finger stopped before it left
      const open = speed < -.4 ? true : speed > .4 ? false : at(d, d.y) < d.closed / 2;
      d.panel.style.transition = '';
      void d.panel.offsetHeight; // the transition starts at the place of the finger
      flushSync(() => setOpen(open));
      d.panel.style.transform = '';
      setTimeout(() => { moved = false; });
    };
    // A drag is not a tap.
    const click = (e: Event) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } };
    box.addEventListener('pointerdown', down); box.addEventListener('click', click, true);
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return () => {
      box.removeEventListener('pointerdown', down); box.removeEventListener('click', click, true);
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    };
  }, [setOpen]);
  return ref;
}
