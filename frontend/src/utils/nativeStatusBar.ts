const STORAGE_KEY = 'nativeTopSpace';
// Android's own navigation bar is at most 48px, so a larger gap includes the status bar
const MAX_NAVIGATION_BAR = 50;

/**
 * Some app builds already place the WebView below the status bar while Android still
 * reports the status bar as a safe-area inset, so the space shows twice. This finds how
 * much space the app has added and stores it in --native-top-space, which .app-screen
 * takes off its own. When nothing can be detected the normal space stays.
 */
export const trackNativeStatusBar = () => {
  const apply = (space: number) =>
    document.documentElement.style.setProperty('--native-top-space', `${space}px`);
  const isTyping = () => !!document.activeElement?.matches('input, textarea, select');

  let saved = 0;
  try {
    saved = Number(localStorage.getItem(STORAGE_KEY)) || 0;
    if (saved > 0) apply(saved);
  } catch {
    // Storage is blocked: detect again on every start
  }

  const unusedHeight = window.screen.height - window.innerHeight;
  if (window.innerHeight > window.innerWidth && unusedHeight > MAX_NAVIGATION_BAR && !isTyping()) {
    apply(unusedHeight);
  }

  // A touch gives the exact position of the WebView on the screen
  const onTouch = (event: TouchEvent) => {
    const touch = event.touches[0];
    // The keyboard can move the WebView, so don't measure while it may be open
    if (!touch || isTyping()) return;
    const space = Math.round(touch.screenY - touch.clientY);
    if (space < 0 || space > 150) return;
    // 0 only matters when an app update has removed the space saved earlier
    if (space === 0 && !saved) return;
    apply(space);
    try {
      localStorage.setItem(STORAGE_KEY, String(space));
    } catch {
      // Not saved, measured again next time
    }
    window.removeEventListener('touchstart', onTouch);
  };
  window.addEventListener('touchstart', onTouch, { passive: true });
};
