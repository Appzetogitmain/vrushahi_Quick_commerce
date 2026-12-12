import { useCallback, useEffect, useRef, useState } from "react";

interface ScrollHintBarProps {
  /** The horizontally scrolling element this bar reflects. */
  targetRef: React.RefObject<HTMLElement | null>;
  /** Re-measure when the content changes (e.g. item count). */
  deps?: unknown[];
  className?: string;
}

/**
 * A slim progress bar that sits under a horizontal scroller so people can see
 * at a glance that there is more to the right. It hides itself when the
 * content fits, and the thumb can be dragged to scroll.
 */
export default function ScrollHintBar({
  targetRef,
  deps = [],
  className = "",
}: ScrollHintBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = useState(false);
  // Thumb size and position as fractions of the track, 0..1.
  const [thumb, setThumb] = useState({ size: 0, offset: 0 });

  const measure = useCallback(() => {
    const el = targetRef.current;
    if (!el) return;

    const scrollable = el.scrollWidth - el.clientWidth;
    if (scrollable <= 4) {
      setOverflows(false);
      return;
    }

    setOverflows(true);
    // Never let the thumb shrink to a sliver on very long lists.
    const size = Math.max(el.clientWidth / el.scrollWidth, 0.15);
    const progress = el.scrollLeft / scrollable;
    setThumb({ size, offset: Math.min(Math.max(progress, 0), 1) * (1 - size) });
  }, [targetRef]);

  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;

    measure();
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);

    // Images loading in can change scrollWidth after the first measure.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const timer = setTimeout(measure, 400);

    return () => {
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer.disconnect();
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [measure, ...deps]);

  // Drag the thumb (or tap the track) to scroll the row.
  const scrollToPointer = useCallback(
    (clientX: number) => {
      const el = targetRef.current;
      const track = trackRef.current;
      if (!el || !track) return;

      const rect = track.getBoundingClientRect();
      const usable = rect.width * (1 - thumb.size);
      if (usable <= 0) return;

      const raw = clientX - rect.left - (rect.width * thumb.size) / 2;
      const progress = Math.min(Math.max(raw / usable, 0), 1);

      const previous = el.style.scrollBehavior;
      el.style.scrollBehavior = "auto";
      el.scrollLeft = progress * (el.scrollWidth - el.clientWidth);
      el.style.scrollBehavior = previous;
    },
    [targetRef, thumb.size]
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    scrollToPointer(event.clientX);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.buttons !== 1) return;
    scrollToPointer(event.clientX);
  };

  if (!overflows) return null;

  return (
    <div
      ref={trackRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      role="presentation"
      className={`relative h-1.5 w-28 md:w-40 mx-auto rounded-full bg-neutral-200/80 cursor-pointer touch-none ${className}`}
    >
      <div
        className="absolute inset-y-0 rounded-full bg-neutral-400"
        style={{
          width: `${thumb.size * 100}%`,
          left: `${thumb.offset * 100}%`,
        }}
      />
    </div>
  );
}
