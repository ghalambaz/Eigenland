import type { Book, Chapter, Title } from '../api/client';
import { language } from './i18n';

export type Lang = 'en' | 'fa' | 'both';

// Search in three languages. Different ways to write the same letter must
// match: Arabic and Persian ye and kaf, half spaces, ä and a, Persian digits.
export const simple = (text: string) => text.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '')
  .replace(/ي|ى/g, 'ی').replace(/ك/g, 'ک').replace(/\u200c/g, ' ').replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/[٬,](?=\d{3})/g, '');

const plain = (text: string) => text.replace(/\[\[[a-z0-9-]+\]\]|\*\*|^```.*$|^(##|>|-)\s/gm, '').replace(/\s*\|\s*/g, ' · ').replace(/\s+/g, ' ');

export interface Hit { chapter: Chapter; part: Title; points: number; text: string; fa: boolean }

// Every word must be in the chapter. A word in the title counts most.
export function searchBook(book: Book, query: string): Hit[] {
  const words = simple(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return book.parts.flatMap(part => part.chapters.map(chapter => {
    const title = simple(Object.values(chapter.title).join(' ')), keys = simple(chapter.keys), en = plain(chapter.text.en), fa = plain(chapter.text.fa);
    const body = simple(`${en} ${fa}`);
    let points = 0;
    for (const word of words) {
      const found = (title.includes(word) ? 20 : 0) + (keys.includes(word) ? 8 : 0) + Math.min(6, body.split(word).length - 1);
      if (!found) return null;
      points += found;
    }
    const inFa = !simple(en).includes(words[0]) && simple(fa).includes(words[0]);
    return { chapter, part: part.title, points, fa: inFa, text: around(inFa ? fa : en, words[0]) };
  })).filter(hit => hit !== null).sort((a, b) => b.points - a.points);
}

// Some words before and after the found word.
function around(text: string, word: string) {
  const list = text.split(' '), at = Math.max(0, list.findIndex(w => simple(w).includes(word)));
  const from = Math.max(0, at - 8);
  return `${from ? '... ' : ''}${list.slice(from, at + 20).join(' ')} ...`;
}

export const searchWords = (words: Title[], query: string) => {
  const q = simple(query).trim(); // q = query
  return q ? words.filter(w => simple(`${w.de} ${w.en} ${w.fa}`).includes(q)) : words;
};

const KEY = 'eigenland.book.language';
// Without an own choice, the book starts in the language of the app.
export const savedLang = (): Lang => { try { const l = localStorage.getItem(KEY); return l === 'en' || l === 'fa' || l === 'both' ? l : language(); } catch { return language(); } };
export const saveLang = (lang: Lang) => { try { localStorage.setItem(KEY, lang); } catch { /* private mode */ } };
