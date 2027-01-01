import { useCallback, useSyncExternalStore } from "react";
import { currentLanguage, subscribeLanguage, translate, type LanguageCode } from "./i18n";

const serverLanguage = (): LanguageCode => "en";

/** A stable translator until the active language changes, also for memoized search results. */
export function useTranslation() {
  const language = useSyncExternalStore(subscribeLanguage, currentLanguage, serverLanguage);
  return useCallback(
    (key: string, values?: Record<string, string | number>) => translate(language, key, values),
    [language]
  );
}
