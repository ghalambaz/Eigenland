import type { CSSProperties } from 'react';
import { t } from '../lib/i18n';

// Set by the build, for example "v0.62". "+" at the end = built with changes that are not committed.
const VERSION = import.meta.env.VITE_VERSION || 'dev';

export function Version() {
  const title = t('Version {version}', { version: VERSION }) + (VERSION.endsWith('+') ? ' · ' + t('with changes that are not committed yet') : '');
  return <small className="brand-version" dir="ltr" title={title}>{VERSION}</small>;
}

export const Brand = ({ style }: { style?: CSSProperties }) => <div className="brand" dir="ltr" style={style}><span className="brand-mark">e</span><span className="brand-name">eigenland</span><Version /></div>;
