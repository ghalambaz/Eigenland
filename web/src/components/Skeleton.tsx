import { t } from '../lib/i18n';

const Lines = ({ n }: { n: number }) => <>{Array.from({ length: n }, (_, i) => <i key={i} />)}</>;

// Calm grey shapes while data comes. Screen readers hear the text.
export default function Skeleton({ cards = 0, lines = 4 }: { cards?: number; lines?: number }) {
  return <div className="skeleton" role="status"><span className="sr-only">{t('Loading ...')}</span>
    {cards > 0 ? <div className="page-grid" aria-hidden>{Array.from({ length: cards }, (_, i) => <div className="tile" key={i}><Lines n={lines} /></div>)}</div>
      : <div aria-hidden><Lines n={lines} /></div>}</div>;
}
