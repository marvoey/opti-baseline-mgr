"use client";

import Link from "next/link";
import { demoHref } from "@/lib/demo-href";
import type { Demo } from "@/lib/demos";
import { shortUrl, useDemoControls } from "./DemoLive";
import s from "../home.module.css";

/** One demo as a table row: name, status, port, branch, deployed address, and the start/stop button. */
export default function DemoRow({ demo }: { demo: Demo }) {
  const { pending, message, running, managed, starting, stopping, crashed, canStart, status, localUrl, tone, start, stop } = useDemoControls(demo);
  const statusClass = tone === "broken" ? s.stateBroken : tone === "running" ? s.stateRunning : s.stateStopped;
  const note = demo.broken
    ? "Git can't find this folder."
    : crashed
      ? "The website stopped on its own. Switch to the card view to see the output."
      : running && !managed && !stopping
        ? "Started outside the manager, so it can only be stopped where it was started."
        : null;

  return (
    <tr>
      <th scope="row">{demo.branch === "(no branch)" ? demo.name : <Link href={demoHref(demo.branch)}>{demo.name}</Link>}</th>
      <td>
        {localUrl ? (
          // Up and answering: the address says it all, so no badge.
          <a className={s.cellUrl} href={localUrl} target="_blank" rel="noopener noreferrer" title={localUrl}>
            {shortUrl(localUrl)}
          </a>
        ) : (
          <span className={`${s.chip} ${statusClass}`} role="status">
            {status}
          </span>
        )}
      </td>
      <td>{demo.port ? <code>{demo.port}</code> : "Not set"}</td>
      <td>
        <code>{demo.branch}</code>
      </td>
      <td>
        {demo.deployedUrl ? (
          <a className={s.cellUrl} href={demo.deployedUrl} target="_blank" rel="noopener noreferrer" title={demo.deployedUrl}>
            {shortUrl(demo.deployedUrl)}
          </a>
        ) : (
          <span className={s.muted}>Not set</span>
        )}
      </td>
      <td>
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
        </div>
        {(note || message) && (
          <p className={s.demoNote} role={message ? "alert" : undefined}>
            {message ?? note}
          </p>
        )}
      </td>
    </tr>
  );
}
