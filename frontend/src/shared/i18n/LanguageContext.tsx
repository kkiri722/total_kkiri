import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type AppLang = 'ko' | 'en';

const LANG_STORAGE_KEY = 'kkiri_lang';
const LANG_EXPLICIT_KEY = 'kkiri_lang_explicit_v1';
const EN_BANNER_DISMISSED_KEY = 'kkiri_en_banner_dismissed_v1';
const APP_MODE = (import.meta.env.VITE_APP_MODE || 'hub').trim().toLowerCase();

function readQueryLang(): AppLang | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = new URLSearchParams(window.location.search).get('lang');
    const normalized = raw?.trim().toLowerCase();
    if (normalized === 'en' || normalized === 'ko') {
      return normalized;
    }
  } catch {
    // ignore URL error
  }
  return null;
}

function resolveInitialAppLang(): AppLang {
  const queryLang = readQueryLang();
  if (queryLang) {
    try {
      window.localStorage?.setItem(LANG_STORAGE_KEY, queryLang);
      window.localStorage?.setItem(LANG_EXPLICIT_KEY, '1');
    } catch {
      // ignore storage error
    }
    return queryLang;
  }

  try {
    const saved = window.localStorage?.getItem(LANG_STORAGE_KEY);
    if (saved === 'ko' || saved === 'en') {
      return saved;
    }
  } catch {
    // ignore storage error
  }

  // Standalone studio keeps browser-language detection; web hub defaults to Korean
  if (APP_MODE === 'studio') {
    try {
      const browserLang = String(
        window.navigator.language || '',
      ).toLowerCase();
      return browserLang.startsWith('ko') ? 'ko' : 'en';
    } catch {
      return 'ko';
    }
  }
  return 'ko';
}

function detectNonKoreanBrowser(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const browserLang = String(window.navigator.language || '').toLowerCase();
    return Boolean(browserLang) && !browserLang.startsWith('ko');
  } catch {
    return false;
  }
}

function readExplicitChoice(): boolean {
  try {
    return Boolean(window.localStorage?.getItem(LANG_EXPLICIT_KEY));
  } catch {
    return false;
  }
}

function readBannerDismissed(): boolean {
  try {
    return window.sessionStorage?.getItem(EN_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

interface LanguageContextValue {
  lang: AppLang;
  isEn: boolean;
  setLang: (next: AppLang) => void;
  toggleLang: () => void;
  showEnBanner: boolean;
  dismissEnBanner: () => void;
}

const DEFAULT_LANG_CONTEXT: LanguageContextValue = {
  lang: 'ko',
  isEn: false,
  setLang: () => {},
  toggleLang: () => {},
  showEnBanner: false,
  dismissEnBanner: () => {},
};

const LanguageContext = createContext<LanguageContextValue>(DEFAULT_LANG_CONTEXT);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLang>(() => resolveInitialAppLang());
  const [hasExplicitChoice, setHasExplicitChoice] = useState<boolean>(() =>
    readExplicitChoice(),
  );
  const [bannerDismissed, setBannerDismissed] = useState<boolean>(() =>
    readBannerDismissed(),
  );
  const [isNonKoreanBrowser] = useState<boolean>(() => detectNonKoreanBrowser());

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
    } catch {
      // ignore DOM error
    }
  }, [lang]);

  const setLang = useCallback((next: AppLang) => {
    const normalized: AppLang = next === 'en' ? 'en' : 'ko';
    setLangState(normalized);
    setHasExplicitChoice(true);
    setBannerDismissed(true);
    try {
      window.localStorage?.setItem(LANG_STORAGE_KEY, normalized);
      window.localStorage?.setItem(LANG_EXPLICIT_KEY, '1');
    } catch {
      // ignore storage error
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'ko' : 'en');
  }, [lang, setLang]);

  const dismissEnBanner = useCallback(() => {
    setBannerDismissed(true);
    try {
      window.sessionStorage?.setItem(EN_BANNER_DISMISSED_KEY, '1');
    } catch {
      // ignore sessionStorage error
    }
  }, []);

  const showEnBanner = Boolean(
    APP_MODE !== 'studio' &&
      lang === 'ko' &&
      isNonKoreanBrowser &&
      !hasExplicitChoice &&
      !bannerDismissed,
  );

  return (
    <LanguageContext.Provider
      value={{
        lang,
        isEn: lang === 'en',
        setLang,
        toggleLang,
        showEnBanner,
        dismissEnBanner,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
