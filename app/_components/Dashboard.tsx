import Link from "next/link";
import { baseCodePath } from "@/lib/base-repo";
import { listDemos, type Demo } from "@/lib/demos";
import { readEnvPublicValues } from "@/lib/base-repo";
import { checkEnvValue } from "@/lib/env-fields";
import s from "../home.module.css";
import RefreshButton from "./RefreshButton";

/** VS Code opens a folder from a link. Under WSL it has to go through the remote extension. */
function vscodeLink(folder: string): string {
  const distro = process.env.WSL_DISTRO_NAME;
  return distro ? `vscode://vscode-remote/wsl+${encodeURIComponent(distro)}${encodeURI(folder)}` : `vscode://file${encodeURI(folder)}`;
}

function DemoCard({ demo, cmsUrl }: { demo: Demo; cmsUrl: string | null }) {
  const status = demo.broken ? "Folder missing" : demo.running ? "Running" : "Stopped";
  const statusClass = demo.broken ? s.stateBroken : demo.running ? s.stateRunning : s.stateStopped;
  return (
    <li className={s.demoCard}>
      <div className={s.demoTop}>
        <h3>{demo.name}</h3>
        <span className={`${s.chip} ${statusClass}`}>{status}</span>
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
        {demo.running && demo.port ? (
          <a className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`} href={`http://localhost:${demo.port}`} target="_blank" rel="noopener noreferrer">
            Open site
          </a>
        ) : (
          <span className={s.demoNote}>{demo.broken ? "Git can't find this folder." : "Start it to open the site."}</span>
        )}
        {!demo.broken && (
          <a className={`${s.button} ${s.linkButton}`} href={vscodeLink(demo.path)}>
            Open in VS Code
          </a>
        )}
        {cmsUrl && (
          <a className={`${s.button} ${s.linkButton}`} href={cmsUrl} target="_blank" rel="noopener noreferrer">
            Open the CMS
          </a>
        )}
      </div>
    </li>
  );
}

/** The home page once everything is set up: the demos, with links. */
export default async function Dashboard() {
  const demos = await listDemos();
  const saved = (await readEnvPublicValues()).OPTIMIZELY_CMS_URL;
  // Re-check the address before turning it into a link, even though it was checked when it was saved.
  const checked = saved ? checkEnvValue("OPTIMIZELY_CMS_URL", saved) : null;
  const cmsUrl = checked && "value" in checked ? checked.value : null;

  return (
    <>
      <section className={s.dashHead}>
        <div>
          <div className={s.eyebrow}>Demo Manager</div>
          <h1>Your demos</h1>
          <p className={s.lede}>
            {demos.length === 0 ? "No demos yet." : `${demos.length} ${demos.length === 1 ? "demo" : "demos"}`} Each one is a branch of the base
            code in <code>{baseCodePath()}</code>, with its own folder and port.
          </p>
        </div>
        <div className={s.dashActions}>
          <button type="button" className={`${s.button} ${s.buttonPrimary}`} disabled>
            Create a demo
          </button>
          <span className={`${s.chip} ${s.chipSoon}`}>Coming soon</span>
          <RefreshButton />
        </div>
      </section>

      {demos.length === 0 ? (
        <section className={s.card}>
          <h2>Nothing here yet</h2>
          <p>
            Demos appear here as soon as they exist. Creating one from this page is coming soon. Until then, a demo made with{" "}
            <code>yarn site:new:local</code> in the base code shows up here too.
          </p>
        </section>
      ) : (
        <ul className={s.demoGrid}>
          {demos.map((demo) => (
            <DemoCard key={demo.path} demo={demo} cmsUrl={cmsUrl} />
          ))}
        </ul>
      )}

      <p className={s.dashFoot}>
        Setup is complete: base code, settings file, packages and CMS connection. <Link href="/setup">View setup</Link>
      </p>
    </>
  );
}
