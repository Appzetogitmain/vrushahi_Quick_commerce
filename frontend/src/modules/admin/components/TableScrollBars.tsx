import { useEffect, useRef, useState } from "react";

interface Bar {
  table: HTMLElement; // the element that scrolls sideways
  left: number;
  width: number;
  contentWidth: number;
}

/** Tables wider than their box whose own scrollbar is still below the screen */
const findBars = (): Bar[] =>
  Array.from(
    document.querySelectorAll<HTMLElement>(
      "main .overflow-x-auto, main .overflow-auto"
    )
  )
    .filter((el) => {
      if (!el.querySelector("table") || el.closest(".fixed")) return false;
      if (el.scrollWidth <= el.clientWidth + 1) return false;
      const { top, bottom } = el.getBoundingClientRect();
      return top < window.innerHeight - 60 && bottom > window.innerHeight;
    })
    .map((el) => ({
      table: el,
      left: el.getBoundingClientRect().left,
      width: el.clientWidth,
      contentWidth: el.scrollWidth,
    }));

const isSame = (a: Bar[], b: Bar[]) =>
  a.length === b.length &&
  a.every(
    (bar, i) =>
      bar.table === b[i].table &&
      bar.left === b[i].left &&
      bar.width === b[i].width &&
      bar.contentWidth === b[i].contentWidth
  );

function TableScrollBar({ bar }: { bar: Bar }) {
  const ref = useRef<HTMLDivElement>(null);
  const { table } = bar;

  // Keep the bar and the table at the same position, whichever one is moved
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fromTable = () => {
      if (el.scrollLeft !== table.scrollLeft) el.scrollLeft = table.scrollLeft;
    };
    const fromBar = () => {
      if (table.scrollLeft !== el.scrollLeft) table.scrollLeft = el.scrollLeft;
    };
    fromTable();
    table.addEventListener("scroll", fromTable, { passive: true });
    el.addEventListener("scroll", fromBar, { passive: true });
    return () => {
      table.removeEventListener("scroll", fromTable);
      el.removeEventListener("scroll", fromBar);
    };
  }, [table]);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="admin-table-scrollbar fixed bottom-0 z-30 overflow-x-auto overflow-y-hidden bg-white border-t border-neutral-200"
      style={{ left: bar.left, width: bar.width }}>
      <div style={{ width: bar.contentWidth, height: 1 }} />
    </div>
  );
}

/**
 * A long table's own sideways scrollbar is at its very bottom, out of sight.
 * This keeps a copy of it at the bottom of the screen until the real one shows.
 */
export default function TableScrollBars() {
  const [bars, setBars] = useState<Bar[]>([]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = findBars();
        setBars((current) => (isSame(current, next) ? current : next));
      });
    };

    const main = document.querySelector("main");
    const resize = new ResizeObserver(update);
    const mutation = new MutationObserver(update);
    if (main) {
      resize.observe(main);
      mutation.observe(main, { childList: true, subtree: true });
    }
    // Capture, because the page may scroll inside an element
    document.addEventListener("scroll", update, { capture: true, passive: true });
    window.addEventListener("resize", update);
    update();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      document.removeEventListener("scroll", update, { capture: true });
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <>
      {bars.map((bar, index) => (
        <TableScrollBar key={index} bar={bar} />
      ))}
    </>
  );
}
