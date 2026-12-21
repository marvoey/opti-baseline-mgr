"use client";

import { useSyncExternalStore } from "react";
import type { DiskUsage } from "@/lib/disk-usage";
import s from "../home.module.css";

type State = { status: "loading" } | { status: "error" } | { status: "ok"; usage: DiskUsage };

// One shared fetch for the whole dashboard. Counting files can take a few seconds, so it never blocks the page.
const LOADING: State = { status: "loading" };
let state: State = LOADING;
let started = false;
const listeners = new Set<() => void>();

function load(refresh = false) {
  fetch(refresh ? "/api/disk-usage?refresh=1" : "/api/disk-usage", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<DiskUsage>) : Promise.reject(new Error("bad response"))))
    .then((usage) => (state = { status: "ok", usage }))
    .catch(() => (state = { status: "error" }))
    .finally(() => listeners.forEach((l) => l()));
}

/** Measure again (the Refresh button). The old figures stay on screen until the new ones arrive. */
export function refreshDiskUsage() {
  started = true;
  load(true);
}

/** Re-read the sizes using what the server kept, after one folder changed. */
export function reloadDiskUsage() {
  started = true;
  load();
}

export function useDiskUsage(): State {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      if (!started) {
        started = true;
        load();
      }
      return () => void listeners.delete(listener);
    },
    () => state,
    () => LOADING,
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const units = ["MB", "GB", "TB"];
  let value = bytes / 1024 / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

/** The size of one demo's folder, for a table cell or card. */
export function DemoSize({ path }: { path: string }) {
  const disk = useDiskUsage();
  if (disk.status === "loading") return <span className={s.muted}>Counting…</span>;
  const bytes = disk.status === "ok" ? disk.usage.demos[path] : undefined;
  return bytes === undefined ? <span className={s.muted}>Not available</span> : <>{formatBytes(bytes)}</>;
}

/** Base code, manager, all demos and the total, above the list. */
export default function DiskSummary() {
  const disk = useDiskUsage();
  if (disk.status === "error") return null;
  const usage = disk.status === "ok" ? disk.usage : null;
  const demos = usage ? Object.values(usage.demos).reduce((a, b) => a + b, 0) : null;
  const show = (bytes: number | null | undefined) => (bytes == null ? "Counting…" : formatBytes(bytes));
  const items: [string, number | null | undefined][] = [
    ["Base code", usage?.base],
    ["Manager", usage?.manager],
    ["All demos", demos],
    ["Total on disk", usage?.total],
  ];
  return (
    <dl className={s.diskSummary} aria-label="Disk space used" aria-busy={!usage}>
      {items.map(([label, bytes]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{show(bytes)}</dd>
        </div>
      ))}
    </dl>
  );
}
