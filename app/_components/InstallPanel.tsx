"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startJobAction } from "../actions";
import { Log, isRunning } from "./JobParts";
import { useJobs } from "./useJobs";
import s from "../home.module.css";

/** Step 3: download the packages the website needs (`yarn install`). */
export default function InstallPanel({ installed }: { installed: boolean }) {
  const router = useRouter();
  const { data, refresh } = useJobs();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const job = data?.jobs.install;
  const running = isRunning(job);

  // When the install finishes, ask the page to re-check so the next step appears.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && job?.state === "passed") router.refresh();
    wasRunning.current = running;
  }, [running, job?.state, router]);

  if (installed && !running) {
    return (
      <div className={`${s.status} ${s.statusOk}`}>
        <div className={s.statusSummary}>
          <span className={`${s.mark} ${s.mark_pass}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 12.5 4 4 8-9" />
            </svg>
          </span>
          <span>
            <b>The project&apos;s packages are installed</b>
          </span>
        </div>
      </div>
    );
  }

  const start = () =>
    startTransition(async () => {
      const result = await startJobAction("install");
      setMessage(result.ok ? null : result.message);
      await refresh();
    });

  return (
    <section className={s.status} aria-labelledby="install-status">
      <div className={s.statusHead}>
        <div>
          <div className={s.eyebrow}>Step 3 · Packages</div>
          <h2 id="install-status" className={s.statusTitle}>
            {running ? "Installing packages…" : "The project's packages aren't installed yet"}
          </h2>
          <p className={s.statusPath}>
            The website is built from many small packages. This downloads them. It takes 2 to 5 minutes and prints a lot of text. Yellow
            warnings are normal, and it&apos;s done when the output ends with &ldquo;Done&rdquo;.
          </p>
        </div>
        <div className={s.statusAction}>
          <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={running || pending} onClick={start}>
            {running ? "Installing…" : job?.state === "failed" ? "Try again" : "Install packages"}
          </button>
        </div>
      </div>
      {message && (
        <p className={s.cloneNote} role="alert">
          {message}
        </p>
      )}
      {job && !running && job.state !== "passed" && (
        <p className={s.cloneNote} role="alert">
          The install didn&apos;t finish. Open the output to see why, then try again. Some VPNs block downloads.
        </p>
      )}
      <Log job={job} />
      <p className={s.statusFoot}>
        This replaces running <code>yarn install</code> in the terminal.
      </p>
    </section>
  );
}
