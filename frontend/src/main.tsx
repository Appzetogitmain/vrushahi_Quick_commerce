import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import './styles/anti-flash.css'
import { reloadForNewVersion } from './utils/chunkReload'
import { trackNativeStatusBar } from './utils/nativeStatusBar'

// Vite fires this when a lazy chunk 404s (stale tab after a deploy)
window.addEventListener('vite:preloadError', (event) => {
  if (reloadForNewVersion()) event.preventDefault();
});

// Set background immediately to prevent flash
if (document.documentElement) {
  document.documentElement.style.backgroundColor = '#ffffff';
}

// The Android app's WebView can draw under the status bar while reporting a
// zero safe-area inset, so give headers a fallback height (see index.css)
const isAndroidWebView =
  /Android/i.test(navigator.userAgent) &&
  (/; wv\)/.test(navigator.userAgent) || 'flutter_inappwebview' in window);
if (isAndroidWebView) {
  document.documentElement.style.setProperty('--status-bar-fallback', '40px');
  trackNativeStatusBar();
}

const rootElement = document.getElementById('root');
if (rootElement) {
  rootElement.style.backgroundColor = '#ffffff';
}

ReactDOM.createRoot(rootElement!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

