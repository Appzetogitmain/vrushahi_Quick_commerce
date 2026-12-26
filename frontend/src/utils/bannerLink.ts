export type BannerLink = { type: 'internal' | 'external'; to: string };

const SITE_HOSTS = ['vrumarket.com', 'www.vrumarket.com', 'localhost', '127.0.0.1'];
const SITE_PAGES = /^(product|category|categories|store|stores|search|orders|order-again|cart|checkout|wishlist|account|faq|support|about-us|policy|privacy-policy|sell-on-vrumarket|deliver-with-us)(?=[/?#]|$)/i;

/**
 * Reads the link an admin typed for a banner. Links to our own site, pasted in full
 * or as a path, open inside the app; other websites open by address.
 * Returns null when there is no link or it can't be opened.
 */
export const parseBannerLink = (value?: string | null): BannerLink | null => {
  const link = (value || '').trim();
  if (!link || /\s/.test(link)) return null;

  if (/^\/(?![/\\])/.test(link)) return { type: 'internal', to: link };
  if (SITE_PAGES.test(link)) return { type: 'internal', to: `/${link}` };

  const hasScheme = /^https?:\/\//i.test(link);
  const looksLikeDomain = /^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,})(:\d+)?([/?#]|$)/i.test(link);
  if (!hasScheme && !looksLikeDomain) return null;

  try {
    const url = new URL(hasScheme ? link : `https://${link}`);
    if (url.host === window.location.host || SITE_HOSTS.includes(url.hostname)) {
      return { type: 'internal', to: `${url.pathname}${url.search}${url.hash}` };
    }
    return { type: 'external', to: url.href };
  } catch {
    return null;
  }
};
