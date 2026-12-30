import { useEffect, useState } from 'react';
import { getGround, getHistory, type Ground as GroundData, type History, type Place, type Plan, type Water } from '../api/client';
import { money } from '../lib/calc';

const SH_PLANS = 'https://www.schleswig-holstein.de/bauleitplanung';
const day = (text: string) => { const date = new Date(text); return Number.isNaN(date.getTime()) ? text : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };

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

const Failed = ({ retry }: { retry: () => void }) => <p className="note">The official service does not answer now. <button className="chapter-link" onClick={retry}>Try again</button></p>;

function PlanRow({ plan }: { plan: Plan }) {
  return <li><b>{plan.name}</b>{plan.draft ? ' · new plan, the city still works on it' : plan.date && ` · since ${day(plan.date)}`}
    {(plan.pdf || plan.reason) && <div className="ground-links">{plan.pdf && <a href={plan.pdf} target="_blank" rel="noreferrer">Open the plan (PDF)</a>}
      {plan.reason && <a href={plan.reason} target="_blank" rel="noreferrer">Why? Explanation (PDF)</a>}</div>}
    {plan.name.startsWith('BS') && <small>Baustufenplan: an old plan from the 1950s. It still counts.</small>}</li>;
}

function WaterText({ water, basement }: { water: Water; basement: boolean }) {
  const fact = water.kind === 'depth' ? `Highest groundwater in 2018: ${water.value.replaceAll(',', '.').replace(' bis ', ' to ')} m below the ground (minimaler Flurabstand).`
    : water.kind === 'level' ? `Usual highest groundwater: ${LEVEL[water.value]} (Grundwasserstufe ${water.value} of 7).` : `Soil: ${water.value}. The map has no depth of the water.`;
  const advice = water.risk === 'high' ? water.kind === 'soil' ? 'Wet soil. A basement needs special protection here and can be much more expensive.' : 'The water is near the surface. A basement must be waterproof (weiße Wanne) and can be much more expensive.'
    : water.risk === 'low' ? 'Good for a basement.' : 'Not clear for a basement.';
  return <><p className="note">{fact}</p>
    <p className={`tag ${water.risk === 'high' ? 'warn' : ''}`} style={{ display: 'block', lineHeight: 1.5 }}>{advice}{basement && water.risk !== 'low' && ' Your plan has a basement.'}</p>
    <p className="tiny">Only a soil report (Baugrundgutachten) of the plot is certain. Get it before you sign.</p></>;
}

function Prices({ history }: { history: History }) {
  const { years } = history, first = years[0], last = years[years.length - 1];
  const top = years.reduce((a, b) => b.value > a.value ? b : a), change = (from: number) => { const n = Math.round((last.value / from - 1) * 100); return `${n > 0 ? '+' : ''}${n}%`; };
  const text = years.length === 1 ? `Only one year: ${last.year}, ${money(last.value)}/m².` : `${first.year}: ${money(first.value)}/m² → ${last.year}: ${money(last.value)}/m² (${change(first.value)}).${top.year !== last.year && top.year !== first.year ? ` The top was ${top.year} with ${money(top.value)}/m², since then ${change(top.value)}.` : ''}`;
  const all = Array.from({ length: last.year - first.year + 1 }, (_, i) => ({ year: first.year + i, value: years.find(y => y.year === first.year + i)?.value }));
  return <><p className="note">{text}</p>
    {years.length > 1 && <div className="price-bars" role="img" aria-label={years.map(y => `${y.year}: ${money(y.value)}`).join(', ')}>
      {all.map(({ year, value }) => <div key={year} title={value ? `${year}: ${money(value)}/m²` : `${year}: no data`}><span className={year === last.year ? 'now' : ''} style={{ height: value ? Math.round(value / top.value * 75) : 0 }} /><small>{(year - first.year) % 4 === 0 || year === last.year ? `'${String(year).slice(2)}` : ''}</small></div>)}</div>}
    <p className="tiny">Official land value for houses{history.street && ` in ${history.street}`}{history.plotSize && `, always for a plot of ${history.plotSize} m²`}. {first.year > 2010 && ` The official list has no older value for exactly this zone.`} Old prices do not tell the future.</p></>;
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
    <b>Building plan</b> <span className="tiny">Bebauungsplan: what you may build here</span>
    {ground.error ? <Failed retry={ground.retry} /> : !plans ? <p className="note">Asking the official service ...</p>
      : plans.status === 'failed' ? <Failed retry={ground.retry} />
      : plans.status === 'ok' ? <ul>{plans.items.map((plan, i) => <PlanRow key={i} plan={plan} />)}</ul>
      : plans.status === 'none' ? <p className="note">No building plan for this point. Then a house must normally fit to its neighbours (§ 34 BauGB). Outside of towns building is mostly forbidden (§ 35 BauGB). Ask the Bauamt.</p>
      : <p className="note">No data: {state} has no open list for apps. {state === 'Schleswig-Holstein' ? <><a href={SH_PLANS} target="_blank" rel="noreferrer">Look in the official map</a> or ask the Bauamt of the town.</> : 'Ask the Bauamt of the town for the Bebauungsplan.'}</p>}

    <b>Groundwater</b> <span className="tiny">important for a basement</span>
    {ground.error ? <Failed retry={ground.retry} /> : !water ? <p className="note">Asking the official service ...</p>
      : water.status === 'failed' ? <Failed retry={ground.retry} />
      : water.status === 'ok' ? <WaterText water={water} basement={basement} /> : <p className="note">No data for this point.</p>}

    <b>Land price over the years</b>
    {state !== 'Hamburg' ? <p className="note">No data: {state} has no open list of older land values for apps.</p>
      : !priced ? <p className="note">No data: there is no land value for houses here.</p>
      : history.error || history.data?.status === 'failed' ? <Failed retry={history.retry} />
      : !history.data ? <p className="note">Searching all years, about 10 seconds ...</p>
      : history.data.status === 'ok' ? <Prices history={history.data} /> : <p className="note">No data for this point.</p>}
    <p className="tiny">{[plans?.status === 'ok' && `Plan: ${plans.source}`, water?.status === 'ok' && `Groundwater: ${water.source}${water.date ? `, from ${water.date}` : ''}`, history.data?.status === 'ok' && `Prices: ${history.data.source}`]
      .filter(Boolean).map(text => <span key={String(text)}>{text}<br /></span>)}{(plans?.status === 'ok' || water?.status === 'ok') && 'Asked live, not saved in the app.'}</p>
  </div>;
}
