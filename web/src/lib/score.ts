import type { ExpressionSpecification } from 'maplibre-gl';

// Area score: how good is the place? Each part has 0 to 100 points (null = no
// data) and a weight of the user. The parts come from the server (area_score in schema.sql).
export interface Parts { price: number | null; transport: number | null; shops: number | null; culture: number | null; noise: number | null }
export const PARTS: [keyof Parts, string, string][] = [
  ['price', 'Land price', 'Compared with the whole collection area: the cheapest places get 100, the most expensive 0.'],
  ['transport', 'Transport', 'Up to 60 points for the nearest station (400 m or less = 60, 3 km = 0) and up to 40 for a stop with many departures (200 m or less and 12 per hour = 40, 1 km = 0).'],
  ['shops', 'Supermarkets', 'Nearest supermarket: 400 m or less = 100, 2.5 km = 0.'],
  ['culture', 'Culture', '10 points for each library, museum, theatre, cinema or arts centre within 2 km.'],
  ['noise', 'Quiet', 'Main roads and main railways, the louder one counts: less than 55 dB(A) = 100, 55 = 60, 60 = 35, 65 = 15, 70 or more = 0. Small streets, buses, planes and neighbours are not in the map.'],
];

// Parts without data are left out, so they do not make the score worse. No part = no score.
export function areaScore(parts: Parts, weights: number[]): number | null {
  let sum = 0, used = 0;
  PARTS.forEach(([key], i) => { const points = parts[key]; if (points !== null) { sum += points * weights[i]; used += weights[i]; } });
  return used > 0 ? Math.round(sum / used) : null;
}

// The same formula for the map. The names are the short names in the tiles.
const TILE = ['sp', 'st', 'ss', 'sc', 'sn'];
export function areaColor(weights: number[], noData: string): ExpressionSpecification {
  const has = (i: number, value: unknown) => ['case', ['has', TILE[i]], value, 0];
  const used = ['+', ...TILE.map((_, i) => has(i, weights[i]))];
  const sum = ['+', ...TILE.map((name, i) => has(i, ['*', ['to-number', ['get', name]], weights[i]]))];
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
