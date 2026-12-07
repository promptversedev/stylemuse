"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A catalogue picture that downloads only when the person actually stops to look at it.
 *
 * With plain `loading="lazy"`, a fast scroll through a long grid starts a download for every tile it passes, and the
 * pictures where the person stops wait at the back of that queue: the page looks slow and half empty. Here a tile has
 * to stay on (or just below) the screen for DWELL_MS while the page is scrolling before it starts, and a download that
 * has not finished stops again when its tile leaves the screen, so the network goes to the pictures in view. When the
 * page is not being scrolled (first paint, a filter or search change), pictures in view start at once.
 *
 * Until its picture arrives the tile shows a soft shimmer, then the picture fades in. A picture that has loaded once
 * is shown straight away the next time it is drawn (the browser has it cached for a year).
 */

const DWELL_MS = 140;
/** Counts as "scrolling" for this long after the last scroll event. */
const SCROLL_QUIET_MS = 150;
/** How far ahead (and behind) of the visible area a tile starts to count as on screen. */
const AHEAD = "300px 0px";

const loaded = new Set<string>();
let lastScroll = 0;
let observer: IntersectionObserver | null = null;
const listeners = new Map<Element, (onScreen: boolean) => void>();

function watch(el: Element, onChange: (onScreen: boolean) => void): () => void {
  if (!observer) {
    // Capture: the pickers scroll inside their own panels, and a scroll there does not bubble to the window.
    window.addEventListener("scroll", () => (lastScroll = performance.now()), { capture: true, passive: true });
    observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) listeners.get(e.target)?.(e.isIntersecting);
      },
      // rootMargin reaches ahead in the page; scrollMargin does the same inside a scrolling panel (ignored by
      // browsers that do not know it, where a tile then counts once it is really visible).
      { rootMargin: AHEAD, scrollMargin: AHEAD } as IntersectionObserverInit,
    );
  }
  listeners.set(el, onChange);
  observer.observe(el);
  return () => {
    listeners.delete(el);
    observer?.unobserve(el);
  };
}

/** cached = it had loaded before this tile was drawn, so it shows at once without the fade. */
type State = "waiting" | "loading" | "done" | "cached" | "failed";

export function TileImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<State>(() => (loaded.has(src) ? "cached" : "waiting"));
  const [shown, setShown] = useState(src);

  // A new picture for this tile (the list was re-sorted or filtered and React reused it): start over.
  if (shown !== src) {
    setShown(src);
    setState(loaded.has(src) ? "cached" : "waiting");
  }

  const finished = state === "done" || state === "cached" || state === "failed";
  // Watched until the picture is in; watching again after a change of picture delivers a fresh "on screen?" answer.
  useEffect(() => {
    const el = ref.current;
    if (!el || finished) return;
    let timer = 0;
    const stop = watch(el, (onScreen) => {
      window.clearTimeout(timer);
      if (!onScreen) {
        // Off screen before it arrived: let the download go, so the ones in view get the network.
        setState((s) => (s === "loading" ? "waiting" : s));
        return;
      }
      const scrolling = performance.now() - lastScroll < SCROLL_QUIET_MS;
      timer = window.setTimeout(() => setState((s) => (s === "waiting" ? "loading" : s)), scrolling ? DWELL_MS : 0);
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [src, finished]);

  const pending = state === "waiting" || state === "loading";
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      className={`${className ?? ""} lazyimg${pending ? " is-pending" : ""}${state === "done" ? " is-loaded is-fresh" : state === "cached" ? " is-loaded" : ""}`}
      // No src while waiting: the browser fetches nothing. Removing it again stops a download in progress.
      src={state === "waiting" ? undefined : src}
      alt={alt}
      decoding="async"
      onLoad={() => {
        loaded.add(src);
        setState("done");
      }}
      onError={() => setState((s) => (s === "loading" ? "failed" : s))}
    />
  );
}
