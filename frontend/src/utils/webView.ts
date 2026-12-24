/** True inside the mobile app, where the site runs in a WebView instead of a normal browser */
export const isAppWebView = (): boolean => {
  const ua = navigator.userAgent;
  return (
    'flutter_inappwebview' in window ||
    /; wv\)/.test(ua) ||
    // iOS WebViews leave out the "Safari/" part that real iOS browsers send
    (/iPhone|iPad|iPod/i.test(ua) && !/Safari\//i.test(ua))
  );
};
