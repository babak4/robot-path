import { useLayoutEffect, useRef } from "preact/hooks";

// Closes a panel when the player goes on to something outside it, so that two never lie over
// each other, and none is left open over a program that has changed. Put the ref on what
// holds both the panel and its button. A layout effect, here and where a panel takes the focus,
// so that nothing the player does can come between the panel and its listeners.
export function useDismiss<T extends HTMLElement>(open: boolean, close: () => void) {
  const holder = useRef<T>(null);
  const latest = useRef(close);
  latest.current = close;
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const inside = event.target instanceof Node && holder.current?.contains(event.target);
      if (!inside) latest.current();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  return holder;
}
