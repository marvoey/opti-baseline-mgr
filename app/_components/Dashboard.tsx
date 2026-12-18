import Link from "next/link";
import { Suspense } from "react";
import { listDemos } from "@/lib/demos";
import { readEnvPublicValues } from "@/lib/base-repo";
import { checkEnvValue } from "@/lib/env-fields";
import s from "../home.module.css";
import DemoViews from "./DemoViews";
import DetectedSetup from "./DetectedSetup";
import PauseButton from "./PauseButton";
import RefreshButton from "./RefreshButton";
import ViewToggle from "./ViewToggle";

/**
 * VS Code opens a folder from a link. Under WSL it has to go through the remote extension.
 * `windowId=_blank` makes VS Code open the demo in a new window instead of reusing an open one.
 */
function vscodeLink(folder: string): string {
  const distro = process.env.WSL_DISTRO_NAME;
  // Windows paths look like C:/Users/..., so they need a slash after the host: vscode://file/C:/Users/...
  const posixLike = (folder.startsWith("/") ? folder : `/${folder}`).replace(/\\/g, "/");
  const base = distro ? `vscode://vscode-remote/wsl+${encodeURIComponent(distro)}${encodeURI(posixLike)}` : `vscode://file${encodeURI(posixLike)}`;
  return `${base}?windowId=_blank`;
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
      <Suspense fallback={null}>
        <DetectedSetup />
      </Suspense>
      <section className={s.dashHead}>
        <h1>
          Your demos <span className={s.dashCount}>{demos.length}</span>
        </h1>
        <div className={s.dashActions}>
          {demos.length > 0 && <ViewToggle />}
          <Link href="/demos/new" className={`${s.button} ${s.buttonPrimary} ${s.linkButton}`}>
            Create a demo
          </Link>
          {demos.length > 0 && <PauseButton />}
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
        <DemoViews items={demos.map((demo) => ({ demo, vscodeHref: vscodeLink(demo.path) }))} cmsUrl={cmsUrl} />
      )}

      <p className={s.dashFoot}>
        Setup is complete: base code, settings file, packages and CMS connection. <Link href="/setup">View setup</Link>
      </p>
    </>
  );
}
