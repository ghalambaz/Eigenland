import { useEffect, useState } from 'react';
import { getAi, type Ai } from '../../api/client';

// Which AI can this user use? Asked again each time the part is opened. null = not known yet.
export default function useAi(open: boolean) {
  const [ai, setAi] = useState<Ai | null>(null);
  useEffect(() => {
    if (!open) return;
    let old = false;
    getAi().then(next => { if (!old) setAi(next); }).catch(() => { if (!old) setAi({ local: false, localName: '', claude: false, keyEnd: '' }); });
    return () => { old = true; };
  }, [open]);
  return ai;
}
