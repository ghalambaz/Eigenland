import { changeWeight } from '../lib/calc';
import { raw, t } from '../lib/i18n';
import { areaScore, PARTS, scoreText, type Parts } from '../lib/score';

// The priorities of the user: how much each part counts. Together 100%.
export function Weights({ weights, onWeights }: { weights: number[]; onWeights: (w: number[]) => void }) {
  return <>{PARTS.map(([key, name, rule], i) => <div className="weight-row" key={key}><span>{t(name)}</span><b>{t('{n}%', { n: Math.round(weights[i]) })}</b><input type="range" min="0" max="100" aria-label={t(name)} value={weights[i]} onChange={e => onWeights(changeWeight(weights, i, +e.target.value))} /><span className="tiny" style={{ gridColumn: '1/-1' }}>{t(rule)}</span></div>)}</>;
}

// Shows why a place has its score, and lets the user change the weights.
export default function AreaScore({ parts, weights, testing, onWeights, onSave }: { parts: Parts; weights: number[]; testing: boolean; onWeights: (w: number[]) => void; onSave: () => void }) {
  const total = areaScore(parts, weights);
  return <div className="demo-box"><div className="score-ring" style={{ borderBottom: 0, paddingTop: 0 }}><div className={`score ${total === null ? 'muted' : ''}`} style={{ color: total === null ? undefined : scoreText(total, 20, 80) }}>{total === null ? '–' : raw(total)}</div>
      <div><b>{t('Area score')}</b><div className="score-label">{total === null ? t('No data yet') : t('How good is the place, with your weights')}</div></div></div>
    <table className="breakdown"><tbody>{PARTS.map(([key, name, rule], i) => <tr key={key}><td title={t(rule)}>{t(name)}</td><td>{parts[key] === null ? t('No data') : t('{points} × {weight}%', { points: parts[key]!, weight: Math.round(weights[i]) })}</td></tr>)}</tbody></table>
    <details className="guide"><summary>{t('Change the weights')}</summary><div style={{ padding: '0 14px 12px' }}>
      <Weights weights={weights} onWeights={onWeights} />
      <button className="btn primary" disabled={!testing} onClick={onSave}>{t('Save as my default')}</button></div></details></div>;
}
