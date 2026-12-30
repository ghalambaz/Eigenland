import { useState } from 'react';
import { searchPlaces, type Result } from '../api/client';
import { t } from '../lib/i18n';
import { KIND_NAMES, useAsk } from '../lib/travel';

// Find a place by its name. It asks 0.3 seconds after the last letter.
export default function SearchBox({ label, onChoose }: { label: string; onChoose: (result: Result) => void }) {
  const [text, setText] = useState(''), wanted = text.trim();
  const found = useAsk(wanted.length >= 2 ? `search ${wanted}` : null, signal => searchPlaces(wanted, signal), () => false, 300);
  return <div className="place-search">
    <input type="search" dir="auto" aria-label={label} placeholder={t('Search a name ...')} value={text} maxLength={100} onChange={e => setText(e.target.value)} />
    {wanted.length >= 2 && <div className="place-results">
      {found.busy && <p className="tiny">{t('Searching ...')}</p>}
      {found.error && <p className="tag warn">{found.error}</p>}
      {found.value?.length === 0 && <p className="tiny">{t('Nothing found.')}</p>}
      {found.value?.map((r, i) => <button type="button" key={i} onClick={() => { setText(''); onChoose(r); }}>
        <b><bdi>{r.name}</bdi></b><small>{t(KIND_NAMES[r.kind])}{r.near && <> · <bdi>{r.near}</bdi></>}</small></button>)}
    </div>}
  </div>;
}
