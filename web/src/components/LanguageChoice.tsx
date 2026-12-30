import { language, t, type Language } from '../lib/i18n';

const LANGUAGES: [Language, string][] = [['en', 'English'], ['fa', 'فارسی']];

export default function LanguageChoice({ onChange }: { onChange: (l: Language) => void }) {
  return <div className="row language-choice" role="group" aria-label={t('Language')}>{LANGUAGES.map(([key, name]) =>
    <button key={key} type="button" lang={key} className={`btn ${language() === key ? 'primary' : ''}`} aria-pressed={language() === key} onClick={() => onChange(key)}>{name}</button>)}</div>;
}
