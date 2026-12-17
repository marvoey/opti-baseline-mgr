import Link from "next/link";
import { baseCodePath } from "@/lib/base-repo";
import { listDemos } from "@/lib/demos";
import { readEnvPublicValues } from "@/lib/base-repo";
import { checkEnvValue } from "@/lib/env-fields";
import s from "../home.module.css";
import DemoCard from "./DemoCard";
import RefreshButton from "./RefreshButton";

/** VS Code opens a folder from a link. Under WSL it has to go through the remote extension. */
function vscodeLink(folder: string): string {
  const distro = process.env.WSL_DISTRO_NAME;
  return distro ? `vscode://vscode-remote/wsl+${encodeURIComponent(distro)}${encodeURI(folder)}` : `vscode://file${encodeURI(folder)}`;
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
          <Link href="/demos/new" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
            Create a demo
          </Link>
          <RefreshButton />
        </div>
      </section>

      {demos.length === 0 ? (
        <section className={s.card}>
          <h2>Nothing here yet</h2>
          <p>
            Create your first demo and it shows up here. A demo made with <code>yarn site:new:local</code> in the base code appears here too.
          </p>
          <div className={s.actions}>
            <Link href="/demos/new" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
              Create a demo
            </Link>
          </div>
        </section>
      ) : (
        <ul className={s.demoGrid}>
          {demos.map((demo) => (
            <DemoCard key={demo.path} demo={demo} cmsUrl={cmsUrl} vscodeHref={vscodeLink(demo.path)} />
          ))}
        </ul>
      )}

      <p className={s.dashFoot}>
        Setup is complete: base code, settings file, packages and CMS connection. <Link href="/setup">View setup</Link>
      </p>
    </>
  );
}
