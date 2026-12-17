"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { startJobAction, stopJobAction } from "../actions";
import type { JobKind, JobSnapshot } from "@/lib/jobs";
import { Log, isRunning } from "./JobParts";
import { useJobs } from "./useJobs";
import s from "../home.module.css";

const ALIGN_TEXT: Record<string, string> = {
  passed: "Connected, and your CMS already has Page and RichTextBlock. You can skip adding them and go straight to starting the website.",
  "expected-missing": "Connected. Your CMS is just missing Page and RichTextBlock, which is expected on a new CMS. Go on to the next part.",
  auth: "The CMS didn't accept your keys (or a value is missing). Check the four values in your settings file above, then run the check again.",
  other: "Something unexpected came up. Don't add anything to the CMS. Open the output and ask your facilitator.",
};
const DRY_TEXT: Record<string, string> = {
  "preview-ok": "The preview lists exactly Page and RichTextBlock. It's safe to add them.",
  "preview-unexpected": "The preview lists something other than Page and RichTextBlock. Stop here and ask your facilitator.",
  "nothing-to-push": "Nothing to add. Your CMS already has them.",
};

/** Step 4 (Step 11 of the setup guide): check the CMS connection, add the two content types, start the website. */
export default function ConnectPanel() {
  const router = useRouter();
  const { data, refresh } = useJobs();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const jobs = data?.jobs;
  const anyCommandRunning = !!jobs && (["install", "align", "push-dry", "push"] as JobKind[]).some((k) => isRunning(jobs[k]));

  const run = (kind: JobKind) =>
    startTransition(async () => {
      const result = await startJobAction(kind);
      setMessage(result.ok ? null : result.message);
      await refresh();
    });
  const stop = (kind: JobKind) =>
    startTransition(async () => {
      await stopJobAction(kind);
      await refresh();
    });

  const align = jobs?.align;
  const dry = jobs?.["push-dry"];
  const push = jobs?.push;
  const site = jobs?.site;
  const busy = pending || anyCommandRunning;

  const verdict = (job: JobSnapshot | null | undefined, table: Record<string, string>, okText?: string) => {
    if (!job || isRunning(job)) return null;
    if (job.state === "passed" && !job.summary && okText) return okText;
    if (job.summary && table[job.summary]) return table[job.summary];
    if (job.state === "timeout") return "That took too long and was stopped. Check your internet connection and try again.";
    if (job.state === "failed") return "That didn't work. Open the output to see why.";
    return null;
  };
  const alignText = verdict(align, ALIGN_TEXT);
  const dryText = verdict(dry, DRY_TEXT);
  const pushText = verdict(push, {}, "Added. Run the check again to confirm.");
  const previewOk = dry?.state === "passed" && dry.summary === "preview-ok";
  const siteRunning = isRunning(site);

  // Run the read-only connection check once when this panel first loads (if it hasn't run yet this session),
  // so the panel can tell whether it needs to show anything beyond a one-line "connected".
  const [auto, setAuto] = useState<"pending" | "started" | "failed" | "done">("pending");
  const didAuto = useRef(false);
  useEffect(() => {
    if (!data || data.jobs.align || didAuto.current) return;
    didAuto.current = true;
    void startJobAction("align").then(async (result) => {
      if (!result.ok) setMessage(result.message);
      setAuto(result.ok ? "started" : "failed");
      await refresh();
    });
  }, [data, refresh]);
  if (auto === "started" && align && align.state !== "running") setAuto("done");

  const checking = !data || (!align && auto === "pending") || (auto === "started" && isRunning(align));
  const connected = align?.state === "passed" && align.summary === "passed";

  // The moment the connection is confirmed, re-render the page: on the home page that turns into the dashboard.
  const wasConnected = useRef(false);
  useEffect(() => {
    if (connected && !wasConnected.current) router.refresh();
    wasConnected.current = connected;
  }, [connected, router]);

  const content = (
    <>
      <div className={s.eyebrow}>Step 4 · Connect to your CMS</div>
      <h2 id="connect-status" className={s.statusTitle}>
        Check it works
      </h2>
      <p className={s.statusPath}>Four parts. Start with the first.</p>
      {message && (
        <p className={s.cloneNote} role="alert">
          {message}
        </p>
      )}

      <ol className={s.runSteps}>
        <li className={s.runStep}>
          <h3>a. Check the connection</h3>
          <p>Compares the project with your CMS. It only reads, and changes nothing. On a new CMS it reports two missing items, and that&apos;s expected.</p>
          <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={busy} onClick={() => run("align")}>
            {isRunning(align) ? "Checking…" : "Check the connection"}
          </button>
          {alignText && <p className={s.runResult}>{alignText}</p>}
          <Log job={align} />
        </li>

        <li className={s.runStep}>
          <h3>b. Add Page and RichTextBlock to your CMS</h3>
          <p>
            Preview first. It lists what would be added and sends nothing. Then add them. This writes to your CMS, but it only adds missing
            content types and never changes or deletes anything that&apos;s there.
          </p>
          <div className={s.formActions}>
            <button type="button" className={s.button} disabled={busy} onClick={() => run("push-dry")}>
              {isRunning(dry) ? "Previewing…" : "Preview"}
            </button>
            <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={busy || !previewOk} onClick={() => run("push")}>
              {isRunning(push) ? "Adding…" : "Add them to the CMS"}
            </button>
          </div>
          {dryText && <p className={s.runResult}>{dryText}</p>}
          <Log job={dry} />
          {pushText && <p className={s.runResult}>{pushText}</p>}
          <Log job={push} />
        </li>

        <li className={s.runStep}>
          <h3>c. Check again</h3>
          <p>The same check as in part a. This time it should pass.</p>
          <button type="button" className={s.button} disabled={busy} onClick={() => run("align")}>
            {isRunning(align) ? "Checking…" : "Check again"}
          </button>
        </li>

        <li className={s.runStep}>
          <h3>d. Start the website</h3>
          <p>
            Starts the base code&apos;s website on your computer. The first page can take up to a minute to appear. A plain page means it
            works. Stop it when you&apos;re done.
          </p>
          <div className={s.formActions}>
            {siteRunning ? (
              <button type="button" className={s.button} disabled={pending} onClick={() => stop("site")}>
                Stop the website
              </button>
            ) : (
              <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled={pending || anyCommandRunning} onClick={() => run("site")}>
                Start the website
              </button>
            )}
            {siteRunning && data && (
              <a href={`http://localhost:${data.port}`} target="_blank" rel="noopener noreferrer">
                Open http://localhost:{data.port}
              </a>
            )}
          </div>
          {site && !siteRunning && site.state !== "passed" && <p className={s.runResult}>The website isn&apos;t running. Open the output to see why, or start it again.</p>}
          <Log job={site} />
        </li>
      </ol>
    </>
  );

  if (checking) {
    return (
      <section className={`${s.status} ${s.statusOk}`} aria-busy="true">
        <div className={s.statusSummary}>
          <span className={`${s.mark} ${s.mark_warn}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 7v6M12 17h.01" />
            </svg>
          </span>
          <b>Checking your CMS connection…</b>
        </div>
      </section>
    );
  }

  // Connected and in sync: nothing left to do here, so show one line. The options stay one click away.
  if (connected) {
    return (
      <details className={`${s.status} ${s.statusOk}`}>
        <summary className={s.statusSummary}>
          <span className={`${s.mark} ${s.mark_pass}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m6 12.5 4 4 8-9" />
            </svg>
          </span>
          <span>
            <b>Connected to your CMS</b>
            <span className={s.statusPathInline}>
              {siteRunning && data ? (
                <>
                  Website running at{" "}
                  <a href={`http://localhost:${data.port}`} target="_blank" rel="noopener noreferrer">
                    http://localhost:{data.port}
                  </a>
                </>
              ) : (
                "Page and RichTextBlock are in sync."
              )}
            </span>
          </span>
          <span className={s.statusToggle}>Options</span>
        </summary>
        <div className={s.editBlock}>{content}</div>
      </details>
    );
  }

  return (
    <section className={s.status} aria-labelledby="connect-status">
      {content}
    </section>
  );
}
