"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { startDemoSiteAction, stopDemoSiteAction } from "../actions";
import type { Demo } from "@/lib/demos";
import type { DemoLiveState } from "@/lib/demo-sites";

type Live = Record<string, DemoLiveState>;

/** Live state of every demo's website. One shared poll for the whole dashboard, every few seconds while the tab is visible. */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let latest: Live | null = null;

let paused = false;
const pauseListeners = new Set<() => void>();

/** Pause or resume the automatic poll. Resuming checks straight away. */
export function setPolling(on: boolean) {
  paused = !on;
  for (const listener of pauseListeners) listener();
  if (on) void poll();
}

/** True while the automatic poll is paused. */
export function usePollingPaused() {
  return useSyncExternalStore(
    (listener) => {
      pauseListeners.add(listener);
      return () => void pauseListeners.delete(listener);
    },
    () => paused,
    () => false,
  );
}

/** One check now, even while paused. */
export const pollNow = () => poll(true);

async function poll(force = false) {
  if (paused && !force) return;
  if (document.visibilityState !== "visible") return;
  try {
    const response = await fetch("/api/demos", { cache: "no-store" });
    if (!response.ok) return;
    latest = ((await response.json()) as { demos: Live }).demos;
    for (const listener of listeners) listener();
  } catch {
    // the next poll will try again
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    void poll();
    timer = setInterval(() => void poll(), 3000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

const useLive = () =>
  useSyncExternalStore(
    subscribe,
    () => latest,
    () => null,
  );

/** Live state for every demo, or null until the first poll has answered. */
export const useLiveStates = useLive;

/** What the page shows for one demo, worked out from git's view of it and the live state. Pure, so lists can filter and sort on it. */
export function deriveDemoStatus(demo: Demo, live: DemoLiveState | undefined) {
  const running = live ? live.running : demo.running;
  const managed = !!live?.managed;
  const starting = !!live?.starting;
  const installing = !!live?.installing;
  const stopping = !!live?.stopping;
  const crashed = !!live?.crashed && !running;
  const canStart = !demo.broken && !!demo.port && demo.branch !== "(no branch)";

  const status = demo.broken ? "Folder missing" : stopping ? "Stopping…" : installing ? "Installing packages…" : starting ? "Starting…" : running ? "Running" : "Stopped";
  // Where the started website answers. Only shown while it is up.
  const localUrl = running && !stopping && demo.port ? `http://localhost:${demo.port}` : null;
  const tone: "broken" | "running" | "stopped" = demo.broken ? "broken" : running && !stopping ? "running" : "stopped";
  /** The local server is on, or on its way up or down. What the "Running" filter means. */
  const up = !demo.broken && (running || managed);
  /** For sorting: running first, then starting, then stopping, then stopped, then broken. */
  const rank = demo.broken ? 4 : stopping ? 2 : installing || starting ? 1 : running ? 0 : 3;
  return { running, managed, starting, installing, stopping, crashed, canStart, status, localUrl, tone, up, rank };
}

/** Everything a card or a list row needs to show one demo's state and to start or stop it. Shared so both views always agree. */
export function useDemoControls(demo: Demo) {
  const live = useLive()?.[demo.branch];
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const derived = deriveDemoStatus(demo, live);

  const act = (action: typeof startDemoSiteAction) =>
    startTransition(async () => {
      const result = await action(demo.branch);
      setMessage(result.ok ? null : result.message);
      await poll(true); // show the new state now rather than at the next poll
    });

  return {
    live,
    pending,
    message,
    ...derived,
    start: () => act(startDemoSiteAction),
    stop: () => act(stopDemoSiteAction),
  };
}

/** A deployed address as short text for a link: no protocol, no trailing slash. */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}
