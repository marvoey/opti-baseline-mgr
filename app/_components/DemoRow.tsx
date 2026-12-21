"use client";

import Link from "next/link";
import { demoHref } from "@/lib/demo-href";
import type { Demo } from "@/lib/demos";
import { useState } from "react";
import { DemoSize } from "./DiskUsage";
import { CancelIcon, IconButton, IconLink, OpenSiteIcon, PlayIcon, StopIcon } from "./ActionIcons";
import FreeSpaceButton from "./FreeSpaceButton";
import { shortUrl, useDemoControls } from "./DemoLive";
import s from "../home.module.css";

/** One demo as a table row: name, status, port, branch, deployed address, and the start/stop button. */
export default function DemoRow({ demo }: { demo: Demo }) {
  const { pending, message, running, managed, starting, stopping, crashed, canStart, status, localUrl, tone, start, stop } = useDemoControls(demo);
  const [freeMessage, setFreeMessage] = useState<string | null>(null);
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
      <td>{demo.broken ? <span className={s.muted}>Not available</span> : <DemoSize path={demo.path} />}</td>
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
          {running && !stopping && demo.port && <IconLink primary label="Open site" icon={<OpenSiteIcon />} href={`http://localhost:${demo.port}`} />}
          {canStart && (managed || starting) && (
            <IconButton
              label={stopping ? "Stopping…" : starting ? "Cancel" : "Stop"}
              icon={starting && !stopping ? <CancelIcon /> : <StopIcon />}
              disabled={pending || stopping}
              onClick={() => stop()}
            />
          )}
          {canStart && !managed && !running && <IconButton primary label={pending ? "Starting…" : "Start"} icon={<PlayIcon />} disabled={pending} onClick={() => start()} />}
          {!demo.broken && <FreeSpaceButton branch={demo.branch} path={demo.path} busy={running || starting || managed || stopping} onMessage={setFreeMessage} />}
        </div>
        {(note || message || freeMessage) && (
          <p className={s.demoNote} role={message ? "alert" : undefined}>
            {message ?? freeMessage ?? note}
          </p>
        )}
      </td>
    </tr>
  );
}
