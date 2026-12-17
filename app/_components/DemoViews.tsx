"use client";

import type { Demo } from "@/lib/demos";
import DemoCard from "./DemoCard";
import DemoRow from "./DemoRow";
import { useView } from "./ViewToggle";
import s from "../home.module.css";

/** The demos as a list (the default) or as cards, following the switch in the banner. */
export default function DemoViews({ items, cmsUrl }: { items: { demo: Demo; vscodeHref: string }[]; cmsUrl: string | null }) {
  const view = useView();

  return (
    <>
      {view === "cards" ? (
        <ul className={s.demoGrid}>
          {items.map(({ demo, vscodeHref }) => (
            <DemoCard key={demo.path} demo={demo} cmsUrl={cmsUrl} vscodeHref={vscodeHref} />
          ))}
        </ul>
      ) : (
        <div className={s.demoTableWrap}>
          <table className={s.demoTable}>
            <thead>
              <tr>
                <th scope="col">Demo</th>
                <th scope="col">Local Server</th>
                <th scope="col">Port</th>
                <th scope="col">Branch</th>
                <th scope="col">Deployed URL</th>
                <th scope="col">
                  <span className={s.srOnly}>Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map(({ demo }) => (
                <DemoRow key={demo.path} demo={demo} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
