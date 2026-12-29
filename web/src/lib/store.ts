import { useEffect, useState } from 'react';

// Keeps a value in this browser. Moves to the database with the login (P3).
export function useStored<T>(key: string, fallback: T, upgrade = (old: Record<string, unknown>) => old) {
  const read = (): T => {
    try { const text = localStorage.getItem(key); return text ? { ...(fallback as object), ...upgrade(JSON.parse(text)) } as T : fallback; }
    catch { return fallback; }
  };
  const [value, setValue] = useState<T>(read);
  useEffect(() => setValue(read()), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (next: T) => { setValue(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ } };
  return [value, save] as const;
}
export const isStored = (key: string) => { try { return localStorage.getItem(key) !== null; } catch { return false; } };
