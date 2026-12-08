import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { km, type MessageKey } from './km';
import { en } from './en';
import { readStore, writeStore } from '../lib/storage';
import { formatNumber, type Lang } from '../lib/format';

const dictionaries: Record<Lang, Record<MessageKey, string>> = { km, en };

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  let text = dictionaries[lang][key] ?? dictionaries.km[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      const value = typeof v === 'number' ? formatNumber(v, lang) : v;
      text = text.split(`{${k}}`).join(value);
    }
  }
  return text;
}

interface I18nValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
  n: (value: number, digits?: number, minDigits?: number) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children, initialLang }: { children: ReactNode; initialLang?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initialLang ?? readStore<Lang>('lang', 'km'));

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    writeStore('lang', l);
  }, []);

  const value = useMemo<I18nValue>(
    () => ({
      lang,
      setLang,
      t: (key, vars) => translate(lang, key, vars),
      n: (value, digits, minDigits) => formatNumber(value, lang, digits, minDigits),
    }),
    [lang, setLang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
