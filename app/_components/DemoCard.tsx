"use client";

import Link from "next/link";
import { demoHref } from "@/lib/demo-href";
import type { Demo } from "@/lib/demos";
import { shortUrl, useDemoControls } from "./DemoLive";
import { Log } from "./JobParts";
import s from "../home.module.css";

export default function DemoCard({ demo, cmsUrl, vscodeHref }: { demo: Demo; cmsUrl: string | null; vscodeHref: string }) {
  const { live, pending, message, running, managed, starting, stopping, crashed, canStart, status, localUrl, tone, start, stop } = useDemoControls(demo);
  const statusClass = tone === "broken" ? s.stateBroken : tone === "running" ? s.stateRunning : s.stateStopped;

  return (
    <li className={s.demoCard}>
      <div className={s.demoTop}>
        <h3>{demo.branch === "(no branch)" ? demo.name : <Link href={demoHref(demo.branch)}>{demo.name}</Link>}</h3>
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
        {localUrl && (
          <div>
            <dt>Local</dt>
            <dd>
              <a href={localUrl} target="_blank" rel="noopener noreferrer">
                {shortUrl(localUrl)}
              </a>
            </dd>
          </div>
        )}
        {demo.deployedUrl && (
          <div>
            <dt>Deployed</dt>
            <dd>
              <a href={demo.deployedUrl} target="_blank" rel="noopener noreferrer">
                {shortUrl(demo.deployedUrl)}
              </a>
            </dd>
          </div>
        )}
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
          <button type="button" className={`${s.button} ${s.linkButton}`} disabled={pending || stopping} onClick={() => stop()}>
            {stopping ? "Stopping…" : starting ? "Cancel" : "Stop"}
          </button>
        )}
        {canStart && !managed && !running && (
          <button type="button" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`} disabled={pending} onClick={() => start()}>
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
