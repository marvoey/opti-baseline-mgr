"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { freeDemoSpaceAction } from "../actions";
import type { FreeSpaceProgress } from "@/lib/free-space-state";
import { PackageMinusIcon } from "./ActionIcons";
import { formatBytes, reloadDiskUsage, useDiskUsage } from "./DiskUsage";
import s from "../home.module.css";

const describe = (p: FreeSpaceProgress): string => {
  if (p.phase === "counting") return "Counting the files…";
  const percent = p.filesTotal > 0 ? Math.min(100, Math.floor((p.filesDone / p.filesTotal) * 100)) : 0;
  return `Deleting… ${percent}% (${p.filesDone.toLocaleString()} of ${p.filesTotal.toLocaleString()} files, ${formatBytes(p.bytesFreed)} freed)`;
};

/**
 * "Free disk space": deletes the packages `yarn install` put in this demo's folder. Asks first. The deleting runs on the
 * server; this page asks how far it got twice a second and shows it. Nothing else is touched, and Start installs the
 * packages again. Shown as a small round icon with a hover label. Hidden when there is nothing to remove; disabled while the website is running or installing.
 */
export default function FreeSpaceButton({ branch, path, busy, onMessage }: { branch: string; path: string; busy: boolean; onMessage: (message: string | null) => void }) {
  const disk = useDiskUsage();
  const [working, setWorking] = useState(false);
  const [percent, setPercent] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const installed = disk.status === "ok" ? disk.usage.packages[path] : undefined;

  const stop = useCallback(() => {
    clearInterval(timer.current);
    timer.current = undefined;
  }, []);

  const follow = useCallback(() => {
    stop();
    setWorking(true);
    const check = async () => {
      try {
        const response = await fetch(`/api/free-space?branch=${encodeURIComponent(branch)}`, { cache: "no-store" });
        if (!response.ok) return;
        const { progress } = (await response.json()) as { progress: FreeSpaceProgress | null };
        if (progress?.state === "running") {
          onMessage(describe(progress));
          setPercent(progress.phase === "deleting" && progress.filesTotal > 0 ? Math.floor((progress.filesDone / progress.filesTotal) * 100) : null);
          return;
        }
        stop();
        setWorking(false);
        setPercent(null);
        if (!progress) {
          reloadDiskUsage(); // the server forgot it (restarted): just show the current sizes
          return;
        }
        onMessage(progress.state === "done" && progress.bytesFreed > 0 ? `Freed ${formatBytes(progress.bytesFreed)}. ${progress.message}` : progress.message);
        reloadDiskUsage();
      } catch {
        // the next check will try again
      }
    };
    void check();
    timer.current = setInterval(() => void check(), 500);
  }, [branch, onMessage, stop]);

  // Page reloaded while it was deleting: pick the progress up again. A finished one is not announced again.
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/free-space?branch=${encodeURIComponent(branch)}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ progress: FreeSpaceProgress | null }>) : null))
      .then((data) => {
        if (!cancelled && data?.progress?.state === "running") follow();
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop();
    };
  }, [branch, follow, stop]);

  const click = async () => {
    const ok = window.confirm(
      "Free disk space?\n\nThis deletes the installed packages (node_modules and other files yarn install created) in this demo's folder.\n\nYour code, settings (.env) and CMS content are not touched. Start installs the packages again, which takes a few minutes.",
    );
    if (!ok) return;
    setWorking(true);
    onMessage("Starting…");
    const result = await freeDemoSpaceAction(branch);
    if (!result.ok) {
      setWorking(false);
      onMessage(result.message);
      return;
    }
    follow();
  };

  // Nothing to remove (or not known yet): no button. It stays while a delete is running, so its progress shows.
  if (installed !== true && !working) return null;
  const label = working ? (percent !== null ? `Freeing disk space… ${percent}%` : "Freeing disk space…") : "Free disk space";
  const explain = "Deletes the installed packages (node_modules and the other files yarn install created) in this demo's folder. Your code, settings and CMS content are not touched. Start installs the packages again.";
  const tooltip = working ? label : busy ? `${label}: stop the website first. ${explain}` : `${label}: ${explain}`;
  return (
    <button type="button" className={`${s.button} ${s.iconButton}`} disabled={working || busy} title={tooltip} aria-label={label} onClick={() => void click()}>
      {working && percent !== null ? <span className={s.iconPercent}>{percent}%</span> : <PackageMinusIcon />}
    </button>
  );
}
