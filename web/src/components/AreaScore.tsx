import { NAMES, type Criterion, type Parts } from '../lib/score';
import { raw, t } from '../lib/i18n';

// Why a place has its score: the points of each priority. The priorities are changed at the top.
export default function AreaScore({ parts, priorities }: { parts: Parts; priorities: Criterion[] }) {
  return <div className="demo-box"><b>{t('Points for each priority')}</b>
    <table className="breakdown"><tbody>{priorities.map((key, i) => <tr key={key}><td>{raw(i + 1)}. {t(NAMES[key])}</td><td>{parts[key] == null ? t('No data') : t('{points} of 100', { points: parts[key]! })}</td></tr>)}</tbody></table></div>;
}
