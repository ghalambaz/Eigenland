import type { Directory, Text } from '../../api/client';
import { date, language } from '../../lib/i18n';

export const tx = (text: Text) => text[language()];
export const month = (yearMonth: string) => date(`${yearMonth}-01`, { month: 'long', year: 'numeric' });
export const sourceOf = (directory: Directory, id: string) => directory.sources.find(s => s.id === id);
