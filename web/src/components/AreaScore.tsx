import { areaScore, NAMES, scoreText, type Criterion, type Parts } from '../lib/score';
import { raw, t } from '../lib/i18n';
import { PrioritiesForm } from './Priorities';

// Shows why a place has its score, and lets the user change what is important.
export default function AreaScore({ parts, priorities, testing, onPriorities, onSave }: { parts: Parts; priorities: Criterion[]; testing: boolean; onPriorities: (p: Criterion[]) => void; onSave: () => void }) {
  const total = areaScore(parts, priorities);
  return <div className="demo-box"><div className="score-ring" style={{ borderBottom: 0, paddingTop: 0 }}><div className={`score ${total === null ? 'muted' : ''}`} style={{ color: total === null ? undefined : scoreText(total, 20, 80) }}>{total === null ? '–' : raw(total)}</div>
      <div><b>{t('Area score')}</b><div className="score-label">{total === null ? t('No data yet') : t('How good is the place, with your priorities')}</div></div></div>
    <table className="breakdown"><tbody>{priorities.map((key, i) => <tr key={key}><td>{raw(i + 1)}. {t(NAMES[key])}</td><td>{parts[key] == null ? t('No data') : t('{points} of 100', { points: parts[key]! })}</td></tr>)}</tbody></table>
    <details className="guide"><summary>{t('Change the priorities')}</summary><div style={{ padding: '0 14px 12px' }}>
      <PrioritiesForm priorities={priorities} onChange={onPriorities} testing={testing} onSave={onSave} /></div></details></div>;
}
