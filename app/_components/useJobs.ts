"use client";

import { useCallback, useEffect, useState } from "react";
import type { JobKind, JobSnapshot } from "@/lib/jobs";

type Data = { jobs: Record<JobKind, JobSnapshot | null>; port: number };

/** Live state of the setup commands. Polls while one is running. */
export function useJobs() {
  const [data, setData] = useState<Data | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/jobs", { cache: "no-store" });
      if (response.ok) setData((await response.json()) as Data);
    } catch {
      // the next poll will try again
    }
  }, []);

  // First load. setState happens in the promise callback, not synchronously in the effect.
  useEffect(() => {
    let cancelled = false;
    fetch("/api/jobs", { cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<Data>) : null))
      .then((next) => {
        if (next && !cancelled) setData(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const anyRunning = !!data && Object.values(data.jobs).some((j) => j?.state === "running");
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => void refresh(), 1200);
    return () => clearInterval(timer);
  }, [anyRunning, refresh]);

  return { data, refresh };
}
