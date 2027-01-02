import { useEffect, useRef, useState } from 'react';
import type { Result } from '../api/client';
import { DEFAULT_PLACES, type SavedPlace } from './calc';
import { raw, t } from './i18n';

export const KIND_NAMES: Record<Result['kind'], string> = {
  area: 'Part of town', station: 'Train station', bus: 'Bus or ferry stop', supermarket: 'Supermarket',
  shopping: 'Shopping center, market', restaurant: 'Restaurant', fastfood: 'Fast food', doctor: 'Doctor, hospital', pharmacy: 'Pharmacy', service: 'Bank, post office',
  locker: 'Parcel locker', fuel: 'Gas station', kindergarten: 'Kindergarten', school: 'School', culture: 'Culture',
};

export const placeName = ({ name }: SavedPlace) => !name ? t('Point on the map') : DEFAULT_PLACES.some(p => p.name === name) ? t(name) : name;
export const minutes = (n: number) => t('{n} min', { n: Math.max(1, Math.round(n)) });
export const departures = (perHour: number) => perHour < 1 ? t('less than 1 departure per hour')
  : Math.round(perHour) === 1 ? t('1 departure per hour') : t('{n} departures per hour', { n: Math.round(perHour) });
export const changes = (n: number) => n === 0 ? t('no change') : n === 1 ? t('1 change') : t('{n} changes', { n });
export const perHour = (n: number) => n === 1 ? t('about 1 trip per hour') : t('about {n} trips per hour', { n });
export const clock = (time: string) => raw(time);
// No connection. walk = minutes on foot for the whole way: above one hour it is not a choice.
export const noWay = (walk: number, text: string) => walk > 60 ? t('No public transport way found for a start between 7:30 and 8:30.') : t(text, { n: walk });
// Far from the towns a trip can begin with a long walk to the first stop.
export const longWalk = (legs: { line: string; minutes: number }[]) => legs[0] && !legs[0].line && legs[0].minutes > 20
  ? t('includes {n} min on foot to the first stop', { n: legs[0].minutes }) : '';

// Ask the server once for each question (key). A new key or closing the box stops the old
// request. Good answers are kept, so the same question is not sent twice.
// delay: wait a moment, so fast clicks do not send many requests.
const kept = new Map<string, unknown>();
export function useAsk<T>(key: string | null, ask: (signal: AbortSignal) => Promise<T>, good: (value: T) => boolean, delay: number) {
  const [got, setGot] = useState<{ key: string; value?: T; error?: string } | null>(null), [attempt, setAttempt] = useState(0);
  const run = useRef({ ask, good });
  run.current = { ask, good };
  useEffect(() => {
    if (!key || kept.has(key)) return;
    const stop = new AbortController(), { ask, good } = run.current;
    const timer = setTimeout(() => ask(stop.signal).then(value => { if (good(value)) kept.set(key, value); setGot({ key, value }); })
      .catch(e => { if (!stop.signal.aborted) setGot({ key, error: (e as Error).message }); }), delay);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [key, attempt, delay]);
  const mine = got && got.key === key ? got : null; // the answer to this question, not to an older one
  const value = key ? kept.get(key) as T | undefined ?? mine?.value : undefined;
  return { value, error: mine?.error, busy: !!key && value === undefined && !mine?.error, retry: () => { setGot(null); setAttempt(a => a + 1); } };
}
