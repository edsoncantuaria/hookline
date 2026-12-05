import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { en } from "./i18n/catalog-en.js";
import { ptBR } from "./i18n/catalog-pt-BR.js";
import { es } from "./i18n/catalog-es.js";
import type { Dict, Lang } from "./i18n/types.js";

export type { Lang } from "./i18n/types.js";

type Translations = Record<Lang, Dict>;

export const translations: Translations = {
  en,
  "pt-BR": ptBR,
  es,
};

interface I18nState {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nState | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem("hookline.lang") as Lang) || "en");
  const setLang = (lang: Lang) => {
    setLangState(lang);
    localStorage.setItem("hookline.lang", lang);
    document.documentElement.lang = lang;
  };
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const t = useMemo(() => (key: string) => translations[lang][key] ?? translations.en[key] ?? key, [lang]);
  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n");
  return ctx;
}
