/**
 * Sub-path the site is served under, e.g. '/enter' for https://app.surinsugar.com/enter — '' when it has its own domain.
 * Set at build time from PUBLIC_URL in api/.env (or BASE_PATH) by next.config.ts — rebuild the web after changing it.
 * Next adds it to <Link>, router.push/replace and redirect() by itself; plain <a href>, <img src>, fetch() and
 * location.href do not — wrap those paths with withBase().
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export const withBase = (path: string) => `${BASE_PATH}${path}`;

/** location.pathname without the base path — for values later passed to router.replace(), which adds it again. */
export const stripBase = (pathname: string) =>
  BASE_PATH && pathname.startsWith(BASE_PATH) ? pathname.slice(BASE_PATH.length) || '/' : pathname;
