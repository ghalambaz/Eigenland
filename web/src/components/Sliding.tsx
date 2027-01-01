import { useEffect, useLayoutEffect, useRef, type HTMLAttributes } from 'react';

// A row or column of buttons. The background of the chosen button (.active or
// aria-selected) slides to the new one. The shape is drawn by styles.css (.sliding).
export default function Sliding({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const place = () => {
    const box = ref.current;
    if (!box) return;
    const on = box.querySelector<HTMLElement>(':scope > .active, :scope > [aria-selected=true]');
    if (!on?.offsetWidth) { delete box.dataset.slid; return; } // hidden: next time without a slide
    // Physical pixels from the left: right in both directions of writing.
    for (const [name, value] of [['x', on.offsetLeft], ['y', on.offsetTop], ['w', on.offsetWidth], ['h', on.offsetHeight]] as const)
      box.style.setProperty(`--${name}`, `${value}px`);
    box.dataset.slid = '';
  };
  useLayoutEffect(place); // also after a new language
  // New sizes: window, small sidebar, font.
  useEffect(() => {
    const observer = new ResizeObserver(place);
    const box = ref.current!;
    observer.observe(box);
    Array.from(box.children).forEach(child => observer.observe(child));
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} className={`sliding ${className}`} {...props}>{children}</div>;
}
