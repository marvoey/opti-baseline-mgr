"use client";

import Link from "next/link";
import { demoHref } from "@/lib/demo-href";
import type { Demo } from "@/lib/demos";
import { shortUrl, useDemoControls } from "./DemoLive";
import { useState } from "react";
import { DemoSize } from "./DiskUsage";
import { CancelIcon, CmsIcon, CodeIcon, IconButton, IconLink, OpenSiteIcon, PlayIcon, StopIcon } from "./ActionIcons";
import FreeSpaceButton from "./FreeSpaceButton";
import { Log } from "./JobParts";
import s from "../home.module.css";

export default function DemoCard({ demo, cmsUrl, vscodeHref }: { demo: Demo; cmsUrl: string | null; vscodeHref: string }) {
  const { live, pending, message, running, managed, starting, stopping, crashed, canStart, status, localUrl, tone, start, stop } = useDemoControls(demo);
  const [freeMessage, setFreeMessage] = useState<string | null>(null);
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
        {!demo.broken && (
          <div>
            <dt>Disk space</dt>
            <dd>
              <DemoSize path={demo.path} />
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
        {!demo.broken && <IconLink label="Open in VS Code" icon={<CodeIcon />} href={vscodeHref} external={false} />}
        {cmsUrl && <IconLink label="Open the CMS" icon={<CmsIcon />} href={cmsUrl} />}
      </div>

      {demo.broken && <p className={s.demoNote}>Git can&apos;t find this folder.</p>}
      {running && !managed && !stopping && <p className={s.demoNote}>Started outside the manager, so it can only be stopped where it was started.</p>}
      {starting && <p className={s.demoNote}>Starting. The first page can take up to a minute.</p>}
      {crashed && <p className={s.demoNote}>The website stopped on its own. Open the output to see why, then start it again.</p>}
      {freeMessage && <p className={s.demoNote}>{freeMessage}</p>}
      {message && (
        <p className={s.demoNote} role="alert">
          {message}
        </p>
      )}
      {live?.output && <Log job={{ output: live.output, state: starting || managed ? "running" : "failed" }} />}
    </li>
  );
}
