import type { Plot, PlotStatus } from '../../api/client';
import { plotTotal, type Finance, type Values } from '../../lib/calc';
import { areaScore } from '../../lib/score';
import { t } from '../../lib/i18n';

// The way of a plot, in order. "rejected" is not a step: it ends the way.
export const STEPS: [PlotStatus, string][] = [['found', 'Found'], ['called', 'Called'], ['visited', 'Visited'], ['offer', 'Offer made']];
export const STATUSES: [PlotStatus, string][] = [...STEPS, ['rejected', 'Rejected']];
export const statusName = (status: PlotStatus) => t(STATUSES.find(([s]) => s === status)![1]);

// What the cards and the comparison both show about a plot. null = no data.
export function plotFacts(p: Plot, finance: Finance, values: Values) {
  const perMetre = p.price / p.size;
  return {
    perMetre,
    difference: p.landValue ? Math.round((perMetre / p.landValue - 1) * 100) : null,
    total: plotTotal(p.price, p.state, finance, values),
    score: areaScore(p.score, finance.priorities),
    flood: (['legal', 'planned', 'risk'] as const).find(kind => p.flood.includes(kind)), // the worst one
    point: p.lng !== null && p.lat !== null ? [p.lng, p.lat] as [number, number] : null,
  };
}
export const differenceText = (difference: number) => difference === 0 ? t('the same') : difference > 0 ? t('{n}% higher', { n: Math.abs(difference) }) : t('{n}% lower', { n: Math.abs(difference) });
