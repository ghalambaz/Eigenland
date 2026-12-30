import { Fragment } from 'react';
import { Bus, ChevronRight, Footprints, Ship, TramFront, TrainFront, TrainFrontTunnel } from 'lucide-react';
import type { Leg } from '../api/client';
import { t } from '../lib/i18n';
import { MODE_COLOR } from '../lib/mapLayers';
import { minutes } from '../lib/travel';

const KINDS = {
  'U-Bahn': ['U-Bahn', TrainFrontTunnel], 'S-Bahn': ['S-Bahn', TrainFront], Train: ['Regional train', TrainFront],
  Tram: ['Tram', TramFront], Ferry: ['Ferry', Ship], Bus: ['Bus', Bus],
} as const;

// Black or white, the one with more contrast on this color.
function textOn(color: string) {
  const parts = color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!parts) return '#fff';
  const [r, g, b] = parts.slice(1).map(hex => { const c = parseInt(hex, 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 > 1.05 / (light + 0.05) ? '#000' : '#fff';
}

// A line with its kind in words, so it is clear without color too.
export default function LineBadge({ line, mode, color }: { line: string; mode?: string | null; color?: string | null }) {
  const kind = mode && mode in KINDS ? KINDS[mode as keyof typeof KINDS] : null, Icon = kind?.[1];
  const background = color || (mode && MODE_COLOR[mode]) || '#475569', word = t(kind ? kind[0] : 'Line');
  return <span className="line-badge" style={{ background, color: textOn(background) }}>{Icon && <Icon size={13} aria-hidden />}
    {/* Two Latin words ("S-Bahn S1") stay left to right, also in Farsi. */}
    <span className="line-text" dir={/[A-Za-z]/.test(word) ? 'ltr' : undefined}><span>{word}</span> <bdi>{line}</bdi></span></span>;
}

// The whole trip in one row: walk 4 min > S-Bahn S1 > U-Bahn U3 > walk 2 min.
export function Chain({ legs }: { legs: Leg[] }) {
  return <span className="chain">{legs.filter(leg => leg.line || leg.minutes > 0).map((leg, i) => <Fragment key={i}>
    {i > 0 && <ChevronRight size={13} className="mirror" aria-hidden />}
    {leg.line ? <LineBadge line={leg.line} mode={leg.mode} color={leg.color} />
      : <span className="chain-walk" title={t('Walk')}><Footprints size={13} aria-label={t('Walk')} />{minutes(leg.minutes)}</span>}
  </Fragment>)}</span>;
}

// The lines of one stop, "S1, 9". known = what we know about each line name.
export type Known = Map<string, { mode: string | null; color: string | null }>;
export function StopLines({ lines, modes, known, most = 5 }: { lines: string; modes: string | null; known: Known; most?: number }) {
  const all = lines.split(', '), only = modes && !modes.includes(',') ? modes : null;
  return <span className="chain">{all.slice(0, most).map(line => <LineBadge key={line} line={line} mode={known.get(line)?.mode ?? only} color={known.get(line)?.color} />)}
    {all.length > most && <bdi dir="ltr">+{all.length - most}</bdi>}</span>;
}
