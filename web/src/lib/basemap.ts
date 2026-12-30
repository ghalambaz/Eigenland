import type { Map as MLMap, StyleSpecification } from 'maplibre-gl';
import { t } from './i18n';

const EMPTY: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#eef1ee' } }] };

// Streets and names come from OpenFreeMap. If it is offline, our own data
// is still shown on an empty background.
export async function loadBasemap(): Promise<StyleSpecification> {
  try {
    const res = await fetch('https://tiles.openfreemap.org/styles/positron', { signal: AbortSignal.timeout(6000) });
    if (res.ok) return await res.json();
  } catch { /* use the empty map */ }
  return EMPTY;
}
// Our colors go under the street names, so the names stay readable.
export const firstLabel = (map: MLMap) => map.getStyle().layers.find(layer => layer.type === 'symbol')?.id;

// The names of the map buttons, for screen readers and the mouse tip.
export function mapLabels(map: MLMap) {
  const name = (selector: string, text: string) => map.getContainer().querySelectorAll(selector).forEach(el => { el.setAttribute('aria-label', text); el.setAttribute('title', text); });
  name('.maplibregl-ctrl-zoom-in', t('Zoom in'));
  name('.maplibregl-ctrl-zoom-out', t('Zoom out'));
  name('.maplibregl-ctrl-attrib-button', t('Toggle attribution'));
  map.getCanvas().setAttribute('aria-label', t('Map'));
}

export const GERMANY: [number, number, number, number] = [5.8, 47.2, 15.1, 55.1];
