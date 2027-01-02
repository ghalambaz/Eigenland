import { ChevronDown } from 'lucide-react';
import { date, rich, t } from '../../lib/i18n';

const Link = ({ to, text }: { to: string; text?: string }) => <a href={to} target="_blank" rel="noreferrer">{text ? t(text) : <bdi dir="ltr">{to.replace('https://', '')}</bdi>}</a>;

// How to get an own API key, how to use it and what it costs. Prices checked on 2 Jan 2027.
export default function KeyHelp({ open }: { open?: boolean }) {
  return <details className="guide" open={open}>
    <summary><ChevronDown size={15} />{t('How do I get a key?')}</summary>
    <div className="note" style={{ margin: 0, padding: '0 14px 12px' }}>
      <ol className="ask-steps">
        <li>{rich('Open {link} and create an account. This is a separate account: a Claude Pro or Max plan does not replace the key.', { link: <Link to="https://platform.claude.com" /> })}</li>
        <li>{rich('Buy credit on the {link}, at least 5 US dollars. There is no free test. (Max, Ultra and Team plans can include monthly API credits.)', { link: <Link to="https://platform.claude.com/spending/billing" text="Billing page" /> })}</li>
        <li>{t('Set a monthly limit there if you can, so a mistake cannot cost much.')}</li>
        <li>{rich('Open {link}, click "Create key". Name: for example "Eigenland". Scope: choose one workspace, not "Organization".', { link: <Link to="https://platform.claude.com/keys/api-keys" text="API keys" /> })}</li>
        <li>{rich('Copy the key at once: it is shown only once. It begins with {start}.', { start: <code dir="ltr">sk-ant-api</code> })}</li>
        <li>{t('Paste it in Settings, part "AI", and save.')}</li>
      </ol>
      <h3 className="group">{t('How do I use it?')}</h3>
      <p>{t('Map > Advisor > Describe: choose Local or Claude for each question.')}<br />{t('"Ask AI": questions about the book.')}<br />{t('Web search: under the results of "Describe".')}</p>
      <h3 className="group">{t('What does it cost?')}</h3>
      <p>{t('Describe: less than 1 US cent.')}<br />{t('Web search: 1 cent for each search (at most 4), plus the text that the AI reads.')}<br />
        {t('Book: the first question ≈ 20 to 30 US cents, because the whole book is sent. The next questions within 5 minutes ≈ 1 to 3 cents.')}<br />{t('Local: free.')}</p>
      <p className="tiny">{rich('≈ estimate, prices of {date}: {link}', { date: date('2027-01-02'), link: <Link to="https://platform.claude.com/docs/en/about-claude/pricing" text="price list of Anthropic" /> })}</p>
      <p><b>{t('Never send the key to anybody, also not in a chat.')}</b></p>
    </div>
  </details>;
}
