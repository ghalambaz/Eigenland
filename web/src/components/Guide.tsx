import { ChevronDown } from 'lucide-react';
import { GUIDE, type Topic } from '../lib/guide';
import { t } from '../lib/i18n';

// A closed section below a choice. It opens with a click.
export default function Guide({ id, about }: { id: keyof typeof GUIDE; about?: string }) {
  const topic: Topic = GUIDE[id];
  return <details className="guide">
    <summary><ChevronDown size={15} />{about ? t('Pros, cons and tips: {about}', { about: t(about) }) : t('Pros, cons and tips')}</summary>
    <div className="guide-options">{topic.options.map(option => <div key={option.title}><b>{t(option.title)}</b>
      <ul className="pros">{option.pros.map(text => <li key={text}>{t(text)}</li>)}</ul>
      <ul className="cons">{option.cons.map(text => <li key={text}>{t(text)}</li>)}</ul></div>)}</div>
    <div className="guide-tips"><b>{t('Tips')}</b><ul>{topic.tips.map(text => <li key={text}>{t(text)}</li>)}</ul></div>
  </details>;
}
