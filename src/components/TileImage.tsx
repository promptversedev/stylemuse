"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A catalogue picture that downloads when the person stops to look at it, and quietly fetches what is next.
 *
 * With plain `loading="lazy"`, a fast scroll through a long grid starts a download for every tile it passes, and the
 * pictures where the person stops wait at the back of that queue: the page looks slow and half empty. Here:
 *
 *   - near the screen (NEAR): a tile has to stay there for DWELL_MS while the page is scrolling before it starts, so
 *     tiles that fly past never download; when the page is still (first paint, a filter or search change) it starts
 *     at once, at high priority;
 *   - a little further (FAR, about a screen and a half each way): once scrolling has stopped, these load at low
 *     priority, so the next screen is usually there before the person scrolls to it;
 *   - a download that has not finished stops when its tile leaves the far band, so the network goes to what is in
 *     view.
 *
 * Until its picture arrives the tile shows a soft shimmer, then the picture fades in. A picture that has loaded once
 * is shown straight away the next time it is drawn (the browser keeps it for a year).
 */

const DWELL_MS = 140;
/** Counts as "scrolling" for this long after the last scroll event. */
const SCROLL_QUIET_MS = 150;
/** Pictures ahead start this long after scrolling stops, so the ones in view are asked for first. */
const AHEAD_DELAY_MS = 250;
const NEAR = "300px 0px";
const FAR = "1200px 0px";

type Zone = "near" | "far" | "away";

const loaded = new Set<string>();
let lastScroll = 0;
let idleTimer = 0;
const idleWaiters = new Set<() => void>();
const zones = new Map<Element, { near: boolean; far: boolean; onChange: (zone: Zone) => void }>();
let observers: IntersectionObserver[] | null = null;

const scrolling = () => performance.now() - lastScroll < SCROLL_QUIET_MS;
const zoneOf = (z: { near: boolean; far: boolean }): Zone => (z.near ? "near" : z.far ? "far" : "away");

function setup() {
  // Capture: the pickers scroll inside their own panels, and a scroll there does not bubble to the window.
  window.addEventListener(
    "scroll",
    () => {
      lastScroll = performance.now();
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        const waiting = [...idleWaiters];
        idleWaiters.clear();
        for (const run of waiting) run();
      }, SCROLL_QUIET_MS);
    },
    { capture: true, passive: true },
  );
  // rootMargin reaches ahead in the page; scrollMargin does the same inside a scrolling panel (ignored by browsers
  // that do not know it, where a tile then counts once it is really visible).
  const make = (margin: string, band: "near" | "far") =>
    new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const z = zones.get(e.target);
          if (!z) continue;
          z[band] = e.isIntersecting;
          z.onChange(zoneOf(z));
        }
      },
      { rootMargin: margin, scrollMargin: margin } as IntersectionObserverInit,
    );
  observers = [make(NEAR, "near"), make(FAR, "far")];
}

function watch(el: Element, onChange: (zone: Zone) => void): () => void {
  if (!observers) setup();
  zones.set(el, { near: false, far: false, onChange });
  for (const o of observers!) o.observe(el);
  return () => {
    zones.delete(el);
    for (const o of observers!) o.unobserve(el);
  };
}

/** cached = it had loaded before this tile was drawn, so it shows at once without the fade. */
type State = "waiting" | "loading" | "done" | "cached" | "failed";

export function TileImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<State>(() => (loaded.has(src) ? "cached" : "waiting"));
  const [urgent, setUrgent] = useState(true);
  const [shown, setShown] = useState(src);

  // A new picture for this tile (the list was re-sorted or filtered and React reused it): start over.
  if (shown !== src) {
    setShown(src);
    setState(loaded.has(src) ? "cached" : "waiting");
  }

  const finished = state === "done" || state === "cached" || state === "failed";
  // Watched until the picture is in; watching again after a change of picture delivers a fresh answer.
  useEffect(() => {
    const el = ref.current;
    if (!el || finished) return;
    let timer = 0;
    let zone: Zone = "away";
    const start = (high: boolean) => {
      setUrgent(high);
      setState((s) => (s === "waiting" ? "loading" : s));
    };
    const decide = () => {
      window.clearTimeout(timer);
      idleWaiters.delete(decide);
      if (zone === "near") {
        setUrgent(true); // already loading as a picture ahead: it is now one in view
        timer = window.setTimeout(() => start(true), scrolling() ? DWELL_MS : 0);
      } else if (zone === "far") {
        if (scrolling()) idleWaiters.add(decide);
        else timer = window.setTimeout(() => (scrolling() ? idleWaiters.add(decide) : start(false)), AHEAD_DELAY_MS);
      } else {
        // Out of reach before it arrived: let the download go, so the ones in view get the network.
        setState((s) => (s === "loading" ? "waiting" : s));
      }
    };
    const stop = watch(el, (z) => {
      zone = z;
      decide();
    });
    return () => {
      window.clearTimeout(timer);
      idleWaiters.delete(decide);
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
      fetchPriority={urgent ? "high" : "low"}
      onLoad={() => {
        loaded.add(src);
        setState("done");
      }}
      onError={() => setState((s) => (s === "loading" ? "failed" : s))}
    />
  );
}
