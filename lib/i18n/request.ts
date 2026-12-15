import { getRequestConfig } from "next-intl/server";

export const DEFAULT_LOCALE = "en";

/**
 * English is the launch language. To add one, create `messages/<locale>`,
 * list it here, and choose the locale from the member's profile or cookie.
 */
export const LOCALES = ["en"] as const;

export default getRequestConfig(async () => {
  const locale = DEFAULT_LOCALE;
  return {
    locale,
    timeZone: "UTC",
    messages: (await import(`../../messages/${locale}/index.ts`)).default,
  };
});
