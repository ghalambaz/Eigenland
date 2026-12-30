import { useEffect, useState } from 'react';
import { getGround, getHistory, type Ground as GroundData, type History, type Place, type Plan, type Water } from '../api/client';
import { money } from '../lib/calc';
import { date, raw, rich, t } from '../lib/i18n';

const SH_PLANS = 'https://www.schleswig-holstein.de/bauleitplanung';
const day = (text: string) => Number.isNaN(new Date(text).getTime()) ? raw(text) : date(text, { day: 'numeric', month: 'short', year: 'numeric' });

// Highest usual groundwater for each "Grundwasserstufe", from the legend of the official map.
const LEVEL: Record<string, string> = {
  1: 'above the ground', 2: 'less than 0.2 m below the ground, often above it', 3: 'less than 0.4 m below the ground, sometimes above it',
  4: '0.4 to 0.8 m below the ground', 5: '0.8 to 1.6 m below the ground', 6: '1.6 to 2 m below the ground', 7: 'deeper than 2 m. This map does not look deeper',
};

// Asks the official services about the clicked place. A new click stops the old question.
function useLive<T>(ask: (lng: number, lat: number, signal: AbortSignal) => Promise<T>, point: [number, number], active: boolean) {
  const [lng, lat] = point;
  const [answer, setAnswer] = useState<{ data: T | null; error: boolean }>({ data: null, error: false }), [again, setAgain] = useState(0);
  useEffect(() => {
    setAnswer({ data: null, error: false });
    if (!active) return;
    const stop = new AbortController();
    const timer = setTimeout(() => ask(lng, lat, stop.signal).then(data => setAnswer({ data, error: false }))
      .catch(() => { if (!stop.signal.aborted) setAnswer({ data: null, error: true }); }), 300);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [ask, lng, lat, active, again]);
  return { ...answer, retry: () => setAgain(n => n + 1) };
}

const Failed = ({ retry }: { retry: () => void }) => <p className="note">{t('The official service does not answer now.')} <button className="chapter-link" onClick={retry}>{t('Try again')}</button></p>;

function PlanRow({ plan }: { plan: Plan }) {
  return <li><b><bdi>{plan.name}</bdi></b>{plan.draft ? t(' · new plan, the city still works on it') : plan.date && t(' · since {date}', { date: day(plan.date) })}
    {(plan.pdf || plan.reason) && <div className="ground-links">{plan.pdf && <a href={plan.pdf} target="_blank" rel="noreferrer">{t('Open the plan (PDF)')}</a>}
      {plan.reason && <a href={plan.reason} target="_blank" rel="noreferrer">{t('Why? Explanation (PDF)')}</a>}</div>}
    {plan.name.startsWith('BS') && <small>{t('Baustufenplan: an old plan from the 1950s. It still counts.')}</small>}</li>;
}

function WaterText({ water, basement }: { water: Water; basement: boolean }) {
  // "2,0 bis 3,0" comes from the official map. < and > must stay left to right.
  const numbers = water.value.replaceAll(',', '.').split(' bis ').map(part => /[<>]/.test(part) ? `\u2066${raw(part)}\u2069` : raw(part));
  const depth = numbers.length === 2 ? t('{from} to {to}', { from: numbers[0], to: numbers[1] }) : numbers[0];
  const fact = water.kind === 'depth' ? t('Highest groundwater in 2018: {depth} m below the ground (minimaler Flurabstand).', { depth })
    : water.kind === 'level' ? t('Usual highest groundwater: {level} (Grundwasserstufe {n} of 7).', { level: t(LEVEL[water.value]), n: raw(water.value) }) : t('Soil: {soil}. The map has no depth of the water.', { soil: water.value });
  const advice = water.risk === 'high' ? water.kind === 'soil' ? t('Wet soil. A basement needs special protection here and can be much more expensive.') : t('The water is near the surface. A basement must be waterproof (weiße Wanne) and can be much more expensive.')
    : water.risk === 'low' ? t('Good for a basement.') : t('Not clear for a basement.');
  return <><p className="note">{fact}</p>
    <p className={`tag ${water.risk === 'high' ? 'warn' : ''}`} style={{ display: 'block', lineHeight: 1.5 }}>{advice}{basement && water.risk !== 'low' && t(' Your plan has a basement.')}</p>
    <p className="tiny">{t('Only a soil report (Baugrundgutachten) of the plot is certain. Get it before you sign.')}</p></>;
}

function Prices({ history }: { history: History }) {
  const { years } = history, first = years[0], last = years[years.length - 1];
  const top = years.reduce((a, b) => b.value > a.value ? b : a), change = (from: number) => { const n = Math.round((last.value / from - 1) * 100); return t('{n}%', { n: raw(`${n > 0 ? '+' : ''}${n}`) }); };
  const text = years.length === 1 ? t('Only one year: {year}, {value}/m².', { year: last.year, value: money(last.value) })
    : t('{year1}: {value1}/m² → {year2}: {value2}/m² ({change}).', { year1: first.year, value1: money(first.value), year2: last.year, value2: money(last.value), change: change(first.value) })
      + (top.year !== last.year && top.year !== first.year ? t(' The top was {year} with {value}/m², since then {change}.', { year: top.year, value: money(top.value), change: change(top.value) }) : '');
  const all = Array.from({ length: last.year - first.year + 1 }, (_, i) => ({ year: first.year + i, value: years.find(y => y.year === first.year + i)?.value }));
  return <><p className="note">{text}</p>
    {years.length > 1 && <div className="price-bars" dir="ltr" role="img" aria-label={years.map(y => `${raw(y.year)}: ${money(y.value)}`).join(t(', '))}>
      {all.map(({ year, value }) => <div key={year} title={value ? t('{year}: {value}/m²', { year, value: money(value) }) : t('{year}: no data', { year })}><span className={year === last.year ? 'now' : ''} style={{ height: value ? Math.round(value / top.value * 75) : 0 }} /><small>{(year - first.year) % 4 === 0 || year === last.year ? `'${raw(String(year).slice(2))}` : ''}</small></div>)}</div>}
    <p className="tiny">{history.street ? t('Official land value for houses in {street}', { street: history.street }) : t('Official land value for houses')}{history.plotSize && t(', always for a plot of {n} m²', { n: history.plotSize })}. {first.year > 2010 && t(' The official list has no older value for exactly this zone.')} {t('Old prices do not tell the future.')}</p></>;
}

// Building plan, groundwater and old prices of one place. They come live from the
// official services, so they need some seconds.
export default function Ground({ place, point, basement }: { place: Place; point: [number, number]; basement: boolean }) {
  const state = place.district?.state ?? '', known = ['Hamburg', 'Niedersachsen', 'Schleswig-Holstein'].includes(state);
  const priced = state === 'Hamburg' && place.zones.some(z => z.kind === 'house');
  const ground = useLive<GroundData>(getGround, point, known), history = useLive<History>(getHistory, point, priced);
  if (!known) return null;
  const { plans, water } = ground.data ?? {};
  return <div className="demo-box ground">
    <b>{t('Building plan')}</b> <span className="tiny">{t('Bebauungsplan: what you may build here')}</span>
    {ground.error ? <Failed retry={ground.retry} /> : !plans ? <p className="note">{t('Asking the official service ...')}</p>
      : plans.status === 'failed' ? <Failed retry={ground.retry} />
      : plans.status === 'ok' ? <ul>{plans.items.map((plan, i) => <PlanRow key={i} plan={plan} />)}</ul>
      : plans.status === 'none' ? <p className="note">{t('No building plan for this point. Then a house must normally fit to its neighbours (§ 34 BauGB). Outside of towns building is mostly forbidden (§ 35 BauGB). Ask the Bauamt.')}</p>
      : <p className="note">{t('No data: {state} has no open list for apps.', { state })} {state === 'Schleswig-Holstein' ? rich('{link} or ask the Bauamt of the town.', { link: <a href={SH_PLANS} target="_blank" rel="noreferrer">{t('Look in the official map')}</a> }) : t('Ask the Bauamt of the town for the Bebauungsplan.')}</p>}

    <b>{t('Groundwater')}</b> <span className="tiny">{t('important for a basement')}</span>
    {ground.error ? <Failed retry={ground.retry} /> : !water ? <p className="note">{t('Asking the official service ...')}</p>
      : water.status === 'failed' ? <Failed retry={ground.retry} />
      : water.status === 'ok' ? <WaterText water={water} basement={basement} /> : <p className="note">{t('No data for this point.')}</p>}

    <b>{t('Land price over the years')}</b>
    {state !== 'Hamburg' ? <p className="note">{t('No data: {state} has no open list of older land values for apps.', { state })}</p>
      : !priced ? <p className="note">{t('No data: there is no land value for houses here.')}</p>
      : history.error || history.data?.status === 'failed' ? <Failed retry={history.retry} />
      : !history.data ? <p className="note">{t('Searching all years, about 10 seconds ...')}</p>
      : history.data.status === 'ok' ? <Prices history={history.data} /> : <p className="note">{t('No data for this point.')}</p>}
    <p className="tiny">{[plans?.status === 'ok' && t('Plan: {source}', { source: plans.source }), water?.status === 'ok' && t('Groundwater: {source}', { source: water.source }) + (water.date ? t(', from {date}', { date: raw(water.date) }) : ''), history.data?.status === 'ok' && t('Prices: {source}', { source: history.data.source })]
      .filter(Boolean).map(text => <span key={String(text)}>{text}<br /></span>)}{(plans?.status === 'ok' || water?.status === 'ok') && t('Asked live, not saved in the app.')}</p>
  </div>;
}
