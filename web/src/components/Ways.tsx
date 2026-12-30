import { Footprints, Repeat } from 'lucide-react';
import type { Leg, Way } from '../api/client';
import { raw, t } from '../lib/i18n';
import { changes, clock, minutes } from '../lib/travel';
import LineBadge, { Chain } from './LineBadge';

// Minutes between two times of one day, "07:56" to "08:02".
const between = (from: string, to: string) => {
  const [a, b] = [from, to].map(time => +time.slice(0, 2) * 60 + +time.slice(3));
  return (b - a + 1440) % 1440;
};

// One way step by step, from top to bottom.
function Timeline({ legs }: { legs: Leg[] }) {
  const items: React.ReactNode[] = [];
  let ride: Leg | null = null, walk: Leg | null = null; // the last ride, and a walk after it
  legs.forEach((leg, i) => {
    if (!leg.line) { walk = leg.minutes > 0 ? leg : null; return; }
    if (ride) {
      const wait = between(ride.arrive, leg.depart);
      items.push(<li key={`change ${i}`} className="change"><Repeat size={15} aria-hidden />
        <div>{wait > 0 ? t('Change here, {n} min', { n: wait }) : t('Change here')}{walk && <small>{t('Walk ≈ {n} min to {to}', { n: walk.minutes, to: walk.to })}</small>}</div></li>);
    } else if (walk) items.push(<li key={`walk ${i}`}><Footprints size={15} aria-hidden /><div>{t('Walk ≈ {n} min to {to}', { n: walk.minutes, to: walk.to })}</div></li>);
    const stops = leg.path.length - 1;
    items.push(<li key={i} className="ride" style={{ borderColor: leg.color || undefined }}>
      <div><LineBadge line={leg.line} mode={leg.mode} color={leg.color} />
        <p><b>{clock(leg.depart)}</b> <bdi>{leg.from}</bdi></p>
        <small>{stops === 1 ? t('1 stop') : t('{n} stops', { n: stops })} · {minutes(leg.minutes)}</small>
        <p><b>{clock(leg.arrive)}</b> <bdi>{leg.to}</bdi></p></div></li>);
    ride = leg; walk = null;
  });
  const end = legs.at(-1);
  if (end && !end.line && end.minutes > 0) items.push(<li key="end"><Footprints size={15} aria-hidden /><div>{t('Walk ≈ {n} min to the target (B)', { n: end.minutes })}</div></li>);
  return <ol className="timeline">{items}</ol>;
}

// All ways by public transport. The selected one is drawn on the map, a click shows its steps.
// The steps start closed, so that more ways are visible at once.
export default function Ways({ ways, selected, open, onSelect }: { ways: Way[]; selected: number; open: boolean; onSelect: (i: number) => void }) {
  const fewest = Math.min(...ways.map(w => w.changes));
  const fewestAt = ways[0].changes > fewest ? ways.findIndex(w => w.changes === fewest) : -1;
  return <ul className="ways">{ways.map((way, i) => {
    const starts = way.starts?.length ? way.starts : [way.depart];
    return <li key={i} className={i === selected ? 'active' : ''}>
      <button aria-expanded={open && i === selected} onClick={() => onSelect(i)}>
        <span className="way-head"><b>{minutes(way.minutes)}</b>{i === 0 && <span className="tag">{t('Fastest')}</span>}{i === fewestAt && <span className="tag">{t('Fewest changes')}</span>}</span>
        <Chain legs={way.legs} />
        <small>{changes(way.changes)} · {t('for example {times}', { times: starts.slice(0, 4).map(raw).join(t(', ')) })}{starts.length > 4 && <> <bdi dir="ltr">+{raw(starts.length - 4)}</bdi></>}</small>
      </button>
      {open && i === selected && <Timeline legs={way.legs} />}
    </li>;
  })}</ul>;
}
