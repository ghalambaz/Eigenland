import { useEffect, useState } from 'react';
import { t } from '../../lib/i18n';

// A calm wait for the AI: what happens, how long it normally takes, and a way out.
export default function Wait({ text, normal, onCancel }: { text: string; normal: string; onCancel: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = Date.now(), timer = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 500);
    return () => clearInterval(timer);
  }, []);
  return <div className="ai-wait">
    <p role="status"><b>{text}</b><br />{normal}</p>
    <div className="ai-wait-bar" aria-hidden="true"><span /></div>
    <div className="row"><span className="tiny">{t('{n} seconds passed', { n: seconds })}</span><button type="button" className="btn small" onClick={onCancel}>{t('Cancel')}</button></div>
  </div>;
}
