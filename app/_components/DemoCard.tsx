"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { startDemoSiteAction, stopDemoSiteAction } from "../actions";
import type { Demo } from "@/lib/demos";
import type { DemoLiveState } from "@/lib/demo-sites";
import { Log } from "./JobParts";
import s from "../home.module.css";

type Live = Record<string, DemoLiveState>;

/** Live state of every demo's website. One shared poll for the whole dashboard, every few seconds while the tab is visible. */
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let latest: Live | null = null;

async function poll() {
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

export default function DemoCard({ demo, cmsUrl, vscodeHref }: { demo: Demo; cmsUrl: string | null; vscodeHref: string }) {
  const live = useLive()?.[demo.branch];
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  const running = live ? live.running : demo.running;
  const managed = !!live?.managed;
  const starting = !!live?.starting;
  const stopping = !!live?.stopping;
  const crashed = !!live?.crashed && !running;
  const canStart = !demo.broken && !!demo.port && demo.branch !== "(no branch)";

  const status = demo.broken ? "Folder missing" : stopping ? "Stopping…" : starting ? "Starting…" : running ? "Running" : "Stopped";
  const statusClass = demo.broken ? s.stateBroken : running && !stopping ? s.stateRunning : s.stateStopped;

  const act = (action: typeof startDemoSiteAction) =>
    startTransition(async () => {
      const result = await action(demo.branch);
      setMessage(result.ok ? null : result.message);
      await poll(); // show the new state now rather than at the next poll
    });

  return (
    <li className={s.demoCard}>
      <div className={s.demoTop}>
        <h3>{demo.name}</h3>
        <span className={`${s.chip} ${statusClass}`} role="status">
          {status}
        </span>
      </div>

      <dl className={s.demoMeta}>
        <div>
          <dt>Branch</dt>
          <dd>
            <code>{demo.branch}</code>
          </dd>
        </div>
        <div>
          <dt>Port</dt>
          <dd>{demo.port ? <code>{demo.port}</code> : "Not set"}</dd>
        </div>
        <div>
          <dt>Folder</dt>
          <dd>
            <code>{demo.path}</code>
          </dd>
        </div>
      </dl>

      <div className={s.demoLinks}>
        {running && !stopping && demo.port && (
          <a className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`} href={`http://localhost:${demo.port}`} target="_blank" rel="noopener noreferrer">
            Open site
          </a>
        )}
        {canStart && (managed || starting) && (
          <button type="button" className={`${s.button} ${s.linkButton}`} disabled={pending || stopping} onClick={() => act(stopDemoSiteAction)}>
            {stopping ? "Stopping…" : starting ? "Cancel" : "Stop"}
          </button>
        )}
        {canStart && !managed && !running && (
          <button type="button" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`} disabled={pending} onClick={() => act(startDemoSiteAction)}>
            {pending ? "Starting…" : "Start"}
          </button>
        )}
        {!demo.broken && (
          <a className={`${s.button} ${s.linkButton}`} href={vscodeHref}>
            Open in VS Code
          </a>
        )}
        {cmsUrl && (
          <a className={`${s.button} ${s.linkButton}`} href={cmsUrl} target="_blank" rel="noopener noreferrer">
            Open the CMS
          </a>
        )}
      </div>

      {demo.broken && <p className={s.demoNote}>Git can&apos;t find this folder.</p>}
      {running && !managed && !stopping && <p className={s.demoNote}>Started outside the manager, so it can only be stopped where it was started.</p>}
      {starting && <p className={s.demoNote}>Starting. The first page can take up to a minute.</p>}
      {crashed && <p className={s.demoNote}>The website stopped on its own. Open the output to see why, then start it again.</p>}
      {message && (
        <p className={s.demoNote} role="alert">
          {message}
        </p>
      )}
      {live?.output && <Log job={{ output: live.output, state: starting || managed ? "running" : "failed" }} />}
    </li>
  );
}
