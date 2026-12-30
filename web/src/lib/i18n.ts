import { createElement, Fragment, type ReactNode } from 'react';
import { FA } from './fa';

// Two languages. The English text is the key; a missing translation stays English.
export type Language = 'en' | 'fa';
let current: Language = 'en';
export const language = () => current;
export function setLanguage(l: Language) {
  current = l === 'fa' ? 'fa' : 'en';
  document.documentElement.lang = current;
  document.documentElement.dir = current === 'fa' ? 'rtl' : 'ltr';
}

// The last language of this browser. The login page starts with it.
const KEY = 'eigenland.language';
let last: Language | null = null; // also works when localStorage is blocked
export const savedLanguage = (): Language => {
  if (last) return last;
  try { return localStorage.getItem(KEY) === 'fa' ? 'fa' : 'en'; } catch { return 'en'; }
};
export const rememberLanguage = (l: Language) => { last = l; try { localStorage.setItem(KEY, l); } catch { /* private mode */ } };

// An invisible "Arabic letter mark" (U+061C). Without it, a number after a Latin
// word ("10 kWp · 14,300") would be read left to right, together with the word.
const ALM = '\u061c';
export const rtlNumber = (text: string) => current === 'fa' ? ALM + text : text;

// A number or a number text as it is, with Persian digits in Farsi.
export function raw(value: number | string): string {
  const text = String(value);
  if (current !== 'fa') return text;
  const plain = /^[+-]?\d+(\.\d+)?$/.test(text);
  const digits = (plain ? text.replace('.', '٫').replace('-', '−') : text).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
  // Keep + and - on the left side of the number.
  return rtlNumber(plain && /^[+-]/.test(text) ? `\u2066${digits}\u2069` : digits);
}

// Latin names inside a Farsi sentence are kept together (like <bdi>).
const isolate = (text: string) => current === 'fa' && /[A-Za-z]/.test(text) ? `\u2068${text}\u2069` : text;

// Translate a whole sentence. {name} places are filled from vars.
export function t(text: string, vars?: Record<string, string | number>): string {
  // The same for numbers that are written inside a Farsi text: "55 dB(A) = 100".
  const found = current === 'fa' ? FA[text]?.replace(/([A-Za-z)²°])(\s*[^\sA-Za-z0-9\u0600-\u06ff]+\s*)(?=[۰-۹])/g, `$1${ALM}$2`) ?? text : text;
  return vars ? found.replace(/\{(\w+)\}/g, (all, key) => !(key in vars) ? all : typeof vars[key] === 'number' ? raw(vars[key]) : isolate(String(vars[key]))) : found;
}
// The same, for places that are filled with JSX (links, bold words).
export const rich = (text: string, vars: Record<string, ReactNode>): ReactNode[] =>
  t(text).split(/\{(\w+)\}/).map((part, i) => createElement(Fragment, { key: i }, i % 2 ? typeof vars[part] === 'number' ? raw(vars[part] as number) : vars[part] : part));

export const num = (n: number, options?: Intl.NumberFormatOptions) => rtlNumber(n.toLocaleString(current === 'fa' ? 'fa-IR' : 'en-US', options));
// Farsi keeps the Gregorian calendar, like the official documents.
const dates = () => current === 'fa' ? 'fa-IR-u-ca-gregory' : 'en-GB';
export const date = (text: string, options?: Intl.DateTimeFormatOptions) => rtlNumber(new Date(text).toLocaleDateString(dates(), options));
export const dateTime = (text: string, options?: Intl.DateTimeFormatOptions) => rtlNumber(new Date(text).toLocaleString(dates(), options));

// The area label is saved in English. Translate it only for the screen.
export const areaName = (label: string) => label.split(' + ').map(part => {
  const count = part.match(/^(\d+) districts$/)?.[1];
  return count ? t('{n} districts', { n: +count }) : t(part);
}).join(' + ');

// Why an uploaded book was not taken, and its small mistakes (internal/book).
const BOOK: [RegExp, string][] = [
  [/^(?<file>[\w.-]+\.(md|txt)): (?<rest>.+)$/, '{file}: {rest}'],
  [/^the file (?<name>.+) is in the zip twice$/, 'the file {name} is in the zip twice'],
  [/^(?<name>.+) is not readable$/, '{name} is not readable'],
  [/^(?<name>.+) is not saved as UTF-8 text$/, '{name} is not saved as UTF-8 text'],
  [/^the book is larger than (?<mb>\d+) MB$/, 'the book is larger than {mb} MB'],
  [/^the zip file is larger than (?<mb>\d+) MB$/, 'the zip file is larger than {mb} MB'],
  [/^checked\.txt must have a date like (?<example>.+)$/, 'checked.txt must have a date like {example}'],
  [/^the zip has no parts of the book \(files like (?<example>.+)\)$/, 'the zip has no parts of the book (files like {example})'],
  [/^need German \| English \| Farsi in the line (?<line>.+)$/, 'need German | English | Farsi in the line {line}'],
  [/^chapter "(?<id>.*)" has no Farsi text$/, 'chapter "{id}" has no Farsi text'],
  [/^chapter "(?<id>.*)": unknown line (?<line>.+)$/, 'chapter "{id}": unknown line {line}'],
  [/^chapter "(?<id>.*)": the short name can have only a-z, 0-9 and -$/, 'chapter "{id}": the short name can have only a-z, 0-9 and -'],
  [/^chapter "(?<id>.*)": this short name is used twice$/, 'chapter "{id}": this short name is used twice'],
  [/^chapter "(?<id>.*)": a title is missing \(de, en, fa\)$/, 'chapter "{id}": a title is missing (de, en, fa)'],
  [/^chapter "(?<id>.*)": the English or the Farsi text is empty$/, 'chapter "{id}": the English or the Farsi text is empty'],
  [/^chapter "(?<id>.*)": a source needs a name and an address with https:\/\/$/, 'chapter "{id}": a source needs a name and an address with https://'],
  [/^chapter "(?<id>.*)": link to an unknown chapter "(?<link>.*)"$/, 'chapter "{id}": link to an unknown chapter "{link}"'],
  [/^chapter "(?<id>.*)": (?<mark>titles \(##\)|table rows|list points|notes \(>\)|copy boxes|step lists): (?<en>\d+) in English, (?<fa>\d+) in Farsi$/, 'chapter "{id}": {mark}: {en} in English, {fa} in Farsi'],
  [/^chapter "(?<id>.*)": a table row has another number of cells: (?<line>.+)$/, 'chapter "{id}": a table row has another number of cells: {line}'],
];

// Messages of the server and of the collectors arrive in English.
export function serverText(message: string): string {
  const long = message.match(/^the text is too long \(more than (\d+) letters\)$/)?.[1];
  if (long) return t('the text is too long (more than {n} letters)', { n: +long });
  for (const [pattern, text] of BOOK) {
    const found = message.match(pattern);
    if (found) return t(text, Object.fromEntries(Object.entries(found.groups ?? {}).map(([key, value]) => [key, key === 'rest' ? serverText(value) : key === 'mark' ? t(value) : /^\d+$/.test(value) ? +value : value])));
  }
  const skipped = message.match(/^(\d+) objects without value or shape were skipped$/)?.[1];
  return skipped ? t('{n} objects without value or shape were skipped', { n: +skipped }) : t(message);
}
