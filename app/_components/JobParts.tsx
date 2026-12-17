"use client";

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
