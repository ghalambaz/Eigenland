// Motion that CSS cannot do alone. The same tokens as in styles.css (:root).

// The elements enter one after the other. After the 5th one there is no more waiting.
export function enterInTurn(elements: NodeListOf<Element> | undefined) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const style = getComputedStyle(document.documentElement);
  const easing = style.getPropertyValue('--ease').trim(), fast = style.getPropertyValue('--fast').trim();
  const duration = parseFloat(fast) * (fast.endsWith('ms') ? 1 : 1000); // the build writes 140ms as .14s
  elements?.forEach((element, i) => element.animate(
    [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
    { duration, easing, delay: Math.min(i, 4) * 40, fill: 'backwards' },
  ));
}
