import { useEffect, useState } from 'react';

// Browser bars change the height by less than this; keyboards by more
const MIN_KEYBOARD_HEIGHT = 130;

const isTyping = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable);
};

const viewport = window.visualViewport;
const height = () => (viewport ? viewport.height * viewport.scale : window.innerHeight);

// Shared, so a component that mounts while the keyboard is up still knows the full height
let width = window.innerWidth;
let fullHeight = height();

/** True while the phone's on-screen keyboard is covering part of the screen. */
export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const update = () => {
      // Turning the phone changes the full height
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        fullHeight = height();
      }
      fullHeight = Math.max(fullHeight, height());
      const covered = fullHeight - height() > MIN_KEYBOARD_HEIGHT;
      // Only typing opens a keyboard, but it stays "open" until the space is back
      setOpen((wasOpen) => covered && (wasOpen || isTyping()));
    };

    update();
    viewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    return () => {
      viewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
    };
  }, []);

  return open;
}
