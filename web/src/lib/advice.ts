import type { Place } from '../api/client';
import { budgetOf, buildingCost, calculate, landFactor, money, PURCHASE_TAX, type Finance, type Values } from './calc';
import { far, noiseText } from '../components/NearBy';
import { areaScore, PARTS, type Parts } from './score';

// One place in the ranking, with everything the app knows about it.
export interface Option { lng: number; lat: number; place: Place; parts: Parts; score: number | null }

export const houseZone = (place: Place) => place.zones.find(z => z.kind === 'house');
export function option(lng: number, lat: number, place: Place, weights: number[]): Option {
  const parts: Parts = { ...place.score, price: houseZone(place)?.priceScore ?? null };
  return { lng, lat, place, parts, score: areaScore(parts, weights) };
}

export function nameOf({ place }: Option) {
  const zone = houseZone(place), near = place.near.station?.[0] ?? place.near.bus?.[0];
  const name = zone?.name ?? zone?.municipality;
  return { title: name ?? (near?.name ? `Near ${near.name}` : place.district?.name ?? 'Unknown place'), near: name && near?.name ? `near ${near.name}` : place.district?.state ?? '' };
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
// part for the user first.
export function reasons({ place, parts }: Option, weights: number[], finance: Finance, values: Values, median: number | null) {
  const good: [number, string][] = [], bad: [number, string][] = [];
  const [price, transport, shops, culture, quiet] = weights, zone = houseZone(place);
  if (!zone) bad.push([price, 'No official land price in the app']);
  else if (median) {
    const percent = Math.round((zone.value / median - 1) * 100);
    const text = `Land ${money(zone.value)}/m², ${Math.abs(percent)}% ${percent < 0 ? 'cheaper' : 'more expensive'} than the middle of the searched places (${money(median)})`;
    if (percent <= -10) good.push([price, text]); else if (percent >= 10) bad.push([price, text]);
  } else if (parts.price !== null) {
    if (parts.price >= 65) good.push([price, `Land ${money(zone.value)}/m² is cheap for this region`]);
    else if (parts.price <= 35) bad.push([price, `Land ${money(zone.value)}/m² is expensive for this region`]);
  }

  const station = place.near.station?.[0], bus = place.near.bus?.[0], stop = station && station.distance <= 1000 ? station : bus ?? station;
  if (parts.transport === null) bad.push([transport, 'No data about transport']);
  else if (parts.transport >= 60 && stop) good.push([transport, `${stop.name ?? 'Stop'} (${stop.modes ?? 'stop'}) is ${far(stop.distance)} away${stop.perHour ? `, ${Math.max(1, Math.round(stop.perHour))} departures per hour` : ''}`]);
  else if (parts.transport < 45) bad.push([transport, station ? `The nearest train or U-Bahn station is ${far(station.distance)} away` : 'No train or U-Bahn station within 5 km']);

  const shop = place.near.supermarket?.[0];
  if (parts.shops === null) bad.push([shops, 'No data about supermarkets']);
  else if (parts.shops >= 70 && shop) good.push([shops, `Supermarket ${shop.name ?? ''} is ${far(shop.distance)} away`.replace('  ', ' ')]);
  else if (parts.shops < 45) bad.push([shops, shop ? `The nearest supermarket is ${far(shop.distance)} away` : 'No supermarket within 5 km']);

  if (parts.culture === null) bad.push([culture, 'No data about culture']);
  else if (parts.culture >= 40) good.push([culture, `${parts.culture === 100 ? '10 or more' : parts.culture / 10} places for culture within 2 km${place.near.culture?.[0]?.name ? `, for example ${place.near.culture[0].name}` : ''}`]);
  else if (parts.culture < 20) bad.push([culture, parts.culture ? 'Only one place for culture within 2 km' : 'No library, museum, theatre or cinema within 2 km']);

  const loud = place.noise[0]; // the loudest one is first
  if (parts.noise === null) bad.push([quiet, 'No data about noise']);
  else if (!loud) good.push([quiet, 'Quiet: less than 55 dB(A) from main roads and railways']);
  else bad.push([quiet, `${loud.kind === 'road' ? 'Main road' : 'Railway'}: ${noiseText(loud.level)}`]);

  const cost = zone && calculate(finance, values, zone.value, zone.state);
  if (cost && cost.budget > 0) (cost.missing ? bad : good).push([50, cost.missing ? `Your plan costs ${money(cost.total)} here, ${money(cost.missing)} is missing` : `Your plan costs ${money(cost.total)} here and fits your budget`]);
  const flood = place.flood.map(f => f.kind);
  if (flood.length) bad.push([101, flood.includes('legal') ? 'In an official flood area. Building is normally forbidden' : flood.includes('planned') ? 'In a planned flood area' : 'In a flood risk area']);
  // A part with 0% does not count for this user, so it is not a reason.
  const texts = (list: [number, string][]) => list.filter(([weight]) => weight >= 1).sort((a, b) => b[0] - a[0]).map(([, text]) => text);
  return { good: texts(good), bad: texts(bad) };
}

// Why is the first one better than the second one?
export function whyFirst(first: Option, second: Option, weights: number[]) {
  const differences = PARTS.map(([key, name], i) => {
    const a = first.parts[key], b = second.parts[key];
    return { name: name.toLowerCase(), a, b, points: a === null || b === null ? 0 : (a - b) * weights[i] / 100 };
  }).sort((x, y) => y.points - x.points);
  const best = differences.filter(d => d.points >= 1).slice(0, 2), worst = differences[differences.length - 1];
  const list = best.map(d => `${d.name} (${d.a} and ${d.b} points)`).join(' and ');
  return `${list ? `Better than number 2 in ${list}.` : 'Number 1 and 2 are almost the same for your priorities.'}${worst.points <= -1 ? ` But number 2 is better in ${worst.name} (${worst.b} and ${worst.a} points).` : ''}`;
}
