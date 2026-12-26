type ShareResult = 'shared' | 'copied' | 'failed';

const LIVE_SITE = 'https://vrumarket.com';

/** The address the mobile app opens directly; it is only registered for the main domain */
const getProductUrl = (productId: string) => {
  const isLive = /(^|\.)vrumarket\.com$/.test(window.location.hostname);
  return `${isLive ? LIVE_SITE : window.location.origin}/product/${productId}`;
};

/**
 * Shares a product link. The product picture comes with it as the link preview.
 * Android WebViews have no share menu, so the app is asked to open its own
 * through the "shareContent" handler.
 */
export const shareProduct = async (productId: string, name?: string): Promise<ShareResult> => {
  const url = getProductUrl(productId);
  const title = name || 'VruMarket';
  const text = name ? `Check out ${name} on VruMarket!` : 'Check out this product on VruMarket!';

  try {
    const app = (window as any).flutter_inappwebview;
    // Older app versions don't have the handler and answer null
    if (app?.callHandler && (await app.callHandler('shareContent', { title, text, url })) === true) {
      return 'shared';
    }
  } catch (err) {
    console.error('App share failed:', err);
  }

  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      // The user closed the share menu
      if ((err as Error)?.name === 'AbortError') return 'shared';
      console.error('Error sharing:', err);
    }
  }

  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
};
