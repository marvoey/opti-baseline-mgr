"use client";

import { useEffect, useState } from "react";
import type { JobSnapshot } from "@/lib/jobs";
import s from "../home.module.css";

/** The command's output, tucked away until asked for. Text only, so nothing in it can run. */
export function Log({ job }: { job: Pick<JobSnapshot, "output" | "state"> | null | undefined }) {
  if (!job || !job.output.trim()) return null;
  return (
    <details className={s.logBox} open={job.state === "running" ? true : undefined}>
      <summary>{job.state === "running" ? "Live output" : "Show the output"}</summary>
      <pre className={s.log} tabIndex={0}>
        {job.output}
      </pre>
    </details>
  );
}

export const isRunning = (job: JobSnapshot | null | undefined) => job?.state === "running";

/** The step the create script is on, from its "3/7 CMS application + hostname" headings. */
function readStep(output: string): { n: number; total: number; label: string } | null {
  const all = [...output.matchAll(/^\s*(\d)\/(\d)\s+(\S.*?)\s*$/gm)];
  const last = all[all.length - 1];
  return last ? { n: Number(last[1]), total: Number(last[2]), label: last[3] } : null;
}

const formatElapsed = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** Shows that a running job is still alive: the current step, a bar, and a clock that keeps ticking. */
export function JobProgress({ job }: { job: Pick<JobSnapshot, "output" | "startedAt"> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const step = readStep(job.output);
  return (
    <div className={s.progress} role="status" aria-live="polite">
      <div className={s.progressText}>
        <span>{step ? `Step ${step.n} of ${step.total}: ${step.label}` : "Starting…"}</span>
        <span>{formatElapsed(Math.max(0, now - job.startedAt))} elapsed</span>
      </div>
      <div
        className={`${s.progressTrack} ${step ? "" : s.progressIndeterminate}`}
        role="progressbar"
        aria-label="Creating the demo"
        aria-valuemin={0}
        aria-valuemax={step?.total}
        aria-valuenow={step ? step.n - 1 : undefined}
      >
        <div className={s.progressBar} style={step ? { width: `${((step.n - 1) / step.total) * 100}%` } : undefined} />
      </div>
    </div>
  );
}
