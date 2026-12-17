import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { readDemoEnvForEdit } from "@/lib/demo-env";
import { getDemo, readDemoEnvForDisplay } from "@/lib/demos";
import EnvEditModal from "../../_components/EnvEditModal";
import EnvModal from "../../_components/EnvModal";
import SiteShell from "../../_components/SiteShell";
import s from "../../home.module.css";

export const metadata: Metadata = {
  title: "Demo · Demo Manager",
  description: "Everything about one demo: where it runs, where it's deployed, and what's in it.",
};

// Sections still to build. Each one gets its own card so the page already has its shape.
const COMING_SOON = [
  { title: "Content", note: "The demo's CMS content and content types." },
  { title: "Settings", note: "Its name, prefix, port and other settings." },
  { title: "Activity", note: "What has been run for this demo, and the output." },
];

export default async function DemoDetail({ params }: PageProps<"/demos/[branch]">) {
  await connection(); // reads git and the disk, so never decided at build time
  const { branch } = await params;
  // Looked up in git's own list of demos, so a made-up address just shows "not found".
  const demo = await getDemo(branch);
  if (!demo) notFound();
  const [env, editable] = demo.broken
    ? [{ state: "unreadable" } as const, { state: "unavailable" } as const]
    : await Promise.all([readDemoEnvForDisplay(demo.path), readDemoEnvForEdit(demo.path)]);

  return (
    <SiteShell current="demos">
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
                <EnvModal text={env.text} title={`.env · ${demo.name}`} />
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
        {COMING_SOON.map(({ title, note }) => (
          <section key={title} className={s.card}>
            <h2>{title}</h2>
            <p>{note}</p>
            <p className={s.muted}>Coming soon.</p>
          </section>
        ))}
      </div>
    </SiteShell>
  );
}
