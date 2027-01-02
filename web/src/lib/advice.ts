import type { Advice, Place } from '../api/client';
import { raw, t } from './i18n';
import { budgetOf, buildingCost, calculate, landFactor, money, PURCHASE_TAX, type Finance, type Values } from './calc';
import { far, modeText, noiseText } from '../components/NearBy';
import { KIND_NAMES } from './travel';
import { areaScore, NAMES, weightOf, type Criterion, type Parts } from './score';

// One place in the ranking, with everything the app knows about it.
export interface Option { lng: number; lat: number; place: Place; parts: Parts; score: number | null; minutes?: number }

export const houseZone = (place: Place) => place.zones.find(z => z.kind === 'house');
export function option(lng: number, lat: number, place: Place, priorities: Criterion[]): Option {
  const parts: Parts = { ...place.score, price: houseZone(place)?.priceScore ?? null };
  return { lng, lat, place, parts, score: areaScore(parts, priorities) };
}

// A ranking as the advisor shows it.
export interface Found { places: Option[]; noPrice: Option[]; checked: number; median: number | null; priorities: Criterion[] }
export function ranking(a: Advice, priorities: Criterion[]): Found { // a = answer of the server
  const all = (places: Advice['places']) => places.map(p => ({ ...option(p.lng, p.lat, p.place, priorities), minutes: p.minutes }));
  return { places: all(a.places), noPrice: all(a.noPrice), checked: a.checked, median: a.median, priorities };
}

export function nameOf({ place }: Option) {
  const zone = houseZone(place), near = place.near.station?.[0] ?? place.near.bus?.[0];
  const name = zone?.name ?? zone?.municipality;
  return { title: name ?? (near?.name ? t('Near {name}', { name: near.name }) : place.district?.name ?? t('Unknown place')), near: name && near?.name ? t('near {name}', { name: near.name }) : place.district?.state ?? '' };
}

// Up to which land value does the plan fit the budget? One number per state,
// because the purchase tax is different.
export function maxValues(finance: Finance, values: Values): Record<string, number> {
  const rest = budgetOf(finance, values).budget - buildingCost(finance, values).sum;
  return Object.fromEntries(Object.keys(PURCHASE_TAX).map(state => {
    const max = rest / landFactor(finance, values, state);
    return [state, Number.isFinite(max) ? Math.max(0, max) : rest >= 0 ? 1e9 : 0];
  }));
}

// Good and bad points in words. Only facts from the data, the most important
// priority of the user first.
export function reasons({ place, parts }: Option, priorities: Criterion[], finance: Finance, values: Values, median: number | null) {
  const good: [number, string][] = [], bad: [number, string][] = [];
  const w = (key: Criterion) => weightOf(priorities, key); // w = weight
  const price = w('price'), shops = w('supermarket'), culture = w('culture'), quiet = w('noise'), zone = houseZone(place);
  if (!zone) bad.push([price, t('No official land price in the app')]);
  else if (median) {
    const percent = Math.round((zone.value / median - 1) * 100);
    const vars = { value: money(zone.value), n: Math.abs(percent), median: money(median) };
    const text = percent < 0 ? t('Land {value}/m², {n}% cheaper than the middle of the searched places ({median})', vars) : t('Land {value}/m², {n}% more expensive than the middle of the searched places ({median})', vars);
    if (percent <= -10) good.push([price, text]); else if (percent >= 10) bad.push([price, text]);
  } else if (parts.price != null) {
    if (parts.price >= 65) good.push([price, t('Land {value}/m² is cheap for this region', { value: money(zone.value) })]);
    else if (parts.price <= 35) bad.push([price, t('Land {value}/m² is expensive for this region', { value: money(zone.value) })]);
  }

  // Train and bus: the same sentence for a good stop.
  for (const key of ['station', 'bus'] as const) {
    const stop = place.near[key]?.[0], points = parts[key];
    if (points == null) bad.push([w(key), t('No data about transport')]);
    else if (points >= 60 && stop) {
      const vars = { name: stop.name ?? t('Stop'), modes: stop.modes ? modeText(stop.modes) : t('stop'), distance: far(stop.distance), n: Math.max(1, Math.round(stop.perHour ?? 0)) };
      good.push([w(key), stop.perHour ? vars.n === 1 ? t('{name} ({modes}) is {distance} away, 1 departure per hour', vars) : t('{name} ({modes}) is {distance} away, {n} departures per hour', vars) : t('{name} ({modes}) is {distance} away', vars)]);
    }
    else if (points < 45) bad.push([w(key), key === 'station' ? stop ? t('The nearest train or U-Bahn station is {distance} away', { distance: far(stop.distance) }) : t('No train or U-Bahn station within 5 km')
      : stop ? t('The nearest bus or ferry stop is {distance} away', { distance: far(stop.distance) }) : t('No bus or ferry stop within 5 km')]);
  }

  const shop = place.near.supermarket?.[0];
  if (parts.supermarket == null) bad.push([shops, t('No data about supermarkets')]);
  else if (parts.supermarket >= 70 && shop) good.push([shops, t('Supermarket {name} is {distance} away', { name: shop.name ?? '', distance: far(shop.distance) }).replace('  ', ' ')]);
  else if (parts.supermarket < 45) bad.push([shops, shop ? t('The nearest supermarket is {distance} away', { distance: far(shop.distance) }) : t('No supermarket within 5 km')]);

  if (parts.culture == null) bad.push([culture, t('No data about culture')]);
  else if (parts.culture >= 40) {
    const example = place.near.culture?.[0]?.name, vars = { count: parts.culture === 100 ? t('10 or more') : raw(parts.culture / 10), name: example ?? '' };
    good.push([culture, example ? t('{count} places for culture within 2 km, for example {name}', vars) : t('{count} places for culture within 2 km', vars)]);
  }
  else if (parts.culture < 20) bad.push([culture, parts.culture ? t('Only one place for culture within 2 km') : t('No library, museum, theatre or cinema within 2 km')]);

  // All other places: near or far.
  for (const key of priorities) {
    if (key === 'price' || key === 'noise' || key === 'station' || key === 'bus' || key === 'supermarket' || key === 'culture') continue;
    const first = place.near[key]?.[0], points = parts[key], kind = t(KIND_NAMES[key]);
    if (points == null) bad.push([w(key), t('{kind}: no data', { kind })]);
    else if (points >= 70 && first) good.push([w(key), first.name ? t('{kind}: {name} is {distance} away', { kind, name: first.name, distance: far(first.distance) }) : t('{kind}: {distance} away', { kind, distance: far(first.distance) })]);
    else if (points < 45) bad.push([w(key), first ? t('{kind}: the nearest is {distance} away', { kind, distance: far(first.distance) }) : t('{kind}: none within 5 km', { kind })]);
  }

  const loud = place.noise[0]; // the loudest one is first
  if (parts.noise == null) bad.push([quiet, t('No data about noise')]);
  else if (!loud) good.push([quiet, t('Quiet: less than 55 dB(A) from main roads and railways')]);
  else bad.push([quiet, `${loud.kind === 'road' ? t('Main road') : t('Railway')}: ${noiseText(loud.level)}`]);

  const cost = zone && calculate(finance, values, zone.value, zone.state);
  if (cost && cost.budget > 0) (cost.missing ? bad : good).push([50, cost.missing ? t('Your plan costs {total} here, {missing} is missing', { total: money(cost.total), missing: money(cost.missing) }) : t('Your plan costs {total} here and fits your budget', { total: money(cost.total) })]);
  const flood = place.flood.map(f => f.kind);
  if (flood.length) bad.push([101, flood.includes('legal') ? t('In an official flood area. Building is normally forbidden') : flood.includes('planned') ? t('In a planned flood area') : t('In a flood risk area')]);
  // A criterion that is not in the list does not count for this user, so it is not a reason.
  const texts = (list: [number, string][]) => list.filter(([weight]) => weight >= 1).sort((a, b) => b[0] - a[0]).map(([, text]) => text);
  return { good: texts(good), bad: texts(bad) };
}

// Why is the first one better than the second one?
export function whyFirst(first: Option, second: Option, priorities: Criterion[]) {
  const total = priorities.reduce((sum, key) => sum + weightOf(priorities, key), 0);
  const differences = priorities.map(key => {
    const a = first.parts[key], b = second.parts[key];
    return { name: t(NAMES[key]).toLowerCase(), a, b, points: a == null || b == null ? 0 : (a - b) * weightOf(priorities, key) / total };
  }).sort((x, y) => y.points - x.points);
  const best = differences.filter(d => d.points >= 1).slice(0, 2), worst = differences[differences.length - 1];
  const parts = best.map(d => t('{name} ({a} and {b} points)', { name: d.name, a: d.a!, b: d.b! }));
  const list = parts.length === 2 ? t('{a} and {b}', { a: parts[0], b: parts[1] }) : parts[0];
  return (list ? t('Better than number 2 in {list}.', { list }) : t('Number 1 and 2 are almost the same for your priorities.'))
    + (worst.points <= -1 ? ` ${t('But number 2 is better in {name} ({a} and {b} points).', { name: worst.name, a: worst.b!, b: worst.a! })}` : '');
}
