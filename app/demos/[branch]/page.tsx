import type { Metadata } from "next";
import Link from "next/link";
import type { Demo } from "@/lib/demos";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { cmsExportUrl, getCmsApplication, getCmsAssetFolder, type CmsFailure } from "@/lib/demo-cms";
import { readDemoEnvForEdit } from "@/lib/demo-env";
import { getDemo, readDemoEnvForDisplay } from "@/lib/demos";
import EnvEditModal from "../../_components/EnvEditModal";
import { Skull, StopSign, TrashCan, WarningTriangle } from "../../_components/DangerIcons";
import RemoveDemoModal from "../../_components/RemoveDemoModal";
import TextModal from "../../_components/TextModal";
import SiteShell from "../../_components/SiteShell";
import s from "../../home.module.css";

export const metadata: Metadata = {
  title: "Demo · Demo Manager",
  description: "Everything about one demo: where it runs, where it's deployed, and what's in it.",
};

/** The plain-words message for a lookup that couldn't be done. */
function CmsFailureNote({ failure }: { failure: CmsFailure }) {
  if (failure.state === "no-credentials") return <p>This demo&apos;s .env has no CMS Client ID and Secret, so the CMS can&apos;t be asked.</p>;
  if (failure.state === "denied") return <p>The CMS didn&apos;t accept this demo&apos;s Client ID and Secret.</p>;
  if (failure.reason === "address") return <p>The CMS API address in this demo&apos;s .env isn&apos;t an Optimizely address, so it wasn&apos;t used.</p>;
  return <p>The CMS couldn&apos;t be reached or gave an unexpected answer. Refresh to try again.</p>;
}

const day = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);

/** The demo's asset folder in the CMS: where it is, when it changed, and what's directly inside it. */
async function AssetFolderCard({ demo }: { demo: Demo }) {
  const result = await getCmsAssetFolder(demo);
  return (
    <section className={s.card}>
      <h2>Asset folder</h2>
      {result.state === "ok" ? (
        <>
          <p>
            <strong>{result.name ?? "Name not available"}</strong>
          </p>
          {result.builtIn && (
            <p className={s.demoNote}>
              This is one of the CMS&apos;s built-in folders, shared by every demo, not a folder of this demo&apos;s own. Set ASSET_BASE_FOLDER_ID to this demo&apos;s
              folder to keep its assets apart.
            </p>
          )}
          <dl className={s.cmsFacts}>
            <div>
              <dt>Key</dt>
              <dd>
                <code>{result.key}</code>
              </dd>
            </div>
            {result.parent && (
              <div>
                <dt>Parent</dt>
                <dd>
                  {result.parent.name ?? "Name not available"}
                  <br />
                  <code>{result.parent.key}</code>
                </dd>
              </div>
            )}
            <div>
              <dt>Contents</dt>
              <dd>
                {result.total === 0 ? (
                  "Empty"
                ) : (
                  <>
                    {result.total}
                    {result.capped ? "+" : ""} {result.total === 1 ? "item" : "items"}
                    <ul className={s.cmsList}>
                      {result.byType.map(({ type, count }) => (
                        <li key={type}>
                          {count} × <code>{type}</code>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </dd>
            </div>
            {result.subfolders.length > 0 && (
              <div>
                <dt>Folders</dt>
                <dd>
                  <ul className={s.cmsList}>
                    {result.subfolders.map((folder) => (
                      <li key={folder.key}>{folder.name ?? <code>{folder.key}</code>}</li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}
            {day(result.lastModified) && (
              <div>
                <dt>Changed</dt>
                <dd>
                  {day(result.lastModified)}
                  {result.lastModifiedBy ? ` by ${result.lastModifiedBy}` : ""}
                </dd>
              </div>
            )}
            {day(result.created) && (
              <div>
                <dt>Created</dt>
                <dd>{day(result.created)}</dd>
              </div>
            )}
          </dl>
        </>
      ) : result.state === "not-set" ? (
        <p>This demo&apos;s .env has no ASSET_BASE_FOLDER_ID, so it has no asset folder yet.</p>
      ) : result.state === "not-found" ? (
        <p>
          The asset folder <code>{result.key}</code> from this demo&apos;s .env wasn&apos;t found in the CMS.
        </p>
      ) : (
        <CmsFailureNote failure={result} />
      )}
    </section>
  );
}

/** The demo's application as the CMS has it. Loaded on its own so a slow CMS never holds up the rest of the page. */
async function CmsApplicationCard({ demo }: { demo: Demo }) {
  const result = await getCmsApplication(demo);
  return (
    <section className={s.card}>
      <h2>CMS application</h2>
      {result.state === "ok" ? (
        <>
          <p>
            <strong>{result.displayName ?? result.appKey}</strong> <code>{result.appKey}</code>
          </p>
          <dl className={s.cmsFacts}>
            <div>
              <dt>Hosts</dt>
              <dd>
                {result.hosts.length > 0 ? (
                  <ul className={s.cmsList}>
                    {result.hosts.map((host) => (
                      <li key={`${host.type}-${host.authority}`}>
                        <code>{host.authority}</code>
                        {host.type ? ` (${host.type})` : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  "None"
                )}
              </dd>
            </div>
            <div>
              <dt>Start page</dt>
              <dd>
                {result.startPage ? (
                  <>
                    {result.startPage.editUrl ? (
                      <a href={result.startPage.editUrl} target="_blank" rel="noopener noreferrer">
                        {result.startPage.name ?? "Open in the CMS"}
                      </a>
                    ) : (
                      (result.startPage.name ?? "Name not available")
                    )}
                    {result.startPage.type ? ` (${result.startPage.type})` : ""}
                    <br />
                    <code>{result.startPage.key}</code>
                  </>
                ) : (
                  "Not set"
                )}
              </dd>
            </div>
          </dl>
          <div className={s.demoLinks}>
            <TextModal text={result.json} title={`CMS application · ${demo.name}`} label="View definition" />
            {result.applicationUrl && (
              <a className={`${s.button} ${s.linkButton}`} href={result.applicationUrl} target="_blank" rel="noopener noreferrer">
                Open App Definition in CMS
              </a>
            )}
          </div>
        </>
      ) : result.state === "not-found" ? (
        <p>
          No application named <code>{result.appKey}</code> was found in the CMS.
        </p>
      ) : (
        <CmsFailureNote failure={result} />
      )}
    </section>
  );
}

/** Everything that reads git, the disk and the CMS. Kept inside a Suspense boundary (see DemoDetail) so the page shell never waits on it. */
async function DemoContent({ params }: { params: PageProps<"/demos/[branch]">["params"] }) {
  await connection(); // reads git and the disk, so never decided at build time
  const { branch } = await params;
  // Looked up in git's own list of demos, so a made-up address just shows "not found".
  const demo = await getDemo(branch);
  if (!demo) notFound();
  const exportUrl = await cmsExportUrl(demo);
  const [env, editable] = demo.broken
    ? [{ state: "unreadable" } as const, { state: "unavailable" } as const]
    : await Promise.all([readDemoEnvForDisplay(demo.path), readDemoEnvForEdit(demo.path)]);

  return (
    <>
      <p>
        <Link href="/">← All demos</Link>
      </p>

      <section className={s.dashHead}>
        <h1>{demo.name}</h1>
      </section>

      <section className={s.card}>
        <h2>Overview</h2>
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
            <dt>Prefix</dt>
            <dd>{demo.prefix ? <code>{demo.prefix}</code> : "Not set"}</dd>
          </div>
          <div>
            <dt>Deployed</dt>
            <dd>
              {demo.deployedUrl ? (
                <a href={demo.deployedUrl} target="_blank" rel="noopener noreferrer">
                  {demo.deployedUrl.replace(/^https?:\/\//i, "").replace(/\/$/, "")}
                </a>
              ) : (
                "Not set"
              )}
            </dd>
          </div>
          <div>
            <dt>Folder</dt>
            <dd>
              <code>{demo.path}</code>
            </dd>
          </div>
        </dl>
        {demo.broken && <p className={s.demoNote}>Git can&apos;t find this demo&apos;s folder.</p>}
      </section>

      <div className={s.two}>
        <section className={s.card}>
          <h2>.env</h2>
          {env.state === "ok" ? (
            <>
              <p>
                {env.settings} {env.settings === 1 ? "setting" : "settings"}
                {env.hidden > 0 ? `, ${env.hidden} secret ${env.hidden === 1 ? "value" : "values"} hidden. Hidden values never leave the server.` : "."}
              </p>
              <div className={s.demoLinks}>
                <TextModal text={env.text} title={`.env · ${demo.name}`} label="View .env" />
                {editable.state === "ok" && <EnvEditModal branch={demo.branch} settings={editable.settings} title={`Edit .env · ${demo.name}`} />}
              </div>
              {editable.state === "unavailable" && (
                <p className={s.demoNote}>This file can&apos;t be edited here (a setting appears more than once, or it isn&apos;t a normal file).</p>
              )}
            </>
          ) : env.state === "missing" ? (
            <p>This demo has no .env file yet.</p>
          ) : (
            <p>The .env file couldn&apos;t be read.</p>
          )}
        </section>
        <Suspense
          fallback={
            <section className={s.card}>
              <h2>CMS application</h2>
              <p className={s.muted}>Asking the CMS…</p>
            </section>
          }
        >
          <CmsApplicationCard demo={demo} />
        </Suspense>
        <Suspense
          fallback={
            <section className={s.card}>
              <h2>Asset folder</h2>
              <p className={s.muted}>Asking the CMS…</p>
            </section>
          }
        >
          <AssetFolderCard demo={demo} />
        </Suspense>
        <section className={`${s.card} ${s.dangerCard}`} aria-labelledby="remove-demo-title">
          <div className={s.hazard} aria-hidden="true" />
          <div className={s.dangerInner}>
            <div className={s.dangerBanner}>
              <WarningTriangle size={34} />
              <Skull size={38} />
              <span>Danger zone</span>
              <Skull size={38} />
              <WarningTriangle size={34} />
            </div>
            <h2 id="remove-demo-title">Remove this demo</h2>
            <ul className={s.dangerList}>
              <li>
                <TrashCan size={26} />
                <span>Deletes the demo&apos;s local folder and git branch.</span>
              </li>
              <li>
                <StopSign size={26} />
                <span>
                  If you choose, it also deletes the CMS application, start page and asset folder.{" "}
                  <strong>CMS deletions are permanent and can&apos;t be undone.</strong>
                </span>
              </li>
              <li>
                <WarningTriangle size={26} />
                <span>You&apos;ll review exactly what will go, and type the branch name, before anything is deleted.</span>
              </li>
            </ul>
            <div className={s.demoLinks}>
              {exportUrl && (
                <a className={`${s.button} ${s.linkButton}`} href={exportUrl} target="_blank" rel="noopener noreferrer">
                  Back up first: open Export Data in the CMS
                </a>
              )}
              <RemoveDemoModal branch={demo.branch} name={demo.name} />
            </div>
          </div>
          <div className={s.hazard} aria-hidden="true" />
        </section>
      </div>
    </>
  );
}

export default function DemoDetail({ params }: PageProps<"/demos/[branch]">) {
  return (
    <SiteShell current="demos">
      <Suspense
        fallback={
          <section className={s.card}>
            <h2>Loading the demo…</h2>
            <p className={s.muted}>Reading its folder and settings.</p>
          </section>
        }
      >
        <DemoContent params={params} />
      </Suspense>
    </SiteShell>
  );
}
