import type { ExpressionSpecification } from 'maplibre-gl';
import type { PlaceKind } from '../api/client';

// Area score: how good is the place? Each criterion has 0 to 100 points (null = no data).
// The points come from the server (area_scores in schema.sql). The user only says the order.
export type Criterion = 'price' | 'noise' | PlaceKind;
export type Parts = Record<Criterion, number | null>;
export const NAMES: Record<Criterion, string> = {
  price: 'Land price', noise: 'Quiet', station: 'Train', bus: 'Bus, ferry', supermarket: 'Supermarket', shopping: 'Shopping', restaurant: 'Restaurant',
  fastfood: 'Fast food', doctor: 'Doctor', pharmacy: 'Pharmacy', service: 'Bank, post', locker: 'Parcel locker', fuel: 'Gas station',
  kindergarten: 'Kindergarten', school: 'School', culture: 'Culture',
};
export const CRITERIA = Object.keys(NAMES) as Criterion[];
export const DEFAULT_PRIORITIES: Criterion[] = ['price', 'station', 'noise', 'supermarket', 'bus', 'school', 'doctor', 'culture'];

// The saved list without unknown and double entries. Settings from before the list had weights:
// land price, transport, supermarkets, culture and (later) quiet. The biggest weight comes first.
export function prioritiesOf(saved: unknown, weights?: unknown): Criterion[] {
  let list = Array.isArray(saved) ? saved : [];
  if (!Array.isArray(saved) && Array.isArray(weights)) {
    const all = weights.length === 4 ? [...weights.map(w => Number(w) * .85), 15] : weights.map(Number);
    const old: Criterion[][] = [['price'], ['station', 'bus'], ['supermarket'], ['culture'], ['noise']];
    list = old.map((keys, i) => ({ keys, weight: all[i] })).filter(o => o.weight > 0).sort((a, b) => b.weight - a.weight).flatMap(o => o.keys);
  }
  const clean = [...new Set(list.filter((key): key is Criterion => CRITERIA.includes(key as Criterion)))];
  return clean.length ? clean : DEFAULT_PRIORITIES;
}

// The first of n priorities counts n times, the last one once.
export const weightOf = (priorities: Criterion[], key: Criterion) => priorities.includes(key) ? priorities.length - priorities.indexOf(key) : 0;

// Criteria without data are left out, so they do not make the score worse. No data at all = no score.
export function areaScore(parts: Parts, priorities: Criterion[]): number | null {
  let sum = 0, used = 0;
  priorities.forEach(key => { const points = parts[key], weight = weightOf(priorities, key); if (points != null) { sum += points * weight; used += weight; } });
  return used > 0 ? Math.round(sum / used) : null;
}

// The same formula for the map. The tiles have the properties with the names of the criteria.
export function areaColor(priorities: Criterion[], noData: string): ExpressionSpecification {
  const has = (key: Criterion, value: unknown) => ['case', ['has', key], value, 0];
  const used = ['+', ...priorities.map(key => has(key, weightOf(priorities, key)))];
  const sum = ['+', ...priorities.map(key => has(key, ['*', ['to-number', ['get', key]], weightOf(priorities, key)]))];
  return ['case', ['>', used, 0], ['interpolate', ['linear'], ['/', sum, ['max', used, 0.001]], 20, '#d75a55', 50, '#e7bd54', 80, '#4c9a70'], noData] as unknown as ExpressionSpecification;
}
export const scoreText = (score: number, low: number, high: number) => `hsl(${Math.max(0, Math.min(1, (score - low) / (high - low))) * 150} 55% 36%)`;
// The colors of the price score, like on the map: 50 red, 75 yellow, 100 green.
export function priceColor(score: number) {
  const stops = [[50, 0xd7, 0x5a, 0x55], [75, 0xe7, 0xbd, 0x54], [100, 0x4c, 0x9a, 0x70]];
  const x = Math.max(50, Math.min(100, score)), [a, b] = x <= 75 ? [stops[0], stops[1]] : [stops[1], stops[2]];
  const part = (x - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map(i => Math.round(a[i] + (b[i] - a[i]) * part)).join(' ')})`;
}
