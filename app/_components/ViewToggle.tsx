"use client";

import { useSyncExternalStore } from "react";
import s from "../home.module.css";

export type View = "cards" | "list";
const KEY = "demo-manager:view";
const changed = new Set<() => void>();
let chosen: View | null = null; // the choice this visit, in case the browser won't save it

function readView(): View {
  if (chosen) return chosen;
  try {
    return window.localStorage.getItem(KEY) === "cards" ? "cards" : "list";
  } catch {
    return "list"; // storage blocked: just use the default
  }
}

function subscribe(listener: () => void) {
  changed.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    changed.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function chooseView(view: View) {
  chosen = view;
  try {
    window.localStorage.setItem(KEY, view);
  } catch {
    // not saved, but it still switches for this visit
  }
  for (const listener of changed) listener();
}

export const useView = () => useSyncExternalStore(subscribe, readView, () => "list" as View);

/** The two icon buttons that switch the demos between a list and cards. Lives in the page banner. */
export default function ViewToggle() {
  const view = useView();

  return (
  <div className={s.viewToggle} role="group" aria-label="How to show the demos">
    <button type="button" className={s.viewButton} aria-pressed={view === "cards"} aria-label="Card view" title="Card view" onClick={() => chooseView("cards")}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
        <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
        <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
      </svg>
    </button>
    <button type="button" className={s.viewButton} aria-pressed={view === "list"} aria-label="List view" title="List view" onClick={() => chooseView("list")}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M8.5 6h12M8.5 12h12M8.5 18h12" />
        <path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" />
      </svg>
    </button>
  </div>
  );
}
